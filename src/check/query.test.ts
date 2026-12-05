import { describe, expect, it } from "vitest";
import { parseQuery } from "./query.js";

const TX = "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16";

describe("parseQuery", () => {
  it.each([
    ["9", { kind: "height", height: 9 }],
    ["36,288", { kind: "height", height: 36288 }],
    ["block 9", { kind: "height", height: 9 }],
    ["#170", { kind: "height", height: 170 }],
    ["  1 000 ", { kind: "height", height: 1000 }],
  ])("reads %j as a height", (input, want) => expect(parseQuery(input)).toEqual(want));

  it.each([
    ["1-500", 1, 500],
    ["20000 to 21000", 20000, 21000],
    ["1..9", 1, 9],
    ["500 - 1", 1, 500],
    ["20,000–21,000", 20000, 21000],
  ])("reads %j as a range", (input, from, to) => expect(parseQuery(input)).toEqual({ kind: "range", from, to }));

  it("reads a txid, case-insensitively", () => {
    expect(parseQuery(TX.toUpperCase())).toEqual({ kind: "txid", txid: TX });
  });

  it("recognises a block hash by its leading zeros", () => {
    const h = "000000008d9dc510f23c2657fc4f67bea30078cc05a90eb89e84cc475c080805";
    expect(parseQuery(h)).toEqual({ kind: "blockhash", hash: h });
  });

  it("reads legacy addresses, and flags address types that did not exist in 2009-2010", () => {
    expect(parseQuery("12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S")).toEqual({
      kind: "address",
      address: "12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S",
      type: "p2pkh",
    });
    expect(parseQuery("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy")).toMatchObject({ kind: "address", type: "p2sh" });
    expect(parseQuery("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq")).toMatchObject({ kind: "address", type: "segwit" });
  });

  it("rejects an address with an invalid checksum", () => {
    expect(parseQuery("12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3T").kind).toBe("invalid");
  });

  it("returns empty for blank input and invalid with a hint otherwise", () => {
    expect(parseQuery("   ")).toEqual({ kind: "empty" });
    const q = parseQuery("satoshi");
    expect(q.kind).toBe("invalid");
  });

  it("rejects negative or absurd heights", () => {
    expect(parseQuery("-5").kind).toBe("invalid");
    expect(parseQuery("99999999999").kind).toBe("invalid");
  });
});
