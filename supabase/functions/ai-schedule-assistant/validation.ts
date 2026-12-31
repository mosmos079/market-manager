// Pure validation helpers shared by the AI Edge Function and Deno unit tests.

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function sanitizeUpstreamMessage(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\\u0000-\\u001f\\u007f]/g, " ").replace(/\\s+/g, " ").trim().slice(0, 300);
}
