/**
 * Issue #415: input-schema rejection tests aligned with the "Rules that apply
 * to every tool" table and the error shape in docs/mcp-tool-arguments.md.
 *
 * Every case asserts the stable issue `code` and `field` (what clients branch
 * on) and the message wording that explains the expected shape, and checks
 * that rejected values are never echoed back.
 */
import { describe, it, expect } from "vitest";
import {
  ToolValidationError,
  UnknownToolError,
  TOOL_ARGUMENT_SPECS,
  validateToolArgs,
  type ValidationIssueCode,
} from "./validation.js";

const SECRET_KEY = "S" + "B".repeat(55);
const WALLET = "G" + "A".repeat(55);

function rejection(tool: string, args: unknown): ToolValidationError {
  try {
    validateToolArgs(tool, args);
  } catch (err) {
    if (err instanceof ToolValidationError) return err;
    throw err;
  }
  throw new Error(`expected ${tool} to reject ${JSON.stringify(args)}`);
}

function codes(err: ToolValidationError): [string, ValidationIssueCode][] {
  return err.issues.map((i) => [i.field, i.code]);
}

describe("rules that apply to every tool (#415)", () => {
  it.each([null, undefined])("treats a %s argument bag as {}", (bag) => {
    expect(validateToolArgs("zentrixpay_wallet_info", bag)).toEqual({});
    expect(codes(rejection("zentrixpay_backup_state", bag))).toEqual([
      ["passphrase", "missing_required"],
    ]);
  });

  it.each([
    ["a string", "passphrase"],
    ["a number", 7],
    ["an array", ["a"]],
    ["a boolean", true],
  ])("rejects %s as the argument bag with not_an_object", (_label, bag) => {
    const err = rejection("zentrixpay_metrics", bag);
    expect(codes(err)).toEqual([["arguments", "not_an_object"]]);
    expect(err.message).toContain("arguments must be a JSON object");
  });

  it("rejects an unknown argument instead of ignoring it, and lists the accepted ones", () => {
    const err = rejection("zentrixpay_backup_state", {
      passphrase: "correct-horse",
      pasphrase: "x",
    });
    expect(codes(err)).toEqual([["pasphrase", "unknown_argument"]]);
    expect(err.message).toContain("pasphrase");
    expect(err.message).toContain("passphrase");
  });

  it("names every missing required argument", () => {
    const err = rejection("zentrixpay_restore_state", {});
    expect(codes(err)).toEqual([
      ["blob", "missing_required"],
      ["passphrase", "missing_required"],
    ]);
  });

  it("trims strings before use", () => {
    expect(validateToolArgs("zentrixpay_use_profile", { name: "  work.profile-1  " })).toEqual({
      name: "work.profile-1",
    });
  });

  it.each(["", "   ", "\t\n"])("rejects an empty or whitespace-only string %j", (value) => {
    const err = rejection("zentrixpay_use_profile", { name: value });
    expect(codes(err)).toEqual([["name", "empty_string"]]);
    expect(err.message).toContain("name must not be empty");
  });

  it("reports all problems together, in schema order, not in argument order", () => {
    const err = rejection("zentrixpay_register", {
      walletAddress: "not-a-key",
      email: "nope",
      extra: 1,
    });
    expect(codes(err)).toEqual([
      ["extra", "unknown_argument"],
      ["name", "missing_required"],
      ["email", "pattern_mismatch"],
      ["walletAddress", "pattern_mismatch"],
    ]);
    // One error, one message containing each problem.
    expect(err.message.startsWith("Invalid arguments for zentrixpay_register: ")).toBe(true);
    for (const issue of err.issues) expect(err.message).toContain(issue.message);
  });

  it("is deterministic for the same invalid call", () => {
    const bad = { format: "xml", limit: 0, nope: true };
    expect(rejection("zentrixpay_export_receipts", bad).message).toBe(
      rejection("zentrixpay_export_receipts", bad).message,
    );
  });
});

describe("each issue code is produced with a clear message (#415)", () => {
  const cases: [ValidationIssueCode, string, Record<string, unknown>, string, RegExp][] = [
    [
      "wrong_type",
      "zentrixpay_use_profile",
      { name: 42 },
      "name",
      /must be a string; received number/,
    ],
    ["wrong_type", "zentrixpay_metrics", { reset: "maybe" }, "reset", /must be a boolean/],
    [
      "wrong_type",
      "zentrixpay_debug_bundle",
      { auditLogLines: 1.5 },
      "auditLogLines",
      /must be an integer/,
    ],
    [
      "wrong_type",
      "zentrixpay_debug_bundle",
      { auditLogLines: "ten" },
      "auditLogLines",
      /must be an integer/,
    ],
    [
      "too_short",
      "zentrixpay_backup_state",
      { passphrase: "short" },
      "passphrase",
      /at least 8 characters/,
    ],
    ["too_short", "zentrixpay_debug_bundle", { auditLogLines: -1 }, "auditLogLines", /at least 0/],
    [
      "too_long",
      "zentrixpay_use_profile",
      { name: "p".repeat(65) },
      "name",
      /at most 64 characters; received 65/,
    ],
    ["too_long", "zentrixpay_debug_bundle", { auditLogLines: 501 }, "auditLogLines", /at most 500/],
    [
      "pattern_mismatch",
      "zentrixpay_use_profile",
      { name: "../etc" },
      "name",
      /letters, digits, dot, dash, or underscore/,
    ],
    [
      "pattern_mismatch",
      "zentrixpay_register",
      { name: "a", email: "a@b" },
      "email",
      /an email address/,
    ],
    [
      "not_in_enum",
      "zentrixpay_client_config",
      { client: "emacs" },
      "client",
      /must be one of: claude-code, /,
    ],
    [
      "not_in_enum",
      "zentrixpay_export_receipts",
      { format: "xml" },
      "format",
      /one of: json, csv, ndjson/,
    ],
    ["invalid_hash", "zentrixpay_tx_status", { txHash: "abc123" }, "txHash", /txHash/],
  ];

  it.each(cases)("%s: %s %j", (code, tool, args, field, message) => {
    const err = rejection(tool, args);
    const issue = err.issues.find((i) => i.field === field);
    expect(issue?.code).toBe(code);
    expect(issue?.message).toMatch(message);
  });

  it("covers every issue code reachable from the current specs", () => {
    const covered = new Set(cases.map(([code]) => code));
    for (const code of ["not_an_object", "unknown_argument", "missing_required", "empty_string"]) {
      covered.add(code as ValidationIssueCode);
    }
    // tag_array / string_array kinds are not used by any current spec.
    const kinds = new Set(
      Object.values(TOOL_ARGUMENT_SPECS).flatMap((spec) => Object.values(spec).map((s) => s.kind)),
    );
    const expected: ValidationIssueCode[] = [
      "not_an_object",
      "unknown_argument",
      "missing_required",
      "wrong_type",
      "empty_string",
      "too_short",
      "too_long",
      "pattern_mismatch",
      "not_in_enum",
      "invalid_hash",
      ...(kinds.has("tag_array") ? (["invalid_tag_array"] as const) : []),
      ...(kinds.has("string_array") ? (["invalid_string_array"] as const) : []),
    ];
    expect([...covered].sort()).toEqual([...expected].sort());
  });
});

describe("rejected values are never echoed back (#415)", () => {
  it.each([
    [
      "zentrixpay_repair_sponsored_account",
      { secretKey: "S-not-really-a-key-but-secret" },
      "S-not-really-a-key-but-secret",
    ],
    ["zentrixpay_import_wallet", { secretKey: SECRET_KEY.slice(0, 40) }, SECRET_KEY.slice(0, 40)],
    ["zentrixpay_backup_state", { passphrase: "hunter2" }, "hunter2"],
    ["zentrixpay_register", { name: "n", email: "leaked@@example" }, "leaked@@example"],
    ["zentrixpay_use_profile", { name: "secret-profile-!!" }, "secret-profile-!!"],
    ["zentrixpay_metrics", { reset: "token-xyz" }, "token-xyz"],
    ["zentrixpay_client_config", { client: "private-client-name" }, "private-client-name"],
  ])("%s does not include the rejected value in its error", (tool, args, value) => {
    const err = rejection(tool, args);
    expect(err.message).not.toContain(value);
    expect(JSON.stringify(err.issues)).not.toContain(value);
  });

  it("accepts the same fields when the values are well-formed", () => {
    expect(validateToolArgs("zentrixpay_import_wallet", { secretKey: SECRET_KEY })).toMatchObject({
      secretKey: SECRET_KEY,
    });
    expect(
      validateToolArgs("zentrixpay_register", {
        name: "Agent",
        email: "agent@example.com",
        walletAddress: WALLET,
      }),
    ).toMatchObject({ walletAddress: WALLET });
  });
});

describe("normalization and boundaries (#415)", () => {
  it.each([
    [true, true],
    [false, false],
    [1, true],
    [0, false],
    [" YES ", true],
    ["Off", false],
  ])("flag %j normalizes to %s", (input, expected) => {
    expect(validateToolArgs("zentrixpay_metrics", { reset: input })).toEqual({ reset: expected });
  });

  it.each([2, -1, "y", ""])("flag rejects %j", (input) => {
    expect(codes(rejection("zentrixpay_metrics", { reset: input }))).toEqual([
      ["reset", "wrong_type"],
    ]);
  });

  it("treats an optional argument set to null as omitted", () => {
    expect(validateToolArgs("zentrixpay_metrics", { reset: null })).toEqual({});
  });

  it("accepts integers given as numeric strings and the inclusive bounds", () => {
    expect(validateToolArgs("zentrixpay_debug_bundle", { auditLogLines: "0" })).toEqual({
      auditLogLines: 0,
    });
    expect(validateToolArgs("zentrixpay_debug_bundle", { auditLogLines: 500 })).toEqual({
      auditLogLines: 500,
    });
  });

  it("accepts a passphrase of exactly the minimum length", () => {
    expect(validateToolArgs("zentrixpay_backup_state", { passphrase: "12345678" })).toMatchObject({
      passphrase: "12345678",
    });
  });

  it("enum values are trimmed but case-sensitive", () => {
    expect(validateToolArgs("zentrixpay_export_receipts", { format: " csv " })).toEqual({
      format: "csv",
    });
    expect(codes(rejection("zentrixpay_export_receipts", { format: "CSV" }))).toEqual([
      ["format", "not_in_enum"],
    ]);
  });
});

describe("unknown tools (#415)", () => {
  it("raises UnknownToolError listing the available tools", () => {
    expect(() => validateToolArgs("zentrixpay_by", {})).toThrow(UnknownToolError);
    try {
      validateToolArgs("zentrixpay_by", {});
    } catch (err) {
      expect((err as Error).message).toMatch(/^Unknown tool: zentrixpay_by\. Available tools: /);
      expect((err as Error).message).toContain("zentrixpay_backup_state");
    }
  });
});
