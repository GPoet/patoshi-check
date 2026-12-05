import { base58check, bech32 } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

export type Query =
  | { kind: "empty" }
  | { kind: "height"; height: number }
  | { kind: "range"; from: number; to: number }
  | { kind: "txid"; txid: string }
  | { kind: "blockhash"; hash: string }
  | { kind: "address"; address: string; type: "p2pkh" | "p2sh" | "segwit" }
  | { kind: "invalid"; hint: string };

const MAX_HEIGHT = 10_000_000;
const b58c = base58check(sha256);

const num = (s: string): number | null => {
  const clean = s.replace(/[,\s_]/g, "");
  if (!/^\d+$/.test(clean)) return null;
  const n = Number(clean);
  return n <= MAX_HEIGHT ? n : null;
};

function legacyAddress(s: string): "p2pkh" | "p2sh" | null {
  if (!/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s)) return null;
  try {
    const payload = b58c.decode(s);
    if (payload.length !== 21) return null;
    if (payload[0] === 0x00) return "p2pkh";
    if (payload[0] === 0x05) return "p2sh";
    return null;
  } catch {
    return null;
  }
}

function segwitAddress(s: string): boolean {
  if (!/^bc1[02-9ac-hj-np-z]{8,87}$/i.test(s)) return false;
  try {
    bech32.decode(s.toLowerCase() as `${string}1${string}`, 90);
    return true;
  } catch {
    // bech32m (taproot) uses a different checksum; accept the shape for type detection
    return /^bc1p/i.test(s);
  }
}

export function parseQuery(raw: string): Query {
  const s = raw.trim();
  if (!s) return { kind: "empty" };

  if (/^[0-9a-f]{64}$/i.test(s)) {
    const hex = s.toLowerCase();
    return hex.startsWith("00000000") ? { kind: "blockhash", hash: hex } : { kind: "txid", txid: hex };
  }

  const legacy = legacyAddress(s);
  if (legacy) return { kind: "address", address: s, type: legacy };
  if (segwitAddress(s)) return { kind: "address", address: s.toLowerCase(), type: "segwit" };
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s)) return { kind: "invalid", hint: "That looks like an address, but its checksum is wrong. Check for a typo." };

  const range = /^([\d,\s_]+?)\s*(?:-|–|—|\.\.|to)\s*([\d,\s_]+)$/i.exec(s);
  if (range) {
    const a = num(range[1]);
    const b = num(range[2]);
    if (a !== null && b !== null) return { kind: "range", from: Math.min(a, b), to: Math.max(a, b) };
  }

  const height = num(s.replace(/^(block\s*|#)/i, ""));
  if (height !== null) return { kind: "height", height };

  return { kind: "invalid", hint: "Enter a block height, a range like 1-500, a transaction ID or an address." };
}
