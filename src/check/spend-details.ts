/**
 * Where a spent Patoshi coin went, and when.
 *
 * Outputs come from the spending transaction's raw bytes, checked against its
 * txid, so a source cannot change the recipients. Addresses are only ever
 * named from KNOWN_RECIPIENTS, a short list where the recipient is publicly
 * documented, each with a source. Everyone else is "an unknown address".
 */
import { scriptToAddress, type AddressType } from "../bitcoin/address.js";
import { fetchVerifiedTx } from "./claim.js";
import { SOURCES, timedFetch, type FetchLike } from "./outspend.js";

export interface KnownRecipient {
  name: string;
  note: string;
  sourceTitle: string;
  sourceUrl: string;
}

/** Keyed by "<spending txid>:<output index>". Add only with a public, reachable source. */
export const KNOWN_RECIPIENTS: Record<string, KnownRecipient> = {
  "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16:0": {
    name: "Hal Finney",
    note: "The first Bitcoin transaction between two people, sent by Satoshi Nakamoto on January 12, 2009.",
    sourceTitle: "Wikipedia: Hal Finney",
    sourceUrl: "https://en.wikipedia.org/wiki/Hal_Finney_(computer_scientist)",
  },
};

export interface SpendOutput {
  address: string | null;
  type: AddressType | null;
  value: number;
  /** Sent back to the same address the coinbase paid (change). */
  isChange: boolean;
  knownAs?: KnownRecipient;
}

export interface SpendDetails {
  txid: string;
  /** Timestamp of the block that confirmed the spend; null if unknown or unconfirmed. */
  blockTime: number | null;
  outputs: SpendOutput[];
}

async function blockTimeOf(txid: string, fetchFn: FetchLike): Promise<number | null> {
  for (const src of SOURCES.filter((s) => s.kind === "esplora")) {
    try {
      const res = await fetchFn(`${src.base}/tx/${txid}/status`);
      if (!res.ok) continue;
      const st = (await res.json()) as { confirmed?: boolean; block_time?: number };
      return st.confirmed && Number.isInteger(st.block_time) ? st.block_time! : null;
    } catch {
      // try the next source
    }
  }
  return null;
}

export async function spendDetails(spendTxid: string, coinbaseAddress: string | null, fetchFn: FetchLike = timedFetch): Promise<SpendDetails> {
  const got = await fetchVerifiedTx(spendTxid, fetchFn);
  if (!("tx" in got) || !got.tx) throw new Error(`could not load spending transaction: ${got.errors.join("; ")}`);
  const outputs = got.tx.outputs.map((o, i): SpendOutput => {
    const a = scriptToAddress(o.script);
    const known = KNOWN_RECIPIENTS[`${spendTxid}:${i}`];
    return {
      address: a?.address ?? null,
      type: a?.type ?? null,
      value: o.value,
      isChange: !!a && !!coinbaseAddress && a.address === coinbaseAddress,
      ...(known ? { knownAs: known } : {}),
    };
  });
  return { txid: spendTxid, blockTime: await blockTimeOf(spendTxid, fetchFn), outputs };
}

const DATE = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

function elapsed(seconds: number): string {
  const days = seconds / 86400;
  if (days < 1) return "less than a day";
  if (days < 60) return `${Math.round(days)} day${Math.round(days) === 1 ? "" : "s"}`;
  if (days < 365) return `${Math.floor(days / 30.44)} months`;
  const years = Math.floor(days / 365.25);
  return `${years} year${years === 1 ? "" : "s"}`;
}

/** The plain-language parts of "Moved to <to> on <when>, <after>." */
export function describeSpend(d: SpendDetails, minedTime: number): { to: string; when: string | null; after: string | null } {
  const recipients = d.outputs.filter((o) => !o.isChange);
  const named = [...new Set(recipients.flatMap((o) => (o.knownAs ? [o.knownAs.name] : [])))];
  const to =
    recipients.length === 0
      ? "the same address"
      : named.length > 0
        ? named.join(" and ")
        : recipients.length === 1
          ? "an unknown address"
          : "unknown addresses";
  if (d.blockTime === null) return { to, when: null, after: null };
  return { to, when: `${DATE.format(new Date(d.blockTime * 1000))} UTC`, after: `${elapsed(d.blockTime - minedTime)} after it was mined` };
}
