import { describe, expect, it } from "vitest";
import { STATS_MAX_RANGE_DAYS, buildStatsRange } from "./statsRange.js";

describe("buildStatsRange (#143)", () => {
  it("returns an open range when both fields are empty", () => {
    expect(buildStatsRange("", "")).toEqual({ ok: true, from: undefined, to: undefined });
  });

  it("makes the To day inclusive by sending the next midnight as an exclusive bound", () => {
    expect(buildStatsRange("2026-01-01", "2026-01-31")).toEqual({
      ok: true,
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-02-01T00:00:00.000Z",
    });
  });

  it("accepts a single-day range", () => {
    expect(buildStatsRange("2026-03-05", "2026-03-05")).toMatchObject({ ok: true });
  });

  it("rejects From after To", () => {
    expect(buildStatsRange("2026-02-02", "2026-02-01")).toMatchObject({ ok: false });
  });

  it("enforces the maximum range length", () => {
    const from = new Date("2026-01-01T00:00:00Z");
    const lastOk = new Date(from.getTime() + (STATS_MAX_RANGE_DAYS - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const tooFar = new Date(from.getTime() + STATS_MAX_RANGE_DAYS * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(buildStatsRange("2026-01-01", lastOk)).toMatchObject({ ok: true });
    expect(buildStatsRange("2026-01-01", tooFar)).toMatchObject({ ok: false });
  });

  it("rejects malformed and impossible dates", () => {
    expect(buildStatsRange("2026-02-31", "")).toMatchObject({ ok: false });
    expect(buildStatsRange("", "01/02/2026")).toMatchObject({ ok: false });
  });

  it("handles leap day boundaries", () => {
    expect(buildStatsRange("2024-02-29", "2024-02-29")).toEqual({
      ok: true,
      from: "2024-02-29T00:00:00.000Z",
      to: "2024-03-01T00:00:00.000Z",
    });
    expect(buildStatsRange("2024-02-28", "2024-02-29")).toEqual({
      ok: true,
      from: "2024-02-28T00:00:00.000Z",
      to: "2024-03-01T00:00:00.000Z",
    });
    expect(buildStatsRange("2025-02-29", "")).toMatchObject({ ok: false });
  });

  it("handles year and month boundaries", () => {
    expect(buildStatsRange("2025-12-31", "2025-12-31")).toEqual({
      ok: true,
      from: "2025-12-31T00:00:00.000Z",
      to: "2026-01-01T00:00:00.000Z",
    });
    expect(buildStatsRange("2026-01-31", "2026-01-31")).toEqual({
      ok: true,
      from: "2026-01-31T00:00:00.000Z",
      to: "2026-02-01T00:00:00.000Z",
    });
  });

  it("parses dates as UTC regardless of the local time zone", () => {
    const originalTz = process.env.TZ;
    try {
      process.env.TZ = "America/Los_Angeles";
      expect(buildStatsRange("2026-01-01", "2026-01-01")).toEqual({
        ok: true,
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-01-02T00:00:00.000Z",
      });
      process.env.TZ = "Pacific/Kiritimati";
      expect(buildStatsRange("2026-01-01", "2026-01-01")).toEqual({
        ok: true,
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-01-02T00:00:00.000Z",
      });
    } finally {
      if (originalTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalTz;
      }
    }
  });

  it("accepts an open-ended range with only From or only To", () => {
    expect(buildStatsRange("2026-01-01", "")).toEqual({
      ok: true,
      from: "2026-01-01T00:00:00.000Z",
      to: undefined,
    });
    expect(buildStatsRange("", "2026-01-31")).toEqual({
      ok: true,
      from: undefined,
      to: "2026-02-01T00:00:00.000Z",
    });
  });

  it("rejects invalid To values", () => {
    expect(buildStatsRange("", "2026-13-01")).toMatchObject({ ok: false });
    expect(buildStatsRange("", "2026-00-10")).toMatchObject({ ok: false });
    expect(buildStatsRange("", "2026-04-31")).toMatchObject({ ok: false });
    expect(buildStatsRange("", "not-a-date")).toMatchObject({ ok: false });
    expect(buildStatsRange("", "2026-1-1")).toMatchObject({ ok: false });
  });

  it("rejects invalid From values", () => {
    expect(buildStatsRange("2026-13-01", "")).toMatchObject({ ok: false });
    expect(buildStatsRange("2026-00-10", "")).toMatchObject({ ok: false });
    expect(buildStatsRange("2026-04-31", "")).toMatchObject({ ok: false });
    expect(buildStatsRange("not-a-date", "")).toMatchObject({ ok: false });
    expect(buildStatsRange("2026-1-1", "")).toMatchObject({ ok: false });
  });

  it("rejects From after To even when both are valid", () => {
    expect(buildStatsRange("2026-03-01", "2026-02-28")).toMatchObject({ ok: false });
    expect(buildStatsRange("2026-01-02", "2026-01-01")).toMatchObject({ ok: false });
  });
});
