/**
 * Patoshi classifier, built on the two signals Sergio Lerner published:
 *
 *  1. Nonce: the least significant byte of the header nonce (little-endian)
 *     falls in [0..9] or [19..58].
 *  2. ExtraNonce: Patoshi's coinbase ExtraNonce is a free-running counter that
 *     climbs far faster per block than any other miner's, resetting only when
 *     the software restarts.
 *
 * Lerner never published an algorithm or a block list, so this is our own,
 * documented and reproducible: link nonce-matching blocks into increasing
 * ExtraNonce tracks, then keep tracks whose climb rate is Patoshi-steep.
 *
 * Tiers:
 *  - "A"          both signals: nonce in range AND on a Patoshi ExtraNonce track
 *  - "B"          on a Patoshi track but nonce outside range (Lerner calls the
 *                 range edges "diffuse"); published as borderline, NOT attributed
 *  - "nonce-only" nonce in range but NOT on a Patoshi track; usually another
 *                 miner matching by chance. NOT attributed.
 *  - "none"       neither signal
 */

export interface ClassifyInput {
  height: number;
  nonceLsb: number;
  extraNonce: number | null;
  /** Header timestamp (unix seconds). When present on every block, tracks are predicted over time. */
  time?: number;
}

export type Tier = "A" | "B" | "nonce-only" | "none";

export interface Classified {
  height: number;
  tier: Tier;
  trackId: number | null;
}

export interface Params {
  maxGapHeights: number;
  tolAbs: number;
  tolRel: number;
  initMaxStepPerHeight: number;
  rateAlpha: number;
  minTrackLength: number;
  minRatePerHeight: number;
  maxBracketSpan: number;
  /**
   * Shorter tracks still count if dense: at least this many members covering
   * at least this share of the heights they span. Another miner's chance nonce
   * matches cannot be dense (they hit the range ~20% of that miner's blocks).
   */
  shortTrackMinLength: number;
  shortTrackMinDensity: number;
  /**
   * Predict ExtraNonce over time or height. Patoshi's counter advances with
   * hashing time, so early-era blocks with long gaps between them break a
   * per-height prediction. Time is used when every block carries a timestamp.
   */
  axis: "time" | "height";
  /** A track with no learned rate may only link across this many heights. */
  firstLinkMaxSpan: number;
  /**
   * Patoshi scanned 5 nonce subranges in parallel and later switched some off.
   * A track's active subranges are those holding >= this share (and >= 2) of
   * its members; members elsewhere are chance blocks and are dropped. Only
   * applied to tracks with at least subrangeProfileMinTrack members.
   */
  subrangeMinShare: number;
  subrangeProfileMinTrack: number;
  /**
   * Second pass for sparse later eras: only blocks in subranges active within
   * eraWindowHeights of a confident track are eligible, so the gap and length
   * limits can be relaxed without admitting chance matches from dead subranges.
   */
  eraWindowHeights: number;
  pass2MaxGapHeights: number;
  pass2MinTrackLength: number;
}

export const PARAMS: Readonly<Params> = {
  /** A track goes dormant if it has no member for this many heights. */
  maxGapHeights: 60,
  /** Tolerance on the predicted ExtraNonce step: abs + rel * predicted. */
  tolAbs: 12,
  tolRel: 0.75,
  /** For a track's second member, before any rate exists. */
  initMaxStepPerHeight: 40,
  /** Rate smoothing (weight of the newest step). */
  rateAlpha: 0.3,
  /** A Patoshi track needs this many members... */
  minTrackLength: 15,
  /** ...and a median ExtraNonce climb of at least this much per height. */
  minRatePerHeight: 1.5,
  /** Tier B: the bracketing Patoshi members must be this close in height. */
  maxBracketSpan: 8,
  shortTrackMinLength: 8,
  shortTrackMinDensity: 0.5,
  axis: "time",
  firstLinkMaxSpan: 8,
  subrangeMinShare: 0.1,
  subrangeProfileMinTrack: 20,
  eraWindowHeights: 2000,
  pass2MaxGapHeights: 240,
  pass2MinTrackLength: 10,
};

export const inPatoshiNonceRange = (lsb: number): boolean => (lsb >= 0 && lsb <= 9) || (lsb >= 19 && lsb <= 58);

/** Lerner's five Patoshi nonce subranges: 0 = [0..9], 1 = [19..28], ... 4 = [49..58]; -1 outside. */
export function nonceSubrange(lsb: number): number {
  if (lsb >= 0 && lsb <= 9) return 0;
  if (lsb >= 19 && lsb <= 58) return 1 + Math.floor((lsb - 19) / 10);
  return -1;
}

interface Track {
  id: number;
  members: number[]; // indices into input
  lastH: number;
  lastX: number; // height or time, per axis
  lastEN: number;
  rate: number | null; // ExtraNonce per unit of axis
  steps: number[]; // ExtraNonce climb per height, per step
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const nonceMatches = (b: ClassifyInput) => inPatoshiNonceRange(b.nonceLsb);

/** Greedy tracker: links eligible blocks into strictly increasing ExtraNonce runs. */
export function buildTracks(
  blocks: ClassifyInput[],
  p: Params,
  eligible: (b: ClassifyInput, i: number) => boolean = nonceMatches,
): Track[] {
  const tracks: Track[] = [];
  const useTime = p.axis === "time" && blocks.every((b) => typeof b.time === "number");
  const xOf = (b: ClassifyInput) => (useTime ? (b.time as number) : b.height);
  blocks.forEach((b, i) => {
    if (b.extraNonce === null || !eligible(b, i)) return;
    const en = b.extraNonce;
    const x = xOf(b);
    let best: Track | null = null;
    let bestErr = Infinity;
    for (const t of tracks) {
      const dh = b.height - t.lastH;
      if (dh <= 0 || dh > p.maxGapHeights || en <= t.lastEN) continue;
      const den = en - t.lastEN;
      let err: number;
      if (t.rate === null) {
        // No rate learned yet, so a long gap cannot be validated: keep it short.
        if (dh > p.firstLinkMaxSpan || den > p.initMaxStepPerHeight * dh) continue;
        err = den;
      } else {
        // Timestamps can run backwards slightly; clamp so prediction stays >= 0.
        const pred = t.rate * Math.max(0, x - t.lastX);
        err = Math.abs(den - pred);
        if (err > p.tolAbs + p.tolRel * pred) continue;
      }
      if (err < bestErr) {
        best = t;
        bestErr = err;
      }
    }
    if (best) {
      const den = en - best.lastEN;
      best.steps.push(den / (b.height - best.lastH));
      const dx = x - best.lastX;
      if (dx > 0) {
        const r = den / dx;
        best.rate = best.rate === null ? r : (1 - p.rateAlpha) * best.rate + p.rateAlpha * r;
      }
      best.members.push(i);
      best.lastH = b.height;
      best.lastX = x;
      best.lastEN = en;
    } else {
      tracks.push({ id: tracks.length, members: [i], lastH: b.height, lastX: x, lastEN: en, rate: null, steps: [] });
    }
  });
  return tracks;
}

export function isPatoshiTrack(t: Track, blocks: ClassifyInput[], p: Params = PARAMS): boolean {
  const n = t.members.length;
  if (n < 2 || median(t.steps) < p.minRatePerHeight) return false;
  if (n >= p.minTrackLength) return true;
  const span = blocks[t.members[n - 1]].height - blocks[t.members[0]].height + 1;
  return n >= p.shortTrackMinLength && n / span >= p.shortTrackMinDensity;
}

export function classify(blocks: ClassifyInput[], p = PARAMS): Classified[] {
  for (let i = 1; i < blocks.length; i++) {
    if (blocks[i].height <= blocks[i - 1].height) throw new Error("classify: input must be sorted by height");
  }
  const all = buildTracks(blocks, p);
  const tracks = all.filter((t) => isPatoshiTrack(t, blocks, p));
  // Other miners' counters, traced over ALL their blocks (any nonce). A block
  // explained by an established slow line must not be pulled onto a Patoshi
  // line where the two cross: ambiguous blocks are left unattributed.
  const onPatoshi = new Set(tracks.flatMap((t) => t.members));
  const isEstablishedOther = (t: Track) => t.members.length >= p.minTrackLength && !isPatoshiTrack(t, blocks, p);
  const otherTracks = [
    ...all.filter(isEstablishedOther),
    ...buildTracks(blocks, p, (_, i) => !onPatoshi.has(i)).filter(isEstablishedOther),
  ];
  const explainedElsewhere = new Set(otherTracks.flatMap((t) => t.members));
  // A Patoshi member lying exactly on another miner's line too (a crossing) is
  // ambiguous: drop it rather than guess.
  const ambiguous = new Set<number>();
  for (const t of otherTracks) forEachBracketed(blocks, t.members, p, (i) => onPatoshi.has(i) && ambiguous.add(i));
  for (const t of tracks) t.members = t.members.filter((i) => !ambiguous.has(i));
  ambiguous.forEach((i) => explainedElsewhere.add(i));

  // Subrange profile: drop members in subranges the track otherwise never uses.
  const demoted = new Set<number>();
  const profiles: { h0: number; h1: number; active: Set<number> }[] = [];
  const activeOf = new Map<Track, Set<number> | null>();
  for (const t of tracks) {
    const active = activeSubranges(blocks, t.members, p);
    activeOf.set(t, active);
    if (!active) continue;
    for (const i of t.members) if (!active.has(nonceSubrange(blocks[i].nonceLsb))) demoted.add(i);
    t.members = t.members.filter((i) => !demoted.has(i));
    profiles.push({ h0: blocks[t.members[0]].height, h1: blocks[t.members[t.members.length - 1]].height, active });
  }

  // Second pass: sparse later-era tracks, restricted to era-active subranges.
  const eraActive = (h: number) => {
    const out = new Set<number>();
    for (const pr of profiles) if (h >= pr.h0 - p.eraWindowHeights && h <= pr.h1 + p.eraWindowHeights) pr.active.forEach((x) => out.add(x));
    return out;
  };
  // Short tracks are too small to profile themselves: hold them to the
  // subranges active in their era, as learned from confident tracks nearby.
  const holdToEra = (t: Track) => {
    if (activeOf.get(t)) return;
    const era = eraActive(blocks[t.members[0]].height);
    if (era.size === 0) return;
    for (const i of t.members) if (!era.has(nonceSubrange(blocks[i].nonceLsb))) demoted.add(i);
    t.members = t.members.filter((i) => !demoted.has(i));
    activeOf.set(t, era);
  };
  tracks.forEach(holdToEra);

  const taken = new Set([...tracks.flatMap((t) => t.members), ...explainedElsewhere, ...demoted]);
  const p2: Params = { ...p, maxGapHeights: p.pass2MaxGapHeights, minTrackLength: p.pass2MinTrackLength, firstLinkMaxSpan: p.pass2MaxGapHeights };
  const pass2 = buildTracks(blocks, p2, (b, i) => !taken.has(i) && eraActive(b.height).has(nonceSubrange(b.nonceLsb)))
    .filter((t) => isPatoshiTrack(t, blocks, p2))
    .map((t) => ({ ...t, id: 100_000 + t.id }));
  for (const t of pass2) {
    activeOf.set(t, activeSubranges(blocks, t.members, p));
    holdToEra(t);
    tracks.push(t);
  }

  extendBackwards(blocks, tracks, p, new Set([...explainedElsewhere, ...demoted]), activeOf);
  const out: Classified[] = blocks.map((b) => ({
    height: b.height,
    tier: b.extraNonce !== null && inPatoshiNonceRange(b.nonceLsb) ? "nonce-only" : "none",
    trackId: null,
  }));
  for (const t of tracks) for (const i of t.members) out[i] = { height: blocks[i].height, tier: "A", trackId: t.id };

  // Gap-fill: any unattributed block strictly between two consecutive members
  // of a Patoshi track, in both height and ExtraNonce, sits on that track.
  // Nonce in range -> A (both signals); out of range -> B (line only).
  for (const t of tracks) {
    const active = activeOf.get(t) ?? null;
    forEachBracketed(blocks, t.members, p, (i) => {
      if (out[i].tier === "A" || out[i].tier === "B" || explainedElsewhere.has(i) || demoted.has(i)) return;
      const inActive = active === null || active.has(nonceSubrange(blocks[i].nonceLsb));
      out[i] = { height: blocks[i].height, tier: out[i].tier === "nonce-only" && inActive ? "A" : "B", trackId: t.id };
    });
  }
  return out;
}

/** Subranges holding a real share of a track's members; null if the track is too short to profile. */
function activeSubranges(blocks: ClassifyInput[], members: number[], p: Params): Set<number> | null {
  if (members.length < p.subrangeProfileMinTrack) return null;
  const counts = [0, 0, 0, 0, 0];
  for (const i of members) {
    const s = nonceSubrange(blocks[i].nonceLsb);
    if (s >= 0) counts[s]++;
  }
  const min = Math.max(2, p.subrangeMinShare * members.length);
  return new Set(counts.flatMap((c, s) => (c >= min ? [s] : [])));
}

/**
 * Calls fn(i) for every block strictly between two consecutive track members,
 * in both height and ExtraNonce, where the members are <= maxBracketSpan apart.
 */
function forEachBracketed(blocks: ClassifyInput[], members: number[], p: Params, fn: (i: number) => unknown): void {
  for (let k = 1; k < members.length; k++) {
    const a = blocks[members[k - 1]];
    const c = blocks[members[k]];
    if (c.height - a.height > p.maxBracketSpan) continue;
    for (let i = members[k - 1] + 1; i < members[k]; i++) {
      const en = blocks[i].extraNonce;
      if (en !== null && en > a.extraNonce! && en < c.extraNonce!) fn(i);
    }
  }
}

/**
 * The tracker only learns a track's rate after a few members, so it often
 * misses the first blocks after a restart. Walk backwards from each Patoshi
 * track's first member, pulling in earlier nonce-matching blocks whose
 * ExtraNonce is lower and within the track's typical climb.
 */
function extendBackwards(
  blocks: ClassifyInput[],
  tracks: Track[],
  p: Params,
  explainedElsewhere: Set<number>,
  activeOf: Map<Track, Set<number> | null> = new Map(),
): void {
  const claimed = new Set([...tracks.flatMap((t) => t.members), ...explainedElsewhere]);
  for (const t of tracks) {
    const maxStep = Math.max(...t.steps.slice(0, 10), median(t.steps)) * (1 + p.tolRel) + p.tolAbs;
    const active = activeOf.get(t) ?? null;
    let first = t.members[0];
    for (let i = first - 1; i >= 0; i--) {
      const b = blocks[i];
      const f = blocks[first];
      const dh = f.height - b.height;
      if (dh > p.maxBracketSpan) break;
      if (claimed.has(i) || b.extraNonce === null || !inPatoshiNonceRange(b.nonceLsb)) continue;
      if (active && !active.has(nonceSubrange(b.nonceLsb))) continue;
      if (b.extraNonce < f.extraNonce! && f.extraNonce! - b.extraNonce <= maxStep * dh) {
        t.members.unshift(i);
        claimed.add(i);
        first = i;
      }
    }
  }
}
