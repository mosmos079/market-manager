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

export function isValidSchedulePayload(value: unknown): value is {
  entries: Array<{ date: string; venue: string; vendors: string[] }>;
  questions: string[];
  notes: string[];
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (
    !Array.isArray(payload.entries) ||
    payload.entries.length > 100 ||
    !Array.isArray(payload.questions) ||
    !Array.isArray(payload.notes) ||
    !payload.questions.every((item) => typeof item === "string") ||
    !payload.notes.every((item) => typeof item === "string")
  ) return false;

  return payload.entries.every((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const item = entry as Record<string, unknown>;
    return typeof item.date === "string" &&
      typeof item.venue === "string" &&
      Array.isArray(item.vendors) &&
      item.vendors.every((vendor) => typeof vendor === "string");
  });
}

export function hasValidScheduleEntries(
  entries: Array<{ date: string; venue: string; vendors: string[] }>,
  allowedVenues: readonly string[],
): boolean {
  return entries.every((entry) =>
    (entry.date === "" || isValidIsoDate(entry.date)) &&
    (entry.venue === "" || allowedVenues.includes(entry.venue)) &&
    entry.vendors.every((vendor) => {
      const trimmed = vendor.trim();
      return trimmed.length > 0 && trimmed.length <= 80;
    })
  );
}

/**
 * Resolve the optional venue allow-list from a request without silently
 * discarding unknown names. Undefined means use the server's full allow-list;
 * an explicitly supplied list must contain only known string values.
 */
export function resolveAllowedVenues(
  value: unknown,
  allowedVenues: readonly string[],
): string[] | null {
  if (value === undefined) return [...allowedVenues];
  if (!Array.isArray(value) || !value.every((venue) =>
    typeof venue === "string" && allowedVenues.includes(venue)
  )) return null;
  // A caller-supplied allow-list must not repeat a venue: duplicates can
  // create ambiguous model instructions and duplicate choices in the draft.
  if (new Set(value).size !== value.length) return null;
  return [...value];
}
