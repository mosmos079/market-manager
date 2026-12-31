// Pure validation helpers shared by the AI Edge Function and Deno unit tests.

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function sanitizeUpstreamMessage(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

export type JsonObjectExtraction =
  | { status: "missing" }
  | { status: "incomplete" }
  | { status: "invalid" }
  | { status: "ok"; value: unknown };

// Extract the first complete JSON object while respecting quoted braces and escapes.
export function extractFirstJsonObject(value: unknown): JsonObjectExtraction {
  if (typeof value !== "string") return { status: "missing" };
  const start = value.indexOf("{");
  if (start < 0) return { status: "missing" };

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < value.length; i++) {
    const ch = value[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return { status: "ok", value: JSON.parse(value.slice(start, i + 1)) };
        } catch {
          return { status: "invalid" };
        }
      }
    }
  }
  return { status: "incomplete" };
}
