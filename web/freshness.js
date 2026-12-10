const formatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
});
export const STALE_HOURS = 8;

export function catalogFreshness(cutoff, now = Date.now()) {
  const end = typeof cutoff === "number" ? cutoff : Date.parse(cutoff);
  if (!Number.isFinite(end)) return {state: "unavailable", label: "USGS catalog cutoff unavailable"};
  const state = now - end >= STALE_HOURS * 3600000 ? "stale" : "fresh";
  return {state, label: (state === "stale" ? "Stale catalog" : "Catalog through") + " · " + formatter.format(end) + " UTC"};
}

export function showFreshness(element, cutoff) {
  const status = catalogFreshness(cutoff);
  element.dataset.state = status.state;
  element.textContent = status.label;
  element.title = "Rolling catalog snapshots are marked stale after " + STALE_HOURS + " hours.";
}
