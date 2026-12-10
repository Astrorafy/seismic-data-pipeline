import {partialDayNote, utcPartialDays} from "./observation-window.js";
import {showFreshness} from "./freshness.js";
import {bands, bandFor, DAY, dateKey, eventName, filterEvents, magnitude, summarize} from "./analytics.js";
import {createMap} from "./map.js";
import {investigationUrl} from "./event-link.js";

const byId = id => document.getElementById(id);
const count = new Intl.NumberFormat("en");
const utc = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
});
const PAGE_SIZE = 10;
let snapshot;
let filtered = [];
let byEventId = new Map();
let selected;
let activeBand = "";
let page = 0;
let defaults;
const map = createMap(byId("map"), id => selectEvent(id, false));

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setText(id, value) {
  byId(id).textContent = value;
}

function setMessage(id, message) {
  setText(id, message);
  byId(id).hidden = !message;
}

function dates() {
  return {from: byId("from").value, to: byId("to").value};
}

function setDates(from, to) {
  byId("from").value = from;
  byId("to").value = to;
}

function selectEvent(id, center) {
  selected = byEventId.get(id);
  const detail = byId("event-detail");
  map.select(selected, center);
  detail.hidden = !selected;
  if (!selected) return;
  const event = selected;
  const title = element("strong", "M" + magnitude(event.magnitude) + " · " + eventName(event));
  const metadata = element("p", utc.format(event.time) + " UTC · " + event.depth_km.toFixed(1)
    + " km depth · " + event.latitude.toFixed(2) + "°, " + event.longitude.toFixed(2) + "°");
  const link = element("a", "USGS event details ↗");
  link.href = "https://earthquake.usgs.gov/earthquakes/eventpage/" + encodeURIComponent(event.id);
  const investigation = element("a", "Investigate earthquake");
  investigation.href = investigationUrl(event.id);
  const links = element("div", undefined, "event-links");
  links.append(investigation, link);
  detail.replaceChildren(title, metadata, links);
  if (center) {
    investigation.focus({preventScroll: true});
    byId("map-panel").scrollIntoView({block: "start"});
  }
}

function renderMetrics() {
  const {maximum, median, strong} = summarize(filtered);
  setText("event-count", count.format(filtered.length));
  setText("largest", maximum ? "M" + magnitude(maximum.magnitude) : "—");
  setText("largest-place", maximum ? eventName(maximum) : "No matching events");
  byId("largest-place").title = maximum ? eventName(maximum) : "";
  setText("strong-count", count.format(strong));
  setText("median", median === null ? "—" : median.toFixed(1) + " km");
}

function bar(size) {
  const node = element("span", undefined, "bar");
  node.style.setProperty("--size", size + "%");
  node.setAttribute("aria-hidden", "true");
  return node;
}

function renderTimeline(from, to) {
  const timeline = byId("timeline");
  const dayCounts = new Map();
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY) {
    dayCounts.set(dateKey(time), 0);
  }
  for (const event of filtered) dayCounts.set(event.day, dayCounts.get(event.day) + 1);
  const peak = Math.max(1, ...dayCounts.values());
  const partial = utcPartialDays(snapshot.coverage_start, snapshot.coverage_end, from, to);
  setMessage("monitor-partial", partialDayNote(partial));
  timeline.replaceChildren(...Array.from(dayCounts, ([day, total]) => {
    const button = element("button");
    button.type = "button";
    button.title = day + " UTC · " + count.format(total) + " earthquakes";
    if (partial.includes(day)) {
      button.dataset.partial = "true";
      button.title += " · Partial UTC day";
    }
    button.setAttribute("aria-label", button.title);
    button.append(bar(total ? Math.max(2, 100 * total / peak) : 0));
    button.addEventListener("click", () => {
      setDates(day, day);
      render();
      timeline.querySelector("button").focus({preventScroll: true});
    });
    return button;
  }));
  const labels = [element("span", from)];
  if (from !== to) labels.push(element("span", to));
  byId("timeline-labels").replaceChildren(...labels);
}

function renderDistribution(events) {
  const counts = new Map(bands.map(({id}) => [id, 0]));
  for (const event of events) {
    const {id} = bandFor(event);
    counts.set(id, counts.get(id) + 1);
  }
  const peak = Math.max(1, ...counts.values());
  byId("distribution").replaceChildren(...bands.map(({id, label}) => {
    const button = element("button", undefined, id);
    button.type = "button";
    button.setAttribute("aria-pressed", String(activeBand === id));
    button.append(element("span", label), bar(100 * counts.get(id) / peak),
      element("b", count.format(counts.get(id))));
    button.addEventListener("click", () => {
      activeBand = activeBand === id ? "" : id;
      render();
      byId("distribution").querySelector("." + id).focus();
    });
    return button;
  }));
}

function renderTable() {
  const query = byId("search").value.trim().toLowerCase();
  const results = query ? filtered.filter(event =>
    eventName(event).toLowerCase().includes(query) || event.id.toLowerCase().includes(query)) : filtered;
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  page = Math.min(page, pages - 1);
  const rows = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(event => {
    const row = element("tr");
    const cell = element("td");
    const button = element("button", eventName(event));
    button.type = "button";
    button.addEventListener("click", () => selectEvent(event.id, true));
    cell.append(button);
    row.append(cell, element("td", "M" + magnitude(event.magnitude)),
      element("td", event.depth_km.toFixed(1) + " km"), element("td", utc.format(event.time)));
    return row;
  });
  if (!rows.length) {
    const row = element("tr");
    const cell = element("td", "No matching earthquake records.");
    cell.colSpan = 4;
    row.append(cell);
    rows.push(row);
  }
  byId("rows").replaceChildren(...rows);
  setText("search-count", count.format(results.length) + " matching records · newest first");
  byId("previous").disabled = page === 0;
  byId("next").disabled = page + 1 >= pages;
  setText("page-number", (page + 1) + " / " + pages);
}

function render() {
  if (!snapshot) return;
  const {from, to} = dates();
  if (!from || !to || from > to || from < defaults.earliest || to > defaults.to) {
    setMessage("filter-error", "Choose a start and end date in order within the catalog coverage. The previous results are still displayed.");
    return;
  }
  setMessage("filter-error", "");
  const scope = filterEvents(snapshot.events, {from, to, minimum: Number(byId("magnitude").value),
    depth: byId("depth").value, region: byId("region").value});
  filtered = activeBand ? scope.filter(event => bandFor(event).id === activeBand) : scope;
  byEventId = new Map(filtered.map(event => [event.id, event]));
  page = 0;
  renderMetrics();
  map.render(filtered);
  selectEvent(selected?.id, false);
  setMessage("map-note", filtered.length ? "" : "No earthquakes match the selected filters.");
  renderTimeline(from, to);
  renderDistribution(scope);
  renderTable();
}

async function readJson(url) {
  const response = await fetch(url, {cache: "no-cache", signal: AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error(url + " returned " + response.status);
  return response.json();
}

function freshness() {
  showFreshness(byId("freshness"), snapshot.coverage_end);
}

async function refresh() {
  try {
    const data = await readJson(new URL("./earthquakes.json", import.meta.url));
    if (data.schema_version !== 1 || data.source !== "USGS Earthquake Catalog" || !Array.isArray(data.events)
      || !Number.isFinite(Date.parse(data.coverage_end)) || !Number.isFinite(Date.parse(data.coverage_start))) {
      throw new Error("Unexpected catalog format");
    }
    if (!snapshot || Date.parse(data.coverage_end) > Date.parse(snapshot.coverage_end)) {
      const old = dates();
      const useDefaults = !defaults || (old.from === defaults.from && old.to === defaults.to);
      const end = Date.parse(data.coverage_end);
      data.events = data.events.map(event => ({...event, time: Date.parse(event.timestamp),
        day: event.timestamp.slice(0, 10)}));
      snapshot = data;
      defaults = {earliest: dateKey(data.coverage_start), from: dateKey(end - 6 * DAY), to: dateKey(end)};
      for (const id of ["from", "to"]) {
        byId(id).min = defaults.earliest;
        byId(id).max = defaults.to;
      }
      if (useDefaults) setDates(defaults.from, defaults.to);
      else setDates(old.from < defaults.earliest ? defaults.earliest : old.from,
        old.to < defaults.earliest ? defaults.earliest : old.to);
      setText("coverage", "USGS EARTHQUAKE CATALOG · M2.5+ · " + defaults.earliest + " to " + defaults.to + " UTC");
      render();
    }
    setMessage("load-error", "");
    freshness();
  } catch (error) {
    console.error(error);
    if (snapshot) freshness();
    else {
      byId("freshness").dataset.state = "error";
      setText("freshness", "Snapshot unavailable");
    }
    setMessage("load-error", snapshot ? "Refresh failed. Displaying the last loaded USGS snapshot."
      : "USGS snapshot unavailable. Reload to try again. For a local preview, run the Python pipeline first.");
  }
}

const form = byId("filters");
form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("change", event => {
  if (event.target.id === "magnitude") activeBand = "";
  render();
});
form.addEventListener("reset", event => {
  event.preventDefault();
  if (!defaults) return;
  for (const id of ["magnitude", "depth", "region"]) byId(id).selectedIndex = 0;
  byId("search").value = "";
  activeBand = "";
  setDates(defaults.from, defaults.to);
  byId("zoom-reset").click();
  selectEvent(undefined, false);
  render();
});
byId("search").addEventListener("input", () => { page = 0; renderTable(); });
byId("previous").addEventListener("click", () => { page--; renderTable(); });
byId("next").addEventListener("click", () => { page++; renderTable(); });
readJson(new URL("./land.json", import.meta.url)).then(path => byId("land").setAttribute("d", path)).catch(error => {
  console.error(error);
  const area = document.querySelector(".map-footer");
  area.append(element("span", "Basemap unavailable. Epicenters are shown on the coordinate grid."));
});
refresh();
setInterval(refresh, 10 * 60 * 1000);
