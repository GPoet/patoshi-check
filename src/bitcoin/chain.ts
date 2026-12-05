import { bitsToTarget, checkProofOfWork, type BlockHeader } from "./header.js";

export const GENESIS_HASH = "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f";
/**
 * Bitcoin Core's hard-coded mainnet checkpoints in our range. Until height
 * 32256 difficulty is 1, so linkage + PoW alone could be faked cheaply; these
 * pin the verified chain to the real one.
 */
export const CHECKPOINTS: Readonly<Record<number, string>> = {
  11111: "0000000069e244f73d78e8fd29ba2fd2ed618bd6fa2ee92559f542fdb26e7c1d",
  33333: "000000002dd5588a74784eaa7ab0507a18ad16a236e7b1ce69f00d7ddfb5d0a6",
};
const POW_LIMIT = bitsToTarget(0x1d00ffff);
const RETARGET_INTERVAL = 2016;
const TARGET_TIMESPAN = 14 * 24 * 60 * 60;

export function targetToBits(target: bigint): number {
  let hex = target.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  let size = hex.length / 2;
  let mantissa = parseInt(hex.slice(0, 6).padEnd(6, "0"), 16);
  if (mantissa & 0x00800000) {
    mantissa >>= 8;
    size += 1;
  }
  return ((size << 24) | mantissa) >>> 0;
}

/** Bitcoin Core's GetNextWorkRequired for mainnet, as of the early era. */
export function expectedBits(height: number, headers: BlockHeader[]): number {
  if (height === 0) return 0x1d00ffff;
  const prev = headers[height - 1];
  if (height % RETARGET_INTERVAL !== 0) return prev.bits;
  const first = headers[height - RETARGET_INTERVAL];
  let span = prev.time - first.time;
  span = Math.max(TARGET_TIMESPAN / 4, Math.min(TARGET_TIMESPAN * 4, span));
  let target = (bitsToTarget(prev.bits) * BigInt(span)) / BigInt(TARGET_TIMESPAN);
  if (target > POW_LIMIT) target = POW_LIMIT;
  return targetToBits(target);
}

/**
 * Verifies headers[i] is block i of the real chain: genesis hash, linkage,
 * correct difficulty, and proof of work. Throws on the first failure.
 */
export function verifyChain(headers: BlockHeader[], checkpoints: Readonly<Record<number, string>> = CHECKPOINTS): void {
  headers.forEach((h, height) => {
    const cp = checkpoints[height];
    if (cp !== undefined && h.hash !== cp) throw new Error(`height ${height}: checkpoint mismatch ${h.hash} != ${cp}`);
    if (height === 0) {
      if (h.hash !== GENESIS_HASH) throw new Error(`genesis hash mismatch: ${h.hash}`);
      return;
    }
    if (h.prevHash !== headers[height - 1].hash) throw new Error(`height ${height}: prev hash does not link`);
    const want = expectedBits(height, headers);
    if (h.bits !== want) {
      throw new Error(`height ${height}: bits ${h.bits.toString(16)} != expected ${want.toString(16)}`);
    }
    if (!checkProofOfWork(h)) throw new Error(`height ${height}: insufficient proof of work`);
  });
}
