import { extractFirstJsonObject, hasValidScheduleEntries, isValidIsoDate, isValidSchedulePayload, resolveAllowedVenues, sanitizeUpstreamMessage } from "./validation.ts";

Deno.test("isValidIsoDate accepts a real ISO calendar date", () => {
  if (!isValidIsoDate("2026-12-31")) throw new Error("Expected valid date to pass");
});

Deno.test("isValidIsoDate rejects malformed and impossible dates", () => {
  for (const value of ["", "2026-2-03", "2026-02-31", "31-12-2026", null, 20261231]) {
    if (isValidIsoDate(value)) throw new Error(`Expected invalid date to fail: ${String(value)}`);
  }
});

Deno.test("sanitizeUpstreamMessage rejects non-string and whitespace-only values", () => {
  if (sanitizeUpstreamMessage({ message: "unsafe" }) !== "") throw new Error("Non-string message must be empty");
  if (sanitizeUpstreamMessage("  \n  ") !== "") throw new Error("Whitespace-only message must be empty");
});

Deno.test("sanitizeUpstreamMessage removes controls, collapses whitespace, and caps length", () => {
  const value = sanitizeUpstreamMessage("  first\nsecond\u0000third  ");
  if (value !== "first second third") throw new Error(`Unexpected sanitized value: ${value}`);
  if (sanitizeUpstreamMessage("x".repeat(400)).length !== 300) {
    throw new Error("Sanitized message must be limited to 300 characters");
  }
});

Deno.test("extractFirstJsonObject parses the first complete object and ignores trailing text", () => {
  const result = extractFirstJsonObject('prefix {"entries":[],"note":"ok"} trailing text');
  if (result.status !== "ok" || !result.value || typeof result.value !== "object") {
    throw new Error("Expected a parsed JSON object");
  }
  if ((result.value as { note?: string }).note !== "ok") throw new Error("Unexpected parsed JSON value");
});

Deno.test("extractFirstJsonObject respects braces and escaped quotes inside strings", () => {
  const result = extractFirstJsonObject('{"text":"brace } and quote \\""}');
  if (result.status !== "ok") throw new Error("Expected braces in strings to be ignored");
});

Deno.test("extractFirstJsonObject distinguishes missing, incomplete, and invalid JSON", () => {
  if (extractFirstJsonObject("no object here").status !== "missing") throw new Error("Expected missing status");
  if (extractFirstJsonObject('{"entries":[').status !== "incomplete") throw new Error("Expected incomplete status");
  if (extractFirstJsonObject("{not-json}").status !== "invalid") throw new Error("Expected invalid status");
});

Deno.test("isValidSchedulePayload accepts a correctly shaped schedule draft", () => {
  const value = {
    entries: [{ date: "2026-12-31", venue: "奇岩", vendors: ["測試攤商"] }],
    questions: [],
    notes: ["待確認"],
  };
  if (!isValidSchedulePayload(value)) throw new Error("Expected valid schedule payload");
});

Deno.test("isValidSchedulePayload rejects malformed top-level and entry fields", () => {
  const invalidValues: unknown[] = [
    null,
    [],
    {},
    { entries: [], questions: [], notes: "not-array" },
    { entries: [], questions: [1], notes: [] },
    { entries: [{ date: "2026-12-31", venue: "奇岩", vendors: ["A", 2] }], questions: [], notes: [] },
    { entries: [null], questions: [], notes: [] },
  ];
  for (const value of invalidValues) {
    if (isValidSchedulePayload(value)) throw new Error("Expected malformed payload to fail");
  }
});

Deno.test("isValidSchedulePayload rejects more than 100 entries", () => {
  const entries = Array.from({ length: 101 }, () => ({
    date: "2026-12-31", venue: "奇岩", vendors: [],
  }));
  if (isValidSchedulePayload({ entries, questions: [], notes: [] })) {
    throw new Error("Expected oversized entry list to fail");
  }
});

Deno.test("hasValidScheduleEntries accepts valid and intentionally unresolved draft fields", () => {
  const venues = ["奇岩", "唭哩岸早餐"];
  const entries = [
    { date: "2026-12-31", venue: "奇岩", vendors: ["測試攤商"] },
    { date: "", venue: "", vendors: [] },
  ];
  if (!hasValidScheduleEntries(entries, venues)) {
    throw new Error("Expected valid or unresolved draft entries to pass");
  }
});

Deno.test("hasValidScheduleEntries rejects impossible dates and unknown venues", () => {
  const venues = ["奇岩", "唭哩岸早餐"];
  const invalid = [
    [{ date: "2026-02-31", venue: "奇岩", vendors: ["A"] }],
    [{ date: "2026-12-31", venue: "唭哩岸", vendors: ["A"] }],
    [{ date: "2026-12-31", venue: "奇岩", vendors: ["  "] }],
    [{ date: "2026-12-31", venue: "奇岩", vendors: ["x".repeat(81)] }],
  ];
  for (const entries of invalid) {
    if (hasValidScheduleEntries(entries, venues)) {
      throw new Error("Expected invalid schedule entry to fail");
    }
  }
});


Deno.test("isValidSchedulePayload rejects missing required arrays and non-string notes", () => {
  const invalidValues: unknown[] = [
    { entries: [], questions: [] },
    { entries: [], notes: [] },
    { entries: [], questions: [], notes: [null] },
    { entries: [{ date: "2026-12-31", venue: "奇岩", vendors: "甲攤" }], questions: [], notes: [] },
    { entries: [{ date: "2026-12-31", venue: "奇岩", vendors: [] }], questions: "請確認", notes: [] },
  ];
  for (const value of invalidValues) {
    if (isValidSchedulePayload(value)) {
      throw new Error("Expected missing or incorrectly typed required fields to fail");
    }
  }
});

Deno.test("hasValidScheduleEntries accepts vendor names up to 80 characters", () => {
  const entries = [{
    date: "2026-12-31",
    venue: "奇岩",
    vendors: ["x".repeat(80)],
  }];
  if (!hasValidScheduleEntries(entries, ["奇岩"])) {
    throw new Error("Expected an 80-character vendor name to pass");
  }
});

Deno.test("isValidIsoDate handles leap-year boundaries", () => {
  if (!isValidIsoDate("2024-02-29")) throw new Error("Expected leap day in a leap year to pass");
  for (const value of ["2025-02-29", "2100-02-29", "2000-02-29"]) {
    const expectedValid = value === "2000-02-29";
    if (isValidIsoDate(value) !== expectedValid) {
      throw new Error(`Unexpected leap-year validation result for ${value}`);
    }
  }
});

Deno.test("extractFirstJsonObject handles nested values and escaped string content", () => {
  const expected = {
    entries: [{ date: "2026-12-31", venue: "奇岩", vendors: ["攤商 \\ 甲"] }],
    note: 'quoted "text" and a closing brace } inside a string',
    nested: { enabled: true, count: 2 },
  };
  const encoded = JSON.stringify(expected);
  const result = extractFirstJsonObject(`provider prefix ${encoded} trailing text`);
  if (result.status !== "ok") throw new Error("Expected nested JSON object to parse");
  if (JSON.stringify(result.value) !== encoded) {
    throw new Error("Parsed nested JSON did not preserve escaped string content");
  }
});

Deno.test("resolveAllowedVenues defaults only when omitted", () => {
  const allowed = ["奇岩", "唭哩岸早餐"];
  const result = resolveAllowedVenues(undefined, allowed);
  if (!result || result.length !== 2 || result[0] !== "奇岩" || result[1] !== "唭哩岸早餐") {
    throw new Error("Omitted venues should resolve to a copy of the server allow-list");
  }
  result.pop();
  if (allowed.length !== 2) throw new Error("Resolved venues must not mutate the server allow-list");
});

Deno.test("resolveAllowedVenues accepts a valid explicit subset and empty list", () => {
  const allowed = ["奇岩", "唭哩岸早餐"];
  const subset = resolveAllowedVenues(["奇岩"], allowed);
  if (!subset || subset.length !== 1 || subset[0] !== "奇岩") {
    throw new Error("Expected valid explicit venue subset to pass");
  }
  const empty = resolveAllowedVenues([], allowed);
  if (!empty || empty.length !== 0) throw new Error("Expected an explicit empty list to remain empty");
});

Deno.test("resolveAllowedVenues rejects unknown or malformed entries instead of dropping them", () => {
  const allowed = ["奇岩", "唭哩岸早餐"];
  const invalid: unknown[] = [
    ["奇岩", "不存在的場次"],
    ["奇岩", 123],
    ["奇岩", "奇岩"],
    "奇岩",
    null,
    {},
  ];
  for (const value of invalid) {
    if (resolveAllowedVenues(value, allowed) !== null) {
      throw new Error("Expected invalid explicit venue list to be rejected");
    }
  }
});
