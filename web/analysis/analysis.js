import {showFreshness} from "../freshness.js";
import {DAY, dateKey} from "../analytics.js";
import {investigationUrl} from "../event-link.js";
import {chartColor, prepareChart} from "./chart.js";
import {available, axisLabel, computeChart, dimensions, filteredCsv, guided, label, number, partialDays,
  prepareCatalog, regions, selectEvents, variables} from "./model.js";

const byId = id => document.getElementById(id);
const host = byId("chart-host");
const tooltip = byId("tooltip");
const pageSize = 12;
let mode = "guided";
let catalog;
let state;
let inspected;
let recordPage = 0;
let previousWidth;
let guidedGroup = "";
let custom = {chart: "scatter", x: "depth_km", y: "magnitude", aggregate: "", group: ""};

function optionPairs(select, pairs, preferred) {
  select.replaceChildren(...pairs.map(([key, name]) => new Option(name, key)));
  if (pairs.some(([key]) => key === preferred)) select.value = preferred;
  return select.value;
}

const variableOptions = Object.keys(variables).map(key => [key, axisLabel(key)]);
const categoryOptions = Object.entries(dimensions);

function setupOptions() {
  const config = guided[byId("investigation").value];
  let x = config.x;
  if (mode === "custom") {
    const chart = custom.chart;
    const scatter = chart === "scatter";
    const xOptions = chart === "line" ? [["day", "Origin date (UTC)"]]
      : chart === "bar" ? categoryOptions : variableOptions;
    x = optionPairs(byId("x"), xOptions, custom.x);
    const yOptions = scatter ? variableOptions.filter(([key]) => key !== x)
      : [["count", "Earthquakes (count)"], ...(["line", "bar"].includes(chart)
        ? variableOptions.filter(([key]) => variables[key][3]) : [])];
    const y = optionPairs(byId("y"), yOptions, custom.y);
    const aggregation = scatter ? [["", "One point per earthquake"]]
      : y === "count" ? [["count", "Count"]] : [["median", "Median"], ["min", "Minimum"], ["max", "Maximum"]];
    const aggregate = optionPairs(byId("aggregation"), aggregation, custom.aggregate);
    byId("aggregation").disabled = aggregation.length === 1;
    byId("y").disabled = yOptions.length === 1;
    byId("x").disabled = xOptions.length === 1;
    custom = {...custom, x, y, aggregate};
  }
  const group = optionPairs(byId("group"), [["", "No grouping"], ...categoryOptions.filter(([key]) => key !== x)],
    mode === "guided" ? guidedGroup : custom.group);
  if (mode === "guided") guidedGroup = group;
  else custom.group = group;
  byId("config-note").textContent = mode === "guided"
    ? "Filters and grouping apply to the selected investigation."
    : "Histograms count events. Time and category summaries offer median, minimum, or maximum for eligible measurements.";
}

function activeSpec() {
  if (mode === "custom") return custom;
  const guide = guided[byId("investigation").value];
  return {...guide, group: guidedGroup, aggregate: guide.chart === "scatter" ? "" : "count"};
}

function setMode(next) {
  if (!catalog) return;
  mode = next;
  byId("guided").setAttribute("aria-pressed", String(mode === "guided"));
  byId("custom").setAttribute("aria-pressed", String(mode === "custom"));
  byId("guided-controls").hidden = mode !== "guided";
  byId("custom-controls").hidden = mode !== "custom";
  byId("config-title").textContent = mode === "guided" ? "Investigation" : "Chart configuration";
  setupOptions();
  render();
}

function numericInput(id, fallback) {
  return byId(id).value ? byId(id).valueAsNumber : fallback;
}

function readFilters() {
  const from = byId("from").value, to = byId("to").value;
  const minMag = numericInput("min-mag", -Infinity), maxMag = numericInput("max-mag", Infinity);
  const minDepth = numericInput("min-depth", -Infinity), maxDepth = numericInput("max-depth", Infinity);
  if (!byId("filters").checkValidity() || !from || !to || from > to || from < catalog.start || to > catalog.end
    || !(minMag <= maxMag) || !(minDepth <= maxDepth)) return null;
  return {from, to, minMag, maxMag, minDepth, maxDepth, region: byId("region").value};
}

function resetFilters() {
  byId("from").value = dateKey(Math.max(catalog.startTime, Date.parse(catalog.end) - 29 * DAY));
  byId("to").value = catalog.end;
  for (const id of ["min-mag", "max-mag", "min-depth", "max-depth", "region"]) byId(id).value = "";
  render();
}

function displayLegend(model, spec) {
  const entries = spec.group ? model.groups.map(group => [group, chartColor({group}, model, spec)])
    : spec.chart === "histogram" && spec.x === "depth_km" ? [
      ["Shallow (<70 km)", "#F0E7CE"], ["Intermediate (70–<300 km)", "#B3C96B"], ["Deep (≥300 km)", "#B7794B"],
    ] : [];
  byId("legend").replaceChildren(...entries.map(([name, color]) => {
    const item = document.createElement("li");
    const sample = document.createElement("i");
    sample.style.setProperty("--color", color);
    sample.setAttribute("aria-hidden", "true");
    item.append(sample, name);
    return item;
  }));
}

function showRecords() {
  const events = inspected?.events ?? state.events;
  const pages = Math.max(1, Math.ceil(events.length / pageSize));
  recordPage = Math.max(0, Math.min(pages - 1, recordPage));
  byId("record-count").textContent = "· " + number.format(events.length);
  byId("record-scope").textContent = inspected?.summary
    ?? "All events in the filter selection. Select a chart mark to inspect its contributing records.";
  byId("clear-point").hidden = !inspected;
  byId("event-list").replaceChildren(...events.slice(recordPage * pageSize, (recordPage + 1) * pageSize).map(event => {
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.href = investigationUrl(event.id);
    link.textContent = "M" + number.format(event.magnitude) + " · " + (event.location ?? event.id);
    const details = document.createElement("span");
    details.textContent = event.day + " UTC · " + number.format(event.depth_km) + " km";
    li.append(link, details);
    return li;
  }));
  byId("page").textContent = recordPage + 1 + " / " + pages;
  byId("previous").disabled = recordPage === 0;
  byId("next").disabled = recordPage === pages - 1;
}

function renderSvg() {
  if (!state) return;
  prepareChart(host, tooltip, state.model, state.spec, state.partial, (point, summary, keyboard) => {
    inspected = {events: point.events, summary};
    recordPage = 0;
    showRecords();
    byId("records").open = true;
    byId("records").scrollIntoView({block: "nearest"});
    if (keyboard) byId("records").querySelector("summary").focus({preventScroll: true});
  });
}

function render() {
  if (!catalog) return;
  const filters = readFilters();
  byId("filter-error").hidden = Boolean(filters);
  byId("export").disabled = !filters;
  if (!filters) return;
  const events = selectEvents(catalog.events, filters);
  const spec = activeSpec();
  const model = computeChart(events, spec, filters);
  const partial = partialDays(catalog, filters.from, filters.to);
  state = {events, model, spec, partial, filters};
  inspected = null;
  recordPage = 0;
  byId("plot-title").textContent = spec.title ?? (spec.chart === "scatter"
    ? label(spec.y) + " vs " + label(spec.x)
    : (spec.aggregate !== "count" ? spec.aggregate[0].toUpperCase() + spec.aggregate.slice(1) + " " + label(spec.y).toLowerCase() : "Earthquake count")
      + " by " + label(spec.x).toLowerCase());
  byId("question").textContent = spec.question ?? "";
  byId("question").hidden = !spec.question;
  const missing = model.required.map(key => {
    const present = events.filter(event => available(event, key)).length;
    return label(key) + " " + number.format(present) + "/" + number.format(events.length) + " reported";
  });
  for (const key of [spec.x, spec.group].filter(key => key in dimensions)) {
    missing.push(label(key) + " " + number.format(events.filter(event => available(event, key)).length)
      + "/" + number.format(events.length) + " reported");
  }
  byId("coverage").textContent = number.format(model.samples.length) + " of " + number.format(events.length)
    + " filtered earthquakes plotted" + (missing.length ? " · " + missing.join(" · ") : ".");
  byId("partial").hidden = !partial.length;
  byId("partial").textContent = "Partial UTC observation " + (partial.length === 1 ? "day" : "days") + ": " + partial.join(", ")
    + ". These dates have less catalog coverage than full days." + (spec.chart === "line" ? " Shaded in the chart." : "");
  const methodNote = spec.chart === "scatter" ? "Each point represents an event with both values. Associations are descriptive."
    : spec.chart === "histogram" ? "Bars count events in intervals. Lower bounds are inclusive; upper bounds are exclusive. Bar heights are counts, even where intervals have different widths."
    : spec.aggregate === "count" ? "Counts describe cataloged events. Reporting, coverage and group size can differ."
    : "Statistics use available values. Empty bins have no estimate. Sample sizes appear on each mark.";
  byId("interpretation").textContent = spec.interpretation ?? methodNote
    + (spec.x === "region" ? " Sectors differ in size and detection coverage." : "");
  displayLegend(model, spec);
  renderSvg();
  showRecords();
  byId("export").disabled = !events.length;
}

new ResizeObserver(() => {
  if (host.clientWidth === previousWidth) return;
  previousWidth = host.clientWidth;
  renderSvg();
}).observe(host);

byId("guided").onclick = () => setMode("guided");
byId("custom").onclick = () => setMode("custom");
byId("investigation").onchange = () => { setupOptions(); render(); };
for (const [id, key] of [["chart","chart"],["x","x"],["y","y"],["aggregation","aggregate"],["group","group"]]) {
  byId(id).onchange = () => {
    if (mode === "guided") guidedGroup = byId(id).value;
    else custom[key] = byId(id).value;
    setupOptions();
    render();
  };
}
byId("filters").onsubmit = event => event.preventDefault();
byId("filters").onchange = render;
byId("reset").onclick = resetFilters;
byId("clear-point").onclick = () => { inspected = null; recordPage = 0; showRecords(); };
byId("previous").onclick = () => { recordPage--; showRecords(); };
byId("next").onclick = () => { recordPage++; showRecords(); };
byId("export").onclick = () => {
  const csv = filteredCsv(state.events, catalog.fields);
  const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "gso-seismic-" + state.filters.from + "-to-" + state.filters.to + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

async function load() {
  try {
    const response = await fetch("./catalog.json", {signal: AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error("Scientific export returned " + response.status);
    catalog = prepareCatalog(await response.json());
    showFreshness(byId("catalog-status"), catalog.endTime);
    byId("catalog-window").textContent = catalog.start + " to " + catalog.end + " UTC · USGS ComCat M2.5+";
    optionPairs(byId("region"), [["", "All sectors"], ...Object.entries(regions)]);
    optionPairs(byId("investigation"), Object.entries(guided).map(([key, spec]) => [key, spec.title]));
    for (const id of ["from", "to"]) {
      byId(id).min = catalog.start;
      byId(id).max = catalog.end;
    }
    byId("workstation").hidden = false;
    if (matchMedia("(max-width: 780px)").matches) {
      byId("configuration").open = false;
      byId("filter-panel").open = false;
    }
    setupOptions();
    resetFilters();
  } catch (error) {
    console.warn(error);
    byId("catalog-status").textContent = "Scientific catalog unavailable. To build a local copy, run python analysis_export.py and reload.";
  }
}
load();
