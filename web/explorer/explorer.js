import {partialDayNote, utcPartialDays} from "../observation-window.js";
import {showFreshness} from "../freshness.js";
import {createFlat} from "./flat-view.js";
import {createGlobe} from "./globe-view.js";
import {createPanels} from "./panels.js";
import {renderInsights} from "./insights.js";
import {investigationUrl} from "../event-link.js";
import {DAY, boundaryBands, dateKey, densityBoundaryBands, densityDisplay, densityGradient, densityPoints, eventName, layers, magnitudeLabel, number,
  prepareBoundaries, utc} from "./layers.js";

const byId = id => document.getElementById(id);
const panels = createPanels();
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const flat = createFlat(byId("flat"), event => showEvent(event));
let globe;
let loadingGlobe;
let mode = "flat";
let layer = "density";
let boundaries = [];
const noBoundaries = [];
const plateInput = byId("boundaries");
let snapshot;
let range = [];
let visible = [];
let days = [];
let activeDay = "";
let selected;
let playing;
let datePreset;
let activeView = flat;

function node(tag, label, className) {
  const element = document.createElement(tag);
  if (label !== undefined) element.textContent = label;
  if (className) element.className = className;
  return element;
}

function setMessage(id, content) {
  byId(id).textContent = content;
  byId(id).hidden = !content;
}

function pressed(id, state) {
  byId(id).setAttribute("aria-pressed", String(state));
}

function legendItems(container, bands, isLine = false) {
  container.replaceChildren(...bands.map((band, index) => {
    const entry = node("span");
    const swatch = node("i", undefined, isLine ? "key line" : "key");
    swatch.style.setProperty("--color", band.color);
    if (isLine && index) swatch.style.borderTopStyle = "dashed";
    if (!isLine) swatch.style.width = swatch.style.height = (band.size * 2) + "px";
    entry.append(swatch, band.label);
    return entry;
  }));
}

function refreshLegend() {
  const config = layers[layer];
  byId("active-layer").textContent = config.short;
  byId("legend-title").textContent = config.title;
  byId("legend-note").textContent = config.note;
  byId("boundary-legend").hidden = !plateInput.checked;
  legendItems(byId("boundary-legend"), layer === "density" ? densityBoundaryBands : boundaryBands, true);
  const scale = byId("legend-scale");
  if (layer === "density") {
    const gradient = node("div", undefined, "ramp");
    gradient.style.backgroundImage = densityGradient();
    const labels = node("div", undefined, "ramp-ends");
    for (const fraction of [.01, .10, 1]) {
      const label = node("span", fraction * 100 + "%");
      label.style.left = densityDisplay(fraction) * 100 + "%";
      labels.append(label);
    }
    scale.replaceChildren(gradient, labels);
    return;
  }
  const items = node("div", undefined, "legend-items");
  legendItems(items, config.bands);
  scale.replaceChildren(items);
}

function showEvent(event, move = false) {
  selected = event;
  byId("event").hidden = !event;
  byId("insights").hidden = Boolean(event);
  byId("insights-title").textContent = event ? "Event details" : "Selection summary";
  if (event) {
    panels.open("insights");
    stopRotation();
  }
  activeView.focus(event, move);
  if (!event) return;
  byId("event-mag").textContent = magnitudeLabel(event);
  byId("event-title").textContent = eventName(event);
  byId("event-time").textContent = utc.format(event.time);
  byId("event-depth").textContent = event.depth_km.toFixed(1) + " km";
  byId("event-coordinates").textContent = event.latitude.toFixed(2) + "°, " + event.longitude.toFixed(2) + "°";
  byId("event-source").href = "https://earthquake.usgs.gov/earthquakes/eventpage/" + encodeURIComponent(event.id);
  byId("event-investigation").href = investigationUrl(event.id);
  if (move) byId("event-title").focus({preventScroll: true});
}

function closeEvent() {
  const shouldRestoreFocus = byId("event").contains(document.activeElement);
  showEvent(null);
  if (shouldRestoreFocus) {
    const restore = byId("strongest").hidden ? byId("close-insights") : byId("strongest");
    restore.focus({preventScroll: true});
  }
}

function stopRotation() {
  pressed("spin", false);
  activeView.rotate(false);
}

function showMode(target, reason = "") {
  if (mode === "globe" && target === "flat") stopRotation();
  mode = target;
  document.querySelector(".observation").dataset.mode = mode;
  activeView = mode === "globe" ? globe : flat;
  if (globe) globe.show(mode === "globe");
  else byId("globe").hidden = true;
  flat.show(mode === "flat");
  pressed("use-globe", mode === "globe");
  pressed("use-flat", mode === "flat");
  byId("spin").disabled = mode === "flat" || motion.matches;
  setMessage("view-message", reason);
  refreshLegend();
  renderMap();
}

async function startGlobe() {
  if (loadingGlobe) return;
  if (globe) { showMode("globe"); return; }
  loadingGlobe = true;
  byId("use-globe").disabled = true;
  byId("globe").hidden = false;
  flat.show(false);
  setMessage("view-message", "Loading 3D globe…");
  try {
    globe = await createGlobe(byId("globe"), {
      select: showEvent,
      onRotateEnd: stopRotation,
      onLost() {
        showMode("flat", "The 3D graphics context was lost. Reload to retry the globe.");
        byId("use-globe").disabled = true;
      },
    });
    showMode("globe");
    byId("use-globe").disabled = false;
  } catch (error) {
    console.warn(error);
    showMode("flat", "3D graphics are unavailable. Showing the 2D map.");
  } finally {
    loadingGlobe = false;
  }
}

function renderMap() {
  activeView.render({events: visible, cells: layer === "density" ? densityPoints(visible) : [],
    boundaries: plateInput.checked ? boundaries : noBoundaries, layer});
  activeView.focus(selected);
}

function renderResults() {
  const query = byId("search").value.trim().toLowerCase();
  const matches = query ? visible.filter(event => eventName(event).toLowerCase().includes(query)
    || event.id.toLowerCase().includes(query)) : visible;
  const list = matches.slice(0, 12).map(event => {
    const item = node("li");
    const button = node("button", magnitudeLabel(event) + " · " + eventName(event));
    button.type = "button";
    button.addEventListener("click", () => showEvent(event, true));
    item.append(button);
    return item;
  });
  byId("results").replaceChildren(...list);
  byId("result-summary").textContent = matches.length ? "Showing " + list.length + " of "
    + number.format(matches.length) + " matching events, newest first." : "No matching earthquakes.";
}

function setDay(day) {
  activeDay = day;
  visible = activeDay ? range.filter(event => event.day === activeDay) : range;
  if (selected && !visible.includes(selected)) showEvent(null);
  renderInsights(visible, {from: days[0], to: days.at(-1), day}, showEvent);
  byId("timeline-status").textContent = (day || "Selected range") + " · UTC";
  const partial = utcPartialDays(snapshot.startTime, snapshot.endTime, day || days[0], day || days.at(-1));
  setMessage("explorer-partial", partialDayNote(partial));
  pressed("all-days", !day);
  byId("day-bars").querySelectorAll("button").forEach((button,index) => {
    button.setAttribute("aria-pressed", String(button.dataset.day === day));
    button.tabIndex = (day ? button.dataset.day === day : index === 0) ? 0 : -1;
  });
  renderMap();
  renderResults();
}

function stopPlayback() {
  clearInterval(playing);
  playing = undefined;
  pressed("play", false);
  byId("play").textContent = "▶";
  byId("play").setAttribute("aria-label", "Play timeline");
  byId("play").title = "Play timeline";
}

function togglePlayback() {
  if (playing) { stopPlayback(); return; }
  let index = activeDay ? days.indexOf(activeDay) : -1;
  if (index >= days.length - 1) index = -1;
  const advance = () => {
    index++;
    if (index >= days.length) { stopPlayback(); return; }
    setDay(days[index]);
    byId("day-bars").querySelector('[aria-pressed="true"]')?.scrollIntoView({block: "nearest", inline: "nearest"});
  };
  pressed("play", true);
  byId("play").textContent = "Ⅱ";
  byId("play").setAttribute("aria-label", "Pause timeline");
  byId("play").title = "Pause timeline";
  advance();
  playing = setInterval(advance, 950);
}

function renderRange() {
  if (!snapshot) return;
  const from = byId("from").value;
  const to = byId("to").value;
  const valid = from >= snapshot.first && to <= snapshot.last && to >= from;
  byId("date-error").hidden = valid;
  if (!valid) return;
  stopPlayback();
  days = [];
  const daily = new Map();
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY) {
    const day = dateKey(time);
    days.push(day);
    daily.set(day, 0);
  }
  range = snapshot.events.filter(event => daily.has(event.day));
  for (const event of range) daily.set(event.day, daily.get(event.day) + 1);
  const peak = Math.max(1, ...daily.values());
  const partial = utcPartialDays(snapshot.startTime, snapshot.endTime, from, to);
  const bars=byId("day-bars");
  bars.onkeydown=event=>{
    const buttons=Array.from(bars.querySelectorAll("button"));
    const index=buttons.indexOf(event.target);
    const move={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:buttons.length-1};
    if(index<0||!(event.key in move))return;
    event.preventDefault();
    const target=buttons[Math.max(0,Math.min(buttons.length-1,move[event.key]))];
    for(const button of buttons)button.tabIndex=button===target?0:-1;
    target.focus();
  };
  bars.replaceChildren(...days.map(day => {
    const total = daily.get(day);
    const button = node("button");
    button.type = "button";
    button.dataset.day = day;
    button.title = day + " · " + number.format(total) + " earthquakes (UTC)";
    if (partial.includes(day)) {
      button.dataset.partial = "true";
      button.title += " · Partial UTC day";
    }
    button.setAttribute("aria-label", button.title);
    const bar = node("i");
    bar.setAttribute("aria-hidden", "true");
    bar.style.setProperty("--size", Math.max(3, total / peak * 100) + "%");
    button.append(bar);
    button.addEventListener("click", () => { stopPlayback(); setDay(day); });
    return button;
  }));
  byId("first-day").textContent = from;
  byId("last-day").textContent = to;
  byId("play").disabled = days.length < 2;
  byId("all-days").disabled = false;
  document.querySelectorAll("[data-days]").forEach(button =>
    button.setAttribute("aria-pressed", String(Number(button.dataset.days) === datePreset)));
  setDay("");
}

function setPreset(length) {
  if (!snapshot) return;
  datePreset = length;
  byId("to").value = snapshot.last;
  const start = dateKey(Date.parse(snapshot.last) - (length - 1) * DAY);
  byId("from").value = length === 90 || start < snapshot.first ? snapshot.first : start;
  renderRange();
}

async function readJson(url) {
  const response = await fetch(url, {cache: "no-cache", signal: AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error("Could not load " + url);
  return response.json();
}

async function loadCatalog() {
  try {
    const data = await readJson("../earthquakes.json");
    if (data.schema_version !== 1 || data.source !== "USGS Earthquake Catalog" || !Array.isArray(data.events)
      || !Number.isFinite(Date.parse(data.coverage_start)) || !Number.isFinite(Date.parse(data.coverage_end))) {
      throw new Error("Unrecognized USGS snapshot");
    }
    snapshot = {
      startTime: Date.parse(data.coverage_start),
      endTime: Date.parse(data.coverage_end),
      first: dateKey(data.coverage_start),
      last: dateKey(data.coverage_end),
      events: data.events.map(event => ({...event, time: Date.parse(event.timestamp), day: event.timestamp.slice(0, 10)})),
    };
    showFreshness(byId("freshness"), data.coverage_end);
    for (const id of ["from", "to"]) {
      byId(id).min = snapshot.first;
      byId(id).max = snapshot.last;
    }
    setPreset(30);
  } catch (error) {
    console.warn(error);
    showFreshness(byId("freshness"), null);
    setMessage("catalog-error", "The USGS snapshot could not be loaded. Run python pipeline.py from the repository to build it, then reload.");
  }
}

byId("layers").addEventListener("change", event => {
  layer = event.target.value;
  refreshLegend();
  renderMap();
});
plateInput.addEventListener("change", () => { refreshLegend(); renderMap(); });
byId("date-filters").addEventListener("change", () => { datePreset = undefined; renderRange(); });
for (const button of document.querySelectorAll("[data-days]")) {
  button.addEventListener("click", () => {
    setPreset(Number(button.dataset.days));
  });
}
byId("use-flat").addEventListener("click", () => {
  if (!loadingGlobe) showMode("flat");
});
byId("use-globe").addEventListener("click", startGlobe);
byId("zoom-in").addEventListener("click", () => activeView.zoom(.72));
byId("zoom-out").addEventListener("click", () => activeView.zoom(1 / .72));
byId("reset-view").addEventListener("click", () => { stopRotation(); activeView.reset(); });
byId("spin").addEventListener("click", () => {
  const enable = byId("spin").getAttribute("aria-pressed") !== "true";
  pressed("spin", enable);
  activeView.rotate(enable);
});
byId("close-event").addEventListener("click", closeEvent);
byId("search").addEventListener("input", renderResults);
byId("play").addEventListener("click", togglePlayback);
byId("all-days").addEventListener("click", () => { stopPlayback(); setDay(""); });
byId("play").disabled = true;
byId("all-days").disabled = true;
motion.addEventListener("change", () => {
  if (motion.matches) stopRotation();
  byId("spin").disabled = mode === "flat" || motion.matches;
});
document.addEventListener("visibilitychange", () => { if (document.hidden) stopPlayback(); });
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !panels.dismissDrawer() && !byId("event").hidden) closeEvent();
});

refreshLegend();
readJson("./assets/plate-boundaries.json").then(data => {
  boundaries = prepareBoundaries(data);
  plateInput.disabled = false;
}).catch(error => {
  console.warn(error);
  plateInput.closest("label").lastElementChild.textContent = "Plate boundaries unavailable";
});
loadCatalog();
if (new URLSearchParams(location.search).get("view") === "2d") showMode("flat");
else startGlobe();
