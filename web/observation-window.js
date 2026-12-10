const DAY_MS = 86400000;

export function utcPartialDays(start, end, from = "", to = "9999-12-31") {
  const a = typeof start === "number" ? start : Date.parse(start);
  const b = typeof end === "number" ? end : Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return [];
  const first = new Date(a).toISOString().slice(0, 10);
  const last = new Date(b).toISOString().slice(0, 10);
  return [...new Set([
    ...(a > Date.parse(first) ? [first] : []),
    ...(b < Date.parse(last) + DAY_MS - 1 ? [last] : []),
  ])].filter(day => day >= from && day <= to);
}

export function partialDayNote(days) {
  if (!days.length) return "";
  return "Partial UTC observation " + (days.length === 1 ? "day: " : "days: ") +
    days.join(", ") + ". These dates cover only part of a calendar day.";
}
