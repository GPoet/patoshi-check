import { base58check, bech32, bech32m } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { hexToBytes } from "./hash.js";
import { p2pkAddress } from "./script.js";

const b58c = base58check(sha256);
const b58 = (version: number, payload: Uint8Array) => b58c.encode(Uint8Array.from([version, ...payload]));

export type AddressType = "p2pkh" | "p2pk" | "p2sh" | "segwit" | "taproot";

/** Standard output script -> the address explorers show for it, or null if it has none. */
export function scriptToAddress(scriptHex: string): { address: string; type: AddressType } | null {
  const s = hexToBytes(scriptHex);
  // P2PKH: OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG
  if (s.length === 25 && s[0] === 0x76 && s[1] === 0xa9 && s[2] === 0x14 && s[23] === 0x88 && s[24] === 0xac) {
    return { address: b58(0x00, s.subarray(3, 23)), type: "p2pkh" };
  }
  // P2PK: <33|65 pubkey> OP_CHECKSIG
  if ((s[0] === 33 || s[0] === 65) && s.length === s[0] + 2 && s[s.length - 1] === 0xac) {
    return { address: p2pkAddress(scriptHex.slice(2, 2 + s[0] * 2)), type: "p2pk" };
  }
  // P2SH: OP_HASH160 <20> OP_EQUAL
  if (s.length === 23 && s[0] === 0xa9 && s[1] === 0x14 && s[22] === 0x87) {
    return { address: b58(0x05, s.subarray(2, 22)), type: "p2sh" };
  }
  // SegWit v0 (20 or 32 byte program) and Taproot (v1, 32 bytes)
  if (s[0] === 0x00 && (s.length === 22 || s.length === 34) && s[1] === s.length - 2) {
    return { address: bech32.encode("bc", [0, ...bech32.toWords(s.subarray(2))]), type: "segwit" };
  }
  if (s[0] === 0x51 && s.length === 34 && s[1] === 32) {
    return { address: bech32m.encode("bc", [1, ...bech32m.toWords(s.subarray(2))]), type: "taproot" };
  }
  return null;
}
