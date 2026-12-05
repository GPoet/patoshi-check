import { bytesToHex, hexToBytes, sha256d, toDisplayHex } from "./hash.js";

export interface ParsedTx {
  /** Recomputed locally from the bytes (witness excluded), never taken from an API. */
  txid: string;
  segwit: boolean;
  inputs: { prevTxid: string; prevVout: number }[];
  outputs: { value: number; script: string }[];
}

/** Parses one serialized transaction, legacy or SegWit (BIP144). */
export function parseTx(hex: string): ParsedTx {
  const b = hexToBytes(hex);
  let pos = 0;
  const take = (n: number) => {
    if (pos + n > b.length) throw new Error(`truncated tx at ${pos}+${n}`);
    const out = b.subarray(pos, pos + n);
    pos += n;
    return out;
  };
  const u32 = () => {
    const x = take(4);
    return (x[0] | (x[1] << 8) | (x[2] << 16)) + x[3] * 2 ** 24;
  };
  const varint = () => {
    const f = take(1)[0];
    if (f < 0xfd) return f;
    if (f === 0xfd) {
      const x = take(2);
      return x[0] | (x[1] << 8);
    }
    if (f === 0xfe) return u32();
    const lo = u32();
    return lo + u32() * 2 ** 32;
  };
  const bounded = (min: number) => {
    const n = varint();
    if (n * min > b.length - pos) throw new Error(`implausible count ${n}`);
    return n;
  };

  const version = take(4);
  const segwit = b[pos] === 0x00 && b[pos + 1] === 0x01;
  if (segwit) take(2);
  const ioStart = pos;
  const inputs = Array.from({ length: bounded(41) }, () => {
    const prevTxid = toDisplayHex(take(32));
    const prevVout = u32();
    take(varint()); // scriptSig
    take(4); // sequence
    return { prevTxid, prevVout };
  });
  const outputs = Array.from({ length: bounded(9) }, () => {
    const lo = u32();
    const value = lo + u32() * 2 ** 32;
    return { value, script: bytesToHex(take(varint())) };
  });
  const ioEnd = pos;
  if (segwit) {
    for (let i = 0; i < inputs.length; i++) {
      const items = bounded(1);
      for (let k = 0; k < items; k++) take(varint());
    }
  }
  const locktime = take(4);
  if (pos !== b.length) throw new Error(`trailing bytes after tx (${b.length - pos})`);

  const stripped = new Uint8Array(4 + (ioEnd - ioStart) + 4);
  stripped.set(version, 0);
  stripped.set(b.subarray(ioStart, ioEnd), 4);
  stripped.set(locktime, 4 + (ioEnd - ioStart));
  return { txid: toDisplayHex(sha256d(stripped)), segwit, inputs, outputs };
}
