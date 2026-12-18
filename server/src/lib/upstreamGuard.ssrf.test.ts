/**
 * SSRF guard edge cases (#395): blocked IP ranges, URL validation,
 * DNS rebinding at connect time, and redirect handling.
 */

import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dnsAnswers = new Map<string, { address: string; family: number }[]>();

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const lookup = (hostname: string, options: unknown, callback: unknown) => {
    const answers = dnsAnswers.get(hostname);
    if (!answers) {
      return (actual.lookup as unknown as (...args: unknown[]) => void)(
        hostname,
        options,
        callback,
      );
    }
    (callback as (err: null, addresses: typeof answers) => void)(null, answers);
  };
  return { ...actual, default: { ...actual, lookup }, lookup };
});

const { isPublicAddress, validateUpstreamUrl, UpstreamUrlError } = await import("./upstreamGuard.js");
const { sendUpstream, UpstreamError } = await import("./upstreamClient.js");

function request(url: string, allowPrivate = false) {
  return sendUpstream({
    url: new URL(url),
    method: "GET",
    headers: {},
    timeoutMs: 2_000,
    maxResponseBytes: 1_024,
    allowPrivate,
  });
}

describe("isPublicAddress — blocked ranges", () => {
  it.each([
    ["0.0.0.0", "this network"],
    ["100.64.0.1", "carrier-grade NAT"],
    ["169.254.169.254", "cloud metadata"],
    ["172.16.0.1", "private 172.16/12"],
    ["172.31.255.255", "private 172.16/12 upper bound"],
    ["192.0.0.8", "IETF protocol assignments"],
    ["192.0.2.1", "TEST-NET-1"],
    ["198.18.0.1", "benchmarking"],
    ["198.51.100.1", "TEST-NET-2"],
    ["203.0.113.1", "TEST-NET-3"],
    ["224.0.0.1", "multicast"],
    ["255.255.255.255", "broadcast"],
    ["::", "IPv6 unspecified"],
    ["fe80::1", "IPv6 link-local"],
    ["ff02::1", "IPv6 multicast"],
    ["64:ff9b::7f00:1", "NAT64 embedding loopback"],
    ["100::1", "IPv6 discard"],
    ["2001:db8::1", "IPv6 documentation"],
    ["::ffff:7f00:1", "hex IPv4-mapped loopback"],
    ["::ffff:a9fe:a9fe", "hex IPv4-mapped metadata"],
    ["::127.0.0.1", "IPv4-compatible loopback"],
  ])("blocks %s (%s)", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([["1.1.1.1"], ["172.32.0.1"], ["100.128.0.1"], ["::ffff:8.8.8.8"]])(
    "allows public address %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it("rejects strings that are not IP addresses", () => {
    expect(isPublicAddress("example.com")).toBe(false);
    expect(isPublicAddress("")).toBe(false);
  });
});

describe("validateUpstreamUrl — static checks", () => {
  it.each([
    ["http://localhost/api"],
    ["http://api.localhost/api"],
    ["http://metadata.google.internal/computeMetadata/v1"],
    ["http://169.254.169.254/latest/meta-data"],
    ["http://[::1]/api"],
    ["http://[::ffff:127.0.0.1]/api"],
  ])("rejects non-public target %s", (url) => {
    expect(() => validateUpstreamUrl(url, { allowPrivate: false })).toThrow(/public address/);
  });

  it("allows private targets only when allowPrivate is set", () => {
    expect(() => validateUpstreamUrl("http://localhost/api", { allowPrivate: true })).not.toThrow();
  });

  it("rejects non-http schemes, credentials and fragments", () => {
    expect(() => validateUpstreamUrl("file:///etc/passwd", { allowPrivate: false })).toThrow(
      UpstreamUrlError,
    );
    expect(() =>
      validateUpstreamUrl("https://user:pass@example.com/", { allowPrivate: false }),
    ).toThrow(/credentials/);
    expect(() => validateUpstreamUrl("https://example.com/#x", { allowPrivate: false })).toThrow(
      /fragment/,
    );
    expect(() => validateUpstreamUrl("not a url", { allowPrivate: false })).toThrow(
      /not a valid URL/,
    );
  });

  it("uses the field name in error messages", () => {
    expect(() =>
      validateUpstreamUrl("http://localhost/hook", { allowPrivate: false, field: "webhookUrl" }),
    ).toThrow(/webhookUrl/);
  });
});

describe("sendUpstream — DNS rebinding", () => {
  beforeEach(() => dnsAnswers.clear());

  it("refuses a hostname that resolves to a private address at connect time", async () => {
    dnsAnswers.set("rebind.example", [{ address: "127.0.0.1", family: 4 }]);
    const err = await request("http://rebind.example/").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as InstanceType<typeof UpstreamError>).kind).toBe("blocked");
  });

  it("refuses when any resolved address is private (mixed answers)", async () => {
    dnsAnswers.set("mixed.example", [
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    const err = await request("http://mixed.example/").catch((e: unknown) => e);
    expect((err as InstanceType<typeof UpstreamError>).kind).toBe("blocked");
  });

  it("refuses an IPv6 metadata-style answer", async () => {
    dnsAnswers.set("v6.example", [{ address: "::ffff:169.254.169.254", family: 6 }]);
    const err = await request("http://v6.example/").catch((e: unknown) => e);
    expect((err as InstanceType<typeof UpstreamError>).kind).toBe("blocked");
  });

  it("refuses literal private IPs before connecting", async () => {
    const err = await request("http://127.0.0.1:1/").catch((e: unknown) => e);
    expect((err as InstanceType<typeof UpstreamError>).kind).toBe("blocked");
  });
});

describe("sendUpstream — redirects", () => {
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("returns a redirect as-is instead of following it to a private address", async () => {
    const res = await request(`http://127.0.0.1:${port}/`, true);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("http://169.254.169.254/latest/meta-data");
  });
});
