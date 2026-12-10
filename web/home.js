import {partialDayNote, utcPartialDays} from "./observation-window.js";
import {showFreshness} from "./freshness.js";
import {investigationUrl} from "./event-link.js";

const monitorAnchors = new Set(["#map-panel", "#activity", "#records"]);
const root = new URL("./", import.meta.url);
function redirectMonitorAnchor() {
  if (!monitorAnchors.has(location.hash)) return false;
  const monitor = new URL("monitor/", root);
  monitor.hash = location.hash;
  location.replace(monitor.href);
  return true;
}

window.addEventListener("hashchange", redirectMonitorAnchor);
if (!redirectMonitorAnchor()) loadActivity();

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

async function loadActivity() {
  const cutoff = document.querySelector("#home-cutoff");
  const status = document.querySelector("#activity-status");
  const date = new Intl.DateTimeFormat("en-GB", {dateStyle: "medium", timeStyle: "short", timeZone: "UTC"});
  try {
    const response = await fetch(new URL("activity.json", root), {signal: AbortSignal.timeout(8000), cache: "no-cache"});
    if (!response.ok) throw new Error("Catalog briefing unavailable");
    const data = await response.json();
    const end = Date.parse(data.coverage_end), start = Date.parse(data.window_start);
    if (data.schema_version !== 1 || data.source !== "USGS Earthquake Catalog" ||
      !Number.isFinite(end) || !Number.isFinite(start) || end < start || !Number.isInteger(data.event_count) ||
      data.event_count < 0 || !Number.isFinite(data.minimum_magnitude) || !Array.isArray(data.events)) {
      throw new Error("Invalid catalog briefing");
    }
    showFreshness(cutoff, end);
    document.querySelector("#activity-count").textContent = data.event_count.toLocaleString("en");
    document.querySelector("#activity-window").textContent = "M" + data.minimum_magnitude + "+ cataloged earthquakes · " +
      date.format(start) + " to " + date.format(end) + " UTC";
    document.querySelector("#activity-summary").hidden = false;
    document.querySelector("#activity-partial").textContent = partialDayNote(utcPartialDays(start, end));
    const events = document.querySelector("#activity-events");
    for (const event of data.events) {
      const item = element("li");
      const link = element("a");
      link.href = investigationUrl(event.id);
      const location = element("span", event.location ?? "Location unavailable");
      const time = element("small", date.format(Date.parse(event.timestamp)) + " UTC");
      location.append(time);
      const arrow = element("span", "→");
      arrow.setAttribute("aria-hidden", "true");
      link.append(element("strong", "M" + event.magnitude), location, arrow);
      item.append(link);
      events.append(item);
    }
    status.hidden = data.events.length > 0;
    status.textContent = "No earthquake records in this observation window.";
  } catch {
    showFreshness(cutoff, null);
    status.textContent = "The catalog briefing is unavailable. The Seismic Monitor has the full catalog when its export is available.";
  }
}
