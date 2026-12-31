import { isValidIsoDate, sanitizeUpstreamMessage } from "./validation.ts";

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
