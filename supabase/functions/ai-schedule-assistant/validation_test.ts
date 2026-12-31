import { extractFirstJsonObject, isValidIsoDate, sanitizeUpstreamMessage } from "./validation.ts";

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
