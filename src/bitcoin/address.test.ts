import { describe, expect, it } from "vitest";
import { base58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "./hash.js";
import { scriptToAddress } from "./address.js";

describe("scriptToAddress", () => {
  it("P2PKH: the genesis address", () => {
    expect(scriptToAddress("76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac")).toEqual({ address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", type: "p2pkh" });
  });

  it("P2PK: shown under its derived address, flagged as pay-to-pubkey", () => {
    const pk = "0411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3";
    expect(scriptToAddress(`41${pk}ac`)).toEqual({ address: "12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S", type: "p2pk" });
  });

  it("P2SH round-trips a known address", () => {
    const hash = bytesToHex(base58check(sha256).decode("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy").slice(1));
    expect(scriptToAddress(`a914${hash}87`)).toEqual({ address: "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", type: "p2sh" });
  });

  it("P2WPKH: BIP173 test vector", () => {
    expect(scriptToAddress("0014751e76e8199196d454941c45d1b3a323f1433bd6")).toEqual({ address: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", type: "segwit" });
  });

  it("P2TR: BIP350 test vector", () => {
    expect(scriptToAddress("512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798")).toEqual({
      address: "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
      type: "taproot",
    });
  });

  it("returns null for scripts with no standard address (e.g. OP_RETURN)", () => {
    expect(scriptToAddress("6a0b68656c6c6f20776f726c64")).toBeNull();
  });
});
