import { hexToBytes, sha256d, toDisplayHex } from "./hash.js";

function varint(n: number): number[] {
  if (n < 0xfd) return [n];
  if (n <= 0xffff) return [0xfd, n & 0xff, n >> 8];
  throw new Error(`varint ${n} too large for a coinbase script`);
}

function u32le(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

function u64le(n: number): number[] {
  const out: number[] = [];
  let v = BigInt(n);
  for (let i = 0; i < 8; i++) {
    out.push(Number(v & 0xffn));
    v >>= 8n;
  }
  return out;
}

/** Serializes a one-input, one-output version-1 coinbase tx (the early-era layout). */
export function buildCoinbaseTx(scriptSigHex: string, valueSats: number, outputScript: Uint8Array): Uint8Array {
  const scriptSig = hexToBytes(scriptSigHex);
  return Uint8Array.from([
    ...u32le(1), // version
    1, // input count
    ...new Array(32).fill(0), // null prevout hash
    ...u32le(0xffffffff), // prevout index
    ...varint(scriptSig.length),
    ...scriptSig,
    ...u32le(0xffffffff), // sequence
    1, // output count
    ...u64le(valueSats),
    ...varint(outputScript.length),
    ...outputScript,
    ...u32le(0), // locktime
  ]);
}

export const txidOf = (tx: Uint8Array): string => toDisplayHex(sha256d(tx));

export interface CoinbaseScriptSig {
  pushes: Uint8Array[];
  /**
   * Satoshi's client wrote <push nBits> <push extraNonce> ... The ExtraNonce is the
   * second push read as a little-endian number. Null when the layout differs.
   */
  extraNonce: number | null;
}

export function parseCoinbaseScriptSig(hex: string): CoinbaseScriptSig {
  const b = hexToBytes(hex);
  const pushes: Uint8Array[] = [];
  let i = 0;
  while (i < b.length) {
    const op = b[i++];
    if (op < 1 || op > 75 || i + op > b.length) break; // non-push or truncated: stop parsing
    pushes.push(b.slice(i, i + op));
    i += op;
  }
  const en = pushes[1];
  const extraNonce =
    pushes[0]?.length === 4 && en && en.length <= 6
      ? en.reduceRight((acc, byte) => acc * 256 + byte, 0)
      : null;
  return { pushes, extraNonce };
}
