import {loadCoverage, eventDataFilename} from "../event-link.js";

const byId = id => document.getElementById(id);
const set = (id, text) => { byId(id).textContent = text; };
const missing = "Not reported";
const utc = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  second: "2-digit", fractionalSecondDigits: 3, timeZone: "UTC",
});
const count = new Intl.NumberFormat("en");
const decimal = new Intl.NumberFormat("en", {maximumFractionDigits: 4});
const mag = new Intl.NumberFormat("en", {minimumFractionDigits: 1, maximumFractionDigits: 4});
const timeText = value => value == null ? missing : utc.format(new Date(value));
const numeric = (value, suffix = "") => value == null ? missing : decimal.format(value) + suffix;
const magnitude = value => value == null ? missing : "M" + mag.format(value);
const pick = value => value ?? missing;
const coords = event => numeric(event.latitude, "°") + ", " + numeric(event.longitude, "°");
const eventPage = id => "https://earthquake.usgs.gov/earthquakes/eventpage/" + encodeURIComponent(id);
const tabButtons = [...document.querySelectorAll('[role="tab"]')];

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function readout(id, rows) {
  byId(id).replaceChildren(...rows.map(([label, value]) => {
    const row = element("div");
    row.append(element("dt", label), element("dd", value, value === missing ? "missing" : ""));
    return row;
  }));
}

function tokens(id, items) {
  byId(id).replaceChildren(...(items.length ? items : [missing]).map(value => element("li", value)));
}

function link(label, url) {
  const anchor = element("a", label + " ↗");
  anchor.href = url;
  return anchor;
}

function usgsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "earthquake.usgs.gov" ? url.href : null;
  } catch {
    return null;
  }
}

function svg(tag, attributes, content) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (content !== undefined) node.textContent = content;
  return node;
}

function drawRegionalMap(event) {
  const map = byId("regional-map");
  const width = 640, height = 400;
  const span = 32;
  const pixels = width / span;
  const west = event.longitude - span / 2;
  const north = Math.max(-70, Math.min(90, event.latitude + 10));
  const x = longitude => (longitude - west) * pixels;
  const y = latitude => (north - latitude) * pixels;
  map.setAttribute("viewBox", "0 0 " + width + " " + height);
  set("map-title", "Regional equirectangular map. Epicenter at " + coords(event));
  for (const shift of [-360, 0, 360]) {
    map.append(svg("image", {
      x: x(-180 + shift), y: y(90), width: 360 * pixels, height: 180 * pixels,
      href: "../explorer/assets/blue-marble.jpg", opacity: ".8",
    }));
  }
  const grid = svg("g", {stroke: "#c9eaf8", opacity: ".33", "stroke-width": 1});
  for (let longitude = Math.ceil(west / 5) * 5; longitude < west + span; longitude += 5) {
    grid.append(svg("path", {d: "M" + x(longitude) + " 0V" + height}));
  }
  for (let latitude = Math.floor(north / 5) * 5; latitude > north - 20; latitude -= 5) {
    grid.append(svg("path", {d: "M0 " + y(latitude) + "H" + width}));
  }
  map.append(grid);
  const pin = {cx: x(event.longitude), cy: y(event.latitude)};
  map.append(svg("circle", {...pin, r: 12, fill: "#0a111c", "fill-opacity": ".75", stroke: "#F0E7CE", "stroke-width": 2}),
             svg("circle", {...pin, r: 4, fill: "#F0E7CE"}));
}

const methods = {
  ml: "Local magnitude (ML) · measured from nearby seismic waves.",
  mb: "Body-wave magnitude (mb) · measured using waves that travel through Earth.",
  ms: "Surface-wave magnitude (Ms) · measured using waves that travel along Earth's surface.",
  md: "Duration magnitude (Md) · estimated from how long recorded vibrations last.",
  mblg: "Regional body-wave magnitude (mbLg) · uses the amplitude of regional Lg waves.",
};

function methodDescription(value) {
  if (value == null) return missing;
  const type = value.toLowerCase().replaceAll("_", "");
  if (type.startsWith("mw")) return "Moment magnitude (" + value + ") · derived from seismic moment, a measure of rupture size.";
  return methods[type] ?? "USGS magnitude type: " + value + ".";
}

function drawMeasureChart(id, records, maximum) {
  const rows = records.map(([label, value, style]) => {
    const row = element("div");
    const title = element("div", undefined, "measure-label");
    title.append(element("span", label), element("strong", value == null ? missing : count.format(value)));
    const track = element("div", undefined, ["measure-track", style, value == null ? "empty" : ""].filter(Boolean).join(" "));
    track.setAttribute("aria-hidden", "true");
    if (value != null) {
      const bar = element("i");
      bar.style.setProperty("--share", 100 * Math.max(0, Math.min(value, maximum)) / maximum + "%");
      track.append(bar);
    }
    row.append(title, track);
    return row;
  });
  byId(id).replaceChildren(...rows);
}

function drawGap(value) {
  set("gap-value", numeric(value, "°"));
  if (value == null) {
    byId("gap-figure").hidden = true;
    return;
  }
  set("gap-title", "Azimuthal gap of " + numeric(value, " degrees") + ". Orientation is illustrative.");
  const shape = byId("gap-figure");
  const cx = 60, cy = 60, r = 44;
  shape.append(svg("circle", {cx, cy, r, fill: "none", stroke: "#3c5269", "stroke-width": 5}),
    svg("path", {d: "M60 16V104M16 60H104", stroke: "#273c51"}));
  if (value === 360) {
    shape.append(svg("circle", {cx, cy, r, fill: "none", stroke: "#91e1dc", "stroke-width": 5}));
  } else if (value > 0) {
    const theta = value * Math.PI / 180;
    const x = cx + r * Math.sin(theta), y = cy - r * Math.cos(theta);
    shape.append(svg("path", {d: "M60 16 A44 44 0 " + (value > 180 ? 1 : 0) + " 1 " + x + " " + y,
      fill: "none", stroke: "#91e1dc", "stroke-width": 5}));
  }
}

const csvLabels = {
  matched: "Matched to preferred revision",
  missing: "CSV row absent",
  unverified: "Update time unavailable",
  different_revision: "CSV solution differs",
};

function renderSources(event, documentData) {
  readout("source-values", [
    ["Preferred ID", event.event_id], ["Preferred network", pick(event.preferred_network)],
    ["Network code", pick(event.network_code)], ["Review status", pick(event.review_status)],
    ["USGS updated (UTC)", timeText(event.source_updated_at)], ["GeoJSON retrieved (UTC)", timeText(event.observed_at)],
    ["CSV retrieved (UTC)", timeText(event.csv_retrieved_at)], ["CSV reconciliation", pick(csvLabels[event.csv_match_state])],
    ["Rolling catalog", event.in_rolling_catalog ? "In current snapshot" : "Archived event"],
  ]);
  tokens("aliases", documentData.aliases.filter(alias => alias !== event.event_id));
  tokens("contributors", documentData.contributors);
  const references = [
    ["Official event record", usgsUrl(event.event_url) ?? eventPage(event.event_id)],
    ["USGS event detail GeoJSON", usgsUrl(event.detail_url)],
    ["Bulk GeoJSON request", usgsUrl(event.geojson_url)],
    ["Bulk CSV request", usgsUrl(event.csv_url)],
  ];
  byId("source-links").replaceChildren(...references.filter(([, url]) => url).map(([label, url]) => {
    const item = element("li");
    item.append(link(label, url));
    return item;
  }));
  readout("checksums", [["GeoJSON SHA-256", pick(event.geojson_sha256)], ["CSV SHA-256", pick(event.csv_sha256)]]);
  byId("revisions").replaceChildren(...documentData.revisions.map(revision => {
    const row = element("tr");
    row.append(...[
      timeText(revision.source_updated_at), timeText(revision.observed_at), magnitude(revision.magnitude),
      numeric(revision.depth_km, " km"), pick(revision.review_status), pick(csvLabels[revision.csv_match_state]),
    ].map(value => element("td", value)));
    return row;
  }));
}

function render(documentData) {
  const event = documentData.event;
  const location = event.place ?? "Location not reported";
  document.title = magnitude(event.magnitude) + " · " + location + " | Global Seismic Observatory";
  set("event-title", location);
  set("header-id", event.event_id);
  set("header-mag", magnitude(event.magnitude));
  set("header-time", timeText(event.origin_time) + " UTC");
  set("header-review", event.in_rolling_catalog ? (event.review_status ?? "") : "Archived event");
  set("map-coordinates", coords(event));
  drawRegionalMap(event);
  readout("overview-values", [
    ["Location", location], ["Latitude", numeric(event.latitude, "°")], ["Longitude", numeric(event.longitude, "°")],
    ["Magnitude", magnitude(event.magnitude)], ["Hypocentral depth", numeric(event.depth_km, " km")],
    ["Origin (UTC)", timeText(event.origin_time)],
  ]);
  byId("overview-usgs").href = usgsUrl(event.event_url) ?? eventPage(event.event_id);
  readout("seismic-values", [
    ["Classification", pick(event.event_type)], ["Preferred magnitude", magnitude(event.magnitude)],
    ["Magnitude type", pick(event.magnitude_type)], ["Magnitude uncertainty", numeric(event.magnitude_error)],
    ["Magnitude author", pick(event.magnitude_source)], ["Origin author", pick(event.location_source)],
    ["Hypocentral depth", numeric(event.depth_km, " km")],
    ["P/S phases used", numeric(event.phase_count)],
  ]);
  set("magnitude-method", methodDescription(event.magnitude_type));
  tokens("seismic-products", documentData.product_types);
  drawMeasureChart("station-chart", [
    ["Stations used for location", event.location_station_count], ["Stations used for magnitude", event.magnitude_station_count],
  ], Math.max(1, event.location_station_count ?? 0, event.magnitude_station_count ?? 0));
  drawGap(event.azimuthal_gap_deg);
  readout("quality-values", [
    ["Horizontal uncertainty", numeric(event.horizontal_error_km, " km")],
    ["Depth uncertainty", numeric(event.depth_error_km, " km")],
    ["Nearest station", numeric(event.nearest_station_deg, "°")],
    ["Travel-time RMS residual", numeric(event.travel_time_rms_sec, " s")],
  ]);
  drawMeasureChart("intensity-chart", [
    ["DYFI maximum · community-derived", event.dyfi_max_cdi],
    ["ShakeMap maximum · modeled estimate", event.shakemap_max_mmi, "modeled"],
  ], 12);
  readout("impact-values", [
    ["Felt reports · submissions", event.felt_reports == null ? missing : count.format(event.felt_reports)],
    ["PAGER · modeled alert", pick(event.pager_alert)],
    ["ComCat tsunami flag", event.tsunami_flag == null ? missing : event.tsunami_flag === 1 ? "1 · set" : "0 · unset"],
  ]);
  const hazards = new URL("../hazards/", import.meta.url);
  hazards.searchParams.set("id", event.event_id);
  const impactLink = byId("hazards-link");
  loadCoverage().then(index => {
    const hasPackage = index?.hazards?.includes(event.event_id);
    impactLink.href = hasPackage ? hazards.href : eventPage(event.event_id) + "/impact";
    impactLink.textContent = hasPackage ? "Explore local event products ↗" : "Official USGS impact record ↗";
    byId("hazards-coverage").textContent = hasPackage ? "" : index
      ? "No Observatory hazard package is available for this event."
      : "Observatory hazard coverage is unavailable.";
  });
  renderSources(event, documentData);
}

function showTab(name, updateUrl = false) {
  const selected = tabButtons.find(tab => tab.getAttribute("aria-controls") === name) ?? tabButtons[0];
  for (const tab of tabButtons) {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    byId(tab.getAttribute("aria-controls")).hidden = !active;
  }
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set("tab", selected.getAttribute("aria-controls"));
    if (url.href !== location.href) history.pushState(null, "", url);
  }
  revealTab(selected);
}

function revealTab(tab) {
  const scroller = tab.closest(".tab-scroll");
  const bounds = scroller.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  if (target.right > bounds.right) scroller.scrollLeft += target.right - bounds.right;
  else if (target.left < bounds.left) scroller.scrollLeft -= bounds.left - target.left;
}

const locationTab = () => new URLSearchParams(location.search).get("tab");
for (const tab of tabButtons) {
  tab.addEventListener("click", () => showTab(tab.getAttribute("aria-controls"), true));
  tab.addEventListener("keydown", event => {
    const current = tabButtons.indexOf(tab);
    const offsets = {ArrowLeft: -1, ArrowRight: 1, Home: -current, End: tabButtons.length - 1 - current};
    if (!(event.key in offsets)) return;
    event.preventDefault();
    const next = tabButtons[(current + offsets[event.key] + tabButtons.length) % tabButtons.length];
    next.focus({preventScroll: true});
    revealTab(next);
  });
}
window.addEventListener("popstate", () => showTab(locationTab()));

async function loadEvent() {
  const id = new URLSearchParams(location.search).get("id") ?? "";
  const filename = eventDataFilename(id);
  if (!filename) {
    set("state-message", id ? "The event ID is invalid." : "Select an earthquake from the dashboard or Earth Explorer to begin.");
    return;
  }
  byId("state-usgs").href = eventPage(id);
  try {
    const url = new URL("./data/" + filename, import.meta.url);
    const response = await fetch(url, {signal: AbortSignal.timeout(10000)});
    if (response.status === 404) {
      set("state-message", "This event is unavailable in the local scientific archive. The USGS record may still be available.");
      byId("state-usgs").hidden = false;
      return;
    }
    if (!response.ok) throw new Error("Event response " + response.status);
    const data = await response.json();
    if (data.schema_version !== 1 || data.event?.event_id !== id) throw new Error("Unexpected event detail data");
    render(data);
    byId("state").hidden = true;
    byId("investigation").hidden = false;
    showTab(locationTab());
  } catch (error) {
    console.warn(error);
    set("state-message", "The scientific record could not be loaded. Reload to try again.");
    byId("state-usgs").hidden = false;
  }
}
loadEvent();
