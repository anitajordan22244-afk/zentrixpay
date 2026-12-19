import { afterEach, describe, expect, it, vi } from "vitest";
import { explorerTxUrl } from "./stellarExplorer.js";
import {
  buildContentSecurityPolicy,
  originOf,
} from "./contentSecurityPolicy.js";

describe("explorerTxUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses the Stellar Expert testnet explorer by default", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "testnet");
    expect(explorerTxUrl("abc123")).toBe("https://stellar.expert/explorer/testnet/tx/abc123");
  });

  it("uses the public explorer for mainnet", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "mainnet");
    expect(explorerTxUrl("abc123")).toBe("https://stellar.expert/explorer/public/tx/abc123");
  });

  describe.each([
    ["mainnet", "https://stellar.expert/explorer/public/tx/abc123"],
    ["testnet", "https://stellar.expert/explorer/testnet/tx/abc123"],
  ])("network %s", (network, expected) => {
    it("builds the exact Stellar Expert URL for a valid transaction hash", () => {
      vi.stubEnv("VITE_STELLAR_NETWORK", network);
      expect(explorerTxUrl("abc123")).toBe(expected);
    });

    it("URL-encodes special characters in the transaction hash", () => {
      vi.stubEnv("VITE_STELLAR_NETWORK", network);
      const hash = "abc/123?x=1&y=2 #frag";
      expect(explorerTxUrl(hash)).toBe(
        `${expected.replace("abc123", "")}${encodeURIComponent(hash)}`,
      );
    });
  });

  it("falls back to the testnet explorer when VITE_STELLAR_NETWORK is unset", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", undefined as unknown as string);
    expect(explorerTxUrl("abc123")).toBe("https://stellar.expert/explorer/testnet/tx/abc123");
  });

  it("falls back to the testnet explorer for unknown network values", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "futurenet");
    expect(explorerTxUrl("abc123")).toBe("https://stellar.expert/explorer/testnet/tx/abc123");
  });

  it("returns an empty string when the transaction id is missing", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "mainnet");
    expect(explorerTxUrl("")).toBe("");
    expect(explorerTxUrl(undefined as unknown as string)).toBe("");
    expect(explorerTxUrl(null as unknown as string)).toBe("");
  });

  it("trims surrounding whitespace before building the URL", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "mainnet");
    expect(explorerTxUrl("  abc123  ")).toBe(
      "https://stellar.expert/explorer/public/tx/abc123",
    );
  });

  it("returns an empty string for whitespace-only ids", () => {
    vi.stubEnv("VITE_STELLAR_NETWORK", "testnet");
    expect(explorerTxUrl("   ")).toBe("");
  });
});

describe("originOf", () => {
  it("returns the origin for valid http(s) URLs", () => {
    expect(originOf("https://api.example.com/v1/transactions")).toBe(
      "https://api.example.com",
    );
    expect(originOf("http://localhost:8000/api")).toBe("http://localhost:8000");
  });

  it("returns undefined for missing or empty values", () => {
    expect(originOf(undefined)).toBeUndefined();
    expect(originOf("")).toBeUndefined();
    expect(originOf("   ")).toBeUndefined();
  });

  it("returns undefined for invalid URLs", () => {
    expect(originOf("not a url")).toBeUndefined();
    expect(originOf("://missing-scheme")).toBeUndefined();
  });

  it("returns undefined for non-http(s) URLs", () => {
    expect(originOf("ws://api.example.com")).toBeUndefined();
    expect(originOf("javascript:alert(1)")).toBeUndefined();
    expect(originOf("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(originOf("ftp://files.example.com")).toBeUndefined();
  });
});

describe("buildContentSecurityPolicy", () => {
  it("builds a policy with no options", () => {
    const policy = buildContentSecurityPolicy();

    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain("frame-ancestors");
  });

  it("includes apiBase and sentryDsn origins in connect-src", () => {
    const policy = buildContentSecurityPolicy({
      apiBase: "https://api.example.com/v1",
      sentryDsn: "https://public@o123.ingest.sentry.io/456",
    });

    expect(policy).toContain("connect-src 'self' https://api.example.com https://o123.ingest.sentry.io");
    expect(policy).not.toContain("frame-ancestors");
  });

  it("ignores invalid apiBase and sentryDsn values", () => {
    const policy = buildContentSecurityPolicy({
      apiBase: "not a url",
      sentryDsn: "javascript:alert(1)",
    });

    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain("not a url");
    expect(policy).not.toContain("javascript:");
    expect(policy).not.toContain("frame-ancestors");
  });

  it("does not duplicate origins when apiBase and sentryDsn share an origin", () => {
    const policy = buildContentSecurityPolicy({
      apiBase: "https://api.example.com/v1",
      sentryDsn: "https://api.example.com/sentry",
    });

    const connectSrc = policy
      .split(";")
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith("connect-src"));

    expect(connectSrc).toBe("connect-src 'self' https://api.example.com");
  });

  it("excludes frame-ancestors from the generated directive string", () => {
    const policy = buildContentSecurityPolicy({
      apiBase: "https://api.example.com",
      sentryDsn: "https://public@o123.ingest.sentry.io/456",
    });

    expect(policy).not.toMatch(/frame-ancestors/i);
  });
});