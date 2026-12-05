import { describe, expect, it } from "vitest";
import { parseHeader, checkProofOfWork } from "./header.js";
import { buildCoinbaseTx, txidOf, parseCoinbaseScriptSig } from "./coinbase.js";
import { p2pkAddress, scriptFromAsm, pubkeyFromP2pk } from "./script.js";

// Block 9: its coinbase output is the one Satoshi spent to Hal Finney in block 170.
const BLOCK9_HEADER =
  "01000000c60ddef1b7618ca2348a46e868afc26e3efc68226c78aa47f8488c4000000000c997a5e56e104102fa209c6a852dd90660a20b2d9c352423edce25857fcd37047fca6649ffff001d28404f53";
const BLOCK9_HASH = "000000008d9dc510f23c2657fc4f67bea30078cc05a90eb89e84cc475c080805";
const BLOCK9_COINBASE_TXID = "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9";
const BLOCK9_PUBKEY =
  "0411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3";

const GENESIS_PUBKEY =
  "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";

describe("block header", () => {
  it("parses fields and recomputes the block hash", () => {
    const h = parseHeader(BLOCK9_HEADER);
    expect(h.hash).toBe(BLOCK9_HASH);
    expect(h.version).toBe(1);
    expect(h.prevHash).toBe("00000000408c48f847aa786c2268fc3e6ec2af68e8468a34a28c61b7f1de0dc6");
    expect(h.merkleRoot).toBe(BLOCK9_COINBASE_TXID);
    expect(h.bits).toBe(0x1d00ffff);
    expect(h.nonce).toBe(0x534f4028);
    expect(h.time).toBe(1231473279);
  });

  it("accepts real proof of work", () => {
    expect(checkProofOfWork(parseHeader(BLOCK9_HEADER))).toBe(true);
  });

  it("rejects a header whose nonce was tampered with", () => {
    const tampered = BLOCK9_HEADER.slice(0, -8) + "00000000";
    expect(checkProofOfWork(parseHeader(tampered))).toBe(false);
  });

  it("rejects headers that are not 80 bytes", () => {
    expect(() => parseHeader(BLOCK9_HEADER.slice(2))).toThrow();
  });
});

describe("coinbase", () => {
  it("rebuilds block 9's coinbase tx and matches the known txid", () => {
    const script = scriptFromAsm(`OP_PUSHBYTES_65 ${BLOCK9_PUBKEY} OP_CHECKSIG`);
    const tx = buildCoinbaseTx("04ffff001d0134", 5_000_000_000, script);
    expect(txidOf(tx)).toBe(BLOCK9_COINBASE_TXID);
  });

  it("extracts the ExtraNonce from Satoshi-client scriptSigs", () => {
    expect(parseCoinbaseScriptSig("04ffff001d0134").extraNonce).toBe(0x34);
    expect(parseCoinbaseScriptSig("04ffff001d013e").extraNonce).toBe(0x3e);
    // two-byte little-endian push: 0x0102 = 258
    expect(parseCoinbaseScriptSig("04ffff001d020201").extraNonce).toBe(258);
  });

  it("returns null ExtraNonce for scriptSigs that do not follow the bits+extranonce layout", () => {
    expect(parseCoinbaseScriptSig("03a08601").extraNonce).toBeNull();
    expect(parseCoinbaseScriptSig("").extraNonce).toBeNull();
  });
});

describe("script and address", () => {
  it("derives the genesis P2PKH display address from its P2PK pubkey", () => {
    expect(p2pkAddress(GENESIS_PUBKEY)).toBe("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa");
  });

  it("derives block 9's display address", () => {
    expect(p2pkAddress(BLOCK9_PUBKEY)).toBe("12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S");
  });

  it("extracts the pubkey only from P2PK scripts", () => {
    const p2pk = scriptFromAsm(`OP_PUSHBYTES_65 ${BLOCK9_PUBKEY} OP_CHECKSIG`);
    expect(pubkeyFromP2pk(p2pk)).toBe(BLOCK9_PUBKEY);
    const p2pkh = scriptFromAsm(
      "OP_DUP OP_HASH160 OP_PUSHBYTES_20 11b366edfc0a8b66feebae5c2e25a7b6a5d1cf31 OP_EQUALVERIFY OP_CHECKSIG",
    );
    expect(pubkeyFromP2pk(p2pkh)).toBeNull();
  });

  it("refuses unknown opcodes instead of guessing", () => {
    expect(() => scriptFromAsm("OP_WHATEVER 00")).toThrow();
  });
});
