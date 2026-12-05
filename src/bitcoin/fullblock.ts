/**
 * Parses any block, legacy or SegWit, into transactions with recomputed txids
 * and input outpoints. Used by the watcher on current blocks.
 */
import { hexToBytes, sha256d, toDisplayHex, bytesToHex } from "./hash.js";
import { parseHeader, type BlockHeader } from "./header.js";

export interface BlockTx {
  txid: string;
  inputs: { prevTxid: string; prevVout: number }[];
}

class Cursor {
  pos = 0;
  readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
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
  varint(): number {
    const f = this.take(1)[0];
    if (f < 0xfd) return f;
    if (f === 0xfd) {
      const x = this.take(2);
      return x[0] | (x[1] << 8);
    }
    if (f === 0xfe) return this.u32();
    const lo = this.u32();
    return lo + this.u32() * 2 ** 32;
  }
  /** A count of items at least `min` bytes each cannot exceed the bytes left. */
  count(min: number): number {
    const n = this.varint();
    if (n * min > this.b.length - this.pos) throw new Error(`implausible count ${n} at ${this.pos}`);
    return n;
  }
}

function readTx(c: Cursor): BlockTx {
  const start = c.pos;
  c.take(4); // version
  const segwit = c.b[c.pos] === 0x00 && c.b[c.pos + 1] === 0x01;
  if (segwit) c.take(2);
  const ioStart = c.pos;
  const inputs = Array.from({ length: c.count(41) }, () => {
    const prevTxid = toDisplayHex(c.take(32));
    const prevVout = c.u32();
    c.take(c.varint()); // scriptSig
    c.take(4); // sequence
    return { prevTxid, prevVout };
  });
  for (let n = c.count(9); n > 0; n--) {
    c.take(8);
    c.take(c.varint());
  }
  const ioEnd = c.pos;
  if (segwit) for (let i = 0; i < inputs.length; i++) for (let k = c.count(1); k > 0; k--) c.take(c.varint());
  c.take(4); // locktime
  const end = c.pos;
  // txid = hash of the serialization without marker, flag and witness
  const raw = c.b;
  const stripped = segwit
    ? new Uint8Array([...raw.subarray(start, start + 4), ...raw.subarray(ioStart, ioEnd), ...raw.subarray(end - 4, end)])
    : raw.subarray(start, end);
  return { txid: toDisplayHex(sha256d(stripped)), inputs };
}

export function parseFullBlock(hex: string): { header: BlockHeader; txs: BlockTx[] } {
  const c = new Cursor(hexToBytes(hex));
  const header = parseHeader(bytesToHex(c.take(80)));
  const txs = Array.from({ length: c.count(60) }, () => readTx(c));
  if (c.pos !== c.b.length) throw new Error(`trailing bytes after block (${c.b.length - c.pos})`);
  return { header, txs };
}
