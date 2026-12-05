import { hexToBytes, sha256d, toDisplayHex } from "./hash.js";

export interface BlockHeader {
  version: number;
  prevHash: string;
  merkleRoot: string;
  time: number;
  bits: number;
  nonce: number;
  /** Recomputed locally from the 80 header bytes; never taken from an API. */
  hash: string;
}

export function parseHeader(hex: string): BlockHeader {
  const b = hexToBytes(hex);
  if (b.length !== 80) throw new Error(`header must be 80 bytes, got ${b.length}`);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    version: v.getInt32(0, true),
    prevHash: toDisplayHex(b.slice(4, 36)),
    merkleRoot: toDisplayHex(b.slice(36, 68)),
    time: v.getUint32(68, true),
    bits: v.getUint32(72, true),
    nonce: v.getUint32(76, true),
    hash: toDisplayHex(sha256d(b)),
  };
}

export function bitsToTarget(bits: number): bigint {
  const exponent = bits >>> 24;
  const mantissa = BigInt(bits & 0x007fffff);
  if (bits & 0x00800000) throw new Error(`negative target in bits ${bits.toString(16)}`);
  return exponent <= 3
    ? mantissa >> BigInt(8 * (3 - exponent))
    : mantissa << BigInt(8 * (exponent - 3));
}

/** True if the header's hash meets the target its own `bits` field claims. */
export function checkProofOfWork(h: BlockHeader): boolean {
  return BigInt("0x" + h.hash) <= bitsToTarget(h.bits);
}
