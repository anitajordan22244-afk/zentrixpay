import { describe, it, expect } from "vitest";
import { parsePayerFromXPayment } from "./parseXPayment.js";

function encode(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload)).toString("base64");
}

describe("parsePayerFromXPayment", () => {
  describe("EVM exact scheme — payload.authorization.from", () => {
    it("extracts payer from payload.authorization.from", () => {
      const header = encode({
        x402Version: 1,
        scheme: "exact",
        network: "eip155:8453",
        payload: {
          signature: "0xabc",
          authorization: {
            from: "0x1234567890abcdef1234567890abcdef12345678",
            to: "0xrecipient",
            value: "100000",
            validAfter: "0",
            validBefore: "9999999999",
            nonce: "0xdeadbeef",
          },
        },
      });
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBe("0x1234567890abcdef1234567890abcdef12345678");
      expect(parseError).toBeUndefined();
    });
  });

  describe("legacy Stellar — payload.authorization.address", () => {
    it("extracts payer from payload.authorization.address", () => {
      const header = encode({
        payload: {
          authorization: {
            address: "GABC123EXAMPLESTELLARADDRESS",
          },
        },
      });
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBe("GABC123EXAMPLESTELLARADDRESS");
      expect(parseError).toBeUndefined();
    });
  });

  describe("legacy top-level clientAddress", () => {
    it("extracts payer from clientAddress", () => {
      const header = encode({ clientAddress: "GCLIENT123EXAMPLEADDRESS" });
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBe("GCLIENT123EXAMPLEADDRESS");
      expect(parseError).toBeUndefined();
    });
  });

  describe("Stellar transaction payload — no extractable address", () => {
    it("returns undefined payer without error for Stellar XDR payload", () => {
      const header = encode({
        x402Version: 1,
        payload: { transaction: "AAAAAQAAAA..." },
      });
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toBeUndefined();
    });
  });

  describe("priority ordering", () => {
    it("prefers authorization.from over authorization.address", () => {
      const header = encode({
        payload: {
          authorization: {
            from: "0xfrom",
            address: "ADDRESS_FALLBACK",
          },
        },
      });
      const { payer } = parsePayerFromXPayment(header);
      expect(payer).toBe("0xfrom");
    });

    it("prefers authorization.address over clientAddress", () => {
      const header = encode({
        clientAddress: "TOP_LEVEL_CLIENT",
        payload: {
          authorization: {
            address: "AUTH_ADDRESS",
          },
        },
      });
      const { payer } = parsePayerFromXPayment(header);
      expect(payer).toBe("AUTH_ADDRESS");
    });
  });

  describe("malformed headers", () => {
    it("returns parseError for non-base64 input", () => {
      const { payer, parseError } = parsePayerFromXPayment("!!!not-base64!!!");
      expect(payer).toBeUndefined();
      expect(parseError).toMatch(/Failed to decode/);
    });

    it("returns parseError for base64 of non-JSON", () => {
      const header = Buffer.from("this is not json").toString("base64");
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toMatch(/Failed to decode/);
    });

    it("returns parseError for base64 of a JSON array (not an object)", () => {
      const header = Buffer.from(JSON.stringify([1, 2, 3])).toString("base64");
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toMatch(/not an object/);
    });

    it("returns parseError for base64 of null", () => {
      const header = Buffer.from("null").toString("base64");
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toMatch(/not an object/);
    });

    it("returns undefined payer without error for empty payload object", () => {
      const header = encode({});
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toBeUndefined();
    });

    it("returns undefined payer without error when authorization fields are empty strings", () => {
      const header = encode({
        payload: { authorization: { from: "", address: "" } },
        clientAddress: "",
      });
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toBeUndefined();
    });
  });

  describe("missing or non-string input (#407)", () => {
    it.each([
      ["undefined", undefined],
      ["null", null],
      ["empty string", ""],
    ])("returns neither payer nor error for %s", (_label, input) => {
      expect(parsePayerFromXPayment(input)).toEqual({
        payer: undefined,
        parseError: undefined,
      });
    });

    it("ignores a non-string value passed through from untyped callers", () => {
      const result = parsePayerFromXPayment(123 as unknown as string);
      expect(result).toEqual({ payer: undefined, parseError: undefined });
    });

    it("reports an empty header for whitespace-only input", () => {
      const { payer, parseError } = parsePayerFromXPayment("   \t ");
      expect(payer).toBeUndefined();
      expect(parseError).toBe("Failed to decode: empty header");
    });
  });

  describe("encoding variants (#407)", () => {
    it("trims surrounding whitespace before decoding", () => {
      const header = `  ${encode({ clientAddress: "GTRIMMED" })}\n`;
      expect(parsePayerFromXPayment(header).payer).toBe("GTRIMMED");
    });

    it("accepts raw (non-base64) JSON as a fallback", () => {
      const header = JSON.stringify({ payload: { authorization: { from: "0xraw" } } });
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBe("0xraw");
      expect(parseError).toBeUndefined();
    });

    it("accepts URL-safe base64", () => {
      // Pick a payload whose standard base64 contains '+' or '/'.
      const payload = { clientAddress: "G???>>>" };
      const standard = encode(payload);
      const urlSafe = standard.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      expect(urlSafe).not.toBe(standard);
      expect(parsePayerFromXPayment(urlSafe).payer).toBe("G???>>>");
    });

    it("returns parseError for truncated base64 JSON", () => {
      const header = encode({ clientAddress: "GTRUNCATED" }).slice(0, 12);
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toBe("Failed to decode: not valid base64-encoded JSON");
    });
  });

  describe("non-object JSON values (#407)", () => {
    it.each([
      ["a string", '"GSTRING"'],
      ["a number", "42"],
      ["a boolean", "true"],
    ])("returns parseError when the header decodes to %s", (_label, json) => {
      const header = Buffer.from(json).toString("base64");
      const { payer, parseError } = parsePayerFromXPayment(header);
      expect(payer).toBeUndefined();
      expect(parseError).toBe("Decoded header is not an object");
    });
  });

  describe("missing or wrongly typed fields (#407)", () => {
    it("returns no payer when payload is null", () => {
      expect(parsePayerFromXPayment(encode({ payload: null }))).toEqual({
        payer: undefined,
        parseError: undefined,
      });
    });

    it("returns no payer when payload has no authorization", () => {
      const header = encode({ payload: { signature: "0xabc" } });
      expect(parsePayerFromXPayment(header).payer).toBeUndefined();
    });

    it("skips a non-object authorization and falls back to clientAddress", () => {
      const header = encode({
        payload: { authorization: "GNOT_AN_OBJECT" },
        clientAddress: "GFALLBACK",
      });
      expect(parsePayerFromXPayment(header).payer).toBe("GFALLBACK");
    });

    it("skips a non-string authorization.from and uses authorization.address", () => {
      const header = encode({
        payload: { authorization: { from: 12345, address: "GADDRESS" } },
      });
      expect(parsePayerFromXPayment(header).payer).toBe("GADDRESS");
    });

    it("ignores non-string address and clientAddress values", () => {
      const header = encode({
        payload: { authorization: { from: null, address: { nested: "x" } } },
        clientAddress: ["GARRAY"],
      });
      expect(parsePayerFromXPayment(header)).toEqual({
        payer: undefined,
        parseError: undefined,
      });
    });

    it("does not fall back to clientAddress when a transaction XDR is present", () => {
      const header = encode({
        clientAddress: "GLEGACY",
        payload: { transaction: "AAAAAQAAAA..." },
      });
      expect(parsePayerFromXPayment(header)).toEqual({
        payer: undefined,
        parseError: undefined,
      });
    });

    it("still uses authorization fields when a transaction XDR is also present", () => {
      const header = encode({
        payload: { transaction: "AAAAAQAAAA...", authorization: { address: "GAUTH" } },
      });
      expect(parsePayerFromXPayment(header).payer).toBe("GAUTH");
    });
  });
});
