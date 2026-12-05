import { hexToBytes, sha256d, toDisplayHex, bytesToHex } from "./hash.js";
import { parseHeader, type BlockHeader } from "./header.js";

export interface RawTx {
  txid: string;
  inputs: { prevTxid: string; prevVout: number; scriptSig: string }[];
  outputs: { value: number; script: string }[];
}

class Reader {
  private b: Uint8Array;
  pos: number;
  constructor(b: Uint8Array, pos = 0) {
    this.b = b;
    this.pos = pos;
  }
  take(n: number): Uint8Array {
    if (this.pos + n > this.b.length) throw new Error(`truncated block at ${this.pos}+${n}`);
    const out = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  u32(): number {
    const x = this.take(4);
    return (x[0] | (x[1] << 8) | (x[2] << 16)) + x[3] * 2 ** 24;
  }
  u64(): number {
    const lo = this.u32();
    return lo + this.u32() * 2 ** 32;
  }
  varint(): number {
    const f = this.take(1)[0];
    if (f < 0xfd) return f;
    if (f === 0xfd) {
      const x = this.take(2);
      return x[0] | (x[1] << 8);
    }
    if (f === 0xfe) return this.u32();
    return this.u64();
  }
  /** A count of items each at least minBytes long cannot exceed what is left. */
  count(minBytes: number): number {
    const n = this.varint();
    if (n * minBytes > this.b.length - this.pos) throw new Error(`implausible count ${n} at ${this.pos}`);
    return n;
  }
  slice(from: number): Uint8Array {
    return this.b.subarray(from, this.pos);
  }
}

/** Parses a legacy (pre-SegWit) raw block. Early-era blocks only. */
export function parseRawBlock(hex: string): { header: BlockHeader; txs: RawTx[] } {
  const r = new Reader(hexToBytes(hex));
  const header = parseHeader(bytesToHex(r.take(80)));
  const n = r.count(60);
  const txs: RawTx[] = [];
  for (let t = 0; t < n; t++) {
    const start = r.pos;
    r.take(4); // version
    const inputs = Array.from({ length: r.count(41) }, () => {
      const prevTxid = toDisplayHex(r.take(32));
      const prevVout = r.u32();
      const scriptSig = bytesToHex(r.take(r.varint()));
      r.take(4); // sequence
      return { prevTxid, prevVout, scriptSig };
    });
    const outputs = Array.from({ length: r.count(9) }, () => {
      const value = r.u64();
      return { value, script: bytesToHex(r.take(r.varint())) };
    });
    r.take(4); // locktime
    txs.push({ txid: toDisplayHex(sha256d(r.slice(start))), inputs, outputs });
  }
  return { header, txs };
}

export function merkleRoot(txidsDisplay: string[]): string {
  if (txidsDisplay.length === 0) throw new Error("merkle root of zero txs");
  let level: Uint8Array[] = txidsDisplay.map((t) => hexToBytes(t).reverse());
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = level[i + 1] ?? a;
      const both = new Uint8Array(64);
      both.set(a, 0);
      both.set(b, 32);
      next.push(sha256d(both));
    }
    level = next;
  }
  return toDisplayHex(level[0]);
}
