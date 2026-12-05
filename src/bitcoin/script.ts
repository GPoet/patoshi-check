import { base58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hash160, hexToBytes } from "./hash.js";

const b58c = base58check(sha256);

const NAMED_OPCODES: Record<string, number> = {
  OP_0: 0x00,
  OP_DUP: 0x76,
  OP_EQUAL: 0x87,
  OP_EQUALVERIFY: 0x88,
  OP_HASH160: 0xa9,
  OP_CHECKSIG: 0xac,
};

/**
 * Converts mempool.space-style ASM ("OP_PUSHBYTES_65 <hex> OP_CHECKSIG") back to
 * script bytes. Unknown tokens throw: a wrong script would give a wrong txid and
 * the merkle check would fail anyway, but failing loudly here is clearer.
 */
export function scriptFromAsm(asm: string): Uint8Array {
  const out: number[] = [];
  const tokens = asm.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const push = /^OP_PUSHBYTES_(\d+)$/.exec(t);
    if (push) {
      const n = Number(push[1]);
      const data = hexToBytes(tokens[++i] ?? "");
      if (n < 1 || n > 75 || data.length !== n) throw new Error(`bad push ${t} in "${asm}"`);
      out.push(n, ...data);
    } else if (Object.hasOwn(NAMED_OPCODES, t)) {
      out.push(NAMED_OPCODES[t]);
    } else {
      throw new Error(`unsupported ASM token ${t} in "${asm}"`);
    }
  }
  return Uint8Array.from(out);
}

/** Returns the pubkey hex if the script is exactly <push 33|65 bytes> OP_CHECKSIG. */
export function pubkeyFromP2pk(script: Uint8Array): string | null {
  const n = script[0];
  if ((n === 65 || n === 33) && script.length === n + 2 && script[n + 1] === 0xac) {
    return bytesToHex(script.slice(1, n + 1));
  }
  return null;
}

/**
 * The P2PKH address explorers DISPLAY for a P2PK output. Coins sent to this
 * address later are new deposits, not movement of the original coinbase output.
 */
export function p2pkAddress(pubkeyHex: string): string {
  const payload = new Uint8Array(21);
  payload.set(hash160(hexToBytes(pubkeyHex)), 1);
  return b58c.encode(payload);
}
