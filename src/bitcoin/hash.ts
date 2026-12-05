import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

export { bytesToHex, hexToBytes };

export const sha256d = (b: Uint8Array): Uint8Array => sha256(sha256(b));
export const hash160 = (b: Uint8Array): Uint8Array => ripemd160(sha256(b));

/** Bitcoin displays hashes byte-reversed relative to their wire encoding. */
export const toDisplayHex = (b: Uint8Array): string => bytesToHex(Uint8Array.from(b).reverse());
export const fromDisplayHex = (hex: string): Uint8Array => hexToBytes(hex).reverse();
