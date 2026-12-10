import {utcPartialDays} from "../observation-window.js";
import {DAY, dateKey, regionFor} from "../analytics.js";

export const regions = {
  americas: "Americas sector", emea: "Europe–Africa sector", asia: "Asia–Pacific sector", polar: "Antarctic sector",
};
export const dimensions = {
  region: "Geographic sector", magnitude_type: "Magnitude method", review_status: "Review status",
};
export const variables = {
  magnitude: ["Preferred magnitude", "magnitude units", .5],
  depth_km: ["Hypocentral depth", "km", 25, true],
  location_station_count: ["Location stations", "stations", 10, true],
  magnitude_station_count: ["Magnitude stations", "stations", 10, true],
  horizontal_error_km: ["Horizontal uncertainty", "km", 2, true],
  depth_error_km: ["Depth uncertainty", "km", 2, true],
  magnitude_error: ["Magnitude uncertainty", "magnitude units", .05],
  azimuthal_gap_deg: ["Azimuthal gap", "°", 15, true],
  nearest_station_deg: ["Nearest station distance", "°", 1, true],
  travel_time_rms_sec: ["Travel-time RMS", "s", .1, true],
  felt_reports: ["DYFI submissions", "reports", 5],
  dyfi_max_cdi: ["DYFI maximum intensity", "CDI", 1],
  shakemap_max_mmi: ["ShakeMap maximum intensity", "MMI", 1],
};
export const guided = {
  frequency: {title: "Frequency over time", chart: "line", x: "day", y: "count",
    question: "When did the catalog record more earthquakes?",
    interpretation: "Daily counts reveal bursts and quiet periods. Reporting changes, late revisions and partial UTC days can affect counts. A burst alone does not establish an aftershock sequence."},
  magnitude: {title: "Magnitude distribution", chart: "histogram", x: "magnitude", y: "count",
    question: "How are reported magnitudes distributed?",
    interpretation: "Magnitude is logarithmic. The catalog starts at M2.5 and reporting completeness varies. The histogram mixes preferred methods, so use the magnitude method grouping when comparing scales."},
  depth: {title: "Hypocentral depth distribution", chart: "histogram", x: "depth_km", y: "count",
    question: "How shallow or deep are the cataloged hypocenters?",
    interpretation: "Depth is the estimated starting point of rupture. Fixed depths may be assigned to poorly constrained events. Negative depths are retained as reported. The scientific depth bands have unequal widths, and bar heights show event counts."},
  relationship: {title: "Magnitude and depth", chart: "scatter", x: "depth_km", y: "magnitude",
    question: "How does preferred magnitude vary with hypocentral depth?",
    interpretation: "Each point is one event with both values. This is a descriptive comparison across contributing networks and magnitude methods. Patterns do not establish cause."},
  regions: {title: "Regional seismic activity", chart: "bar", x: "region", y: "count",
    question: "Which geographic sectors contain more cataloged events?",
    interpretation: "These are raw counts within broad, unequal sectors over the same dates. They are sensitive to detection and sector size. They do not measure area-normalized rates or hazard."},
  uncertainty: {title: "Uncertainty and observation quality", chart: "scatter", x: "azimuthal_gap_deg", y: "horizontal_error_km",
    question: "Does reported location uncertainty vary with station geometry?",
    interpretation: "Azimuthal gap is the largest angle between adjacent stations around the epicenter. Horizontal uncertainty depends on the locating method and network. Only events with both values are plotted."},
  impact: {title: "Shaking and human reports", chart: "scatter", x: "dyfi_max_cdi", y: "shakemap_max_mmi",
    question: "How do community-reported and ShakeMap maximum intensities compare?",
    interpretation: "DYFI summarizes submitted experiences. ShakeMap combines instrumental information and modeling. The maxima can be at different locations. This paired sample excludes events without both values and is affected by participation. DYFI submission count is available in Custom Analysis."},
};

export const number = new Intl.NumberFormat("en", {maximumFractionDigits: 4});
export const label = key => variables[key]?.[0] ?? dimensions[key] ?? (key === "day" ? "Origin date (UTC)" : "Earthquakes");
export const axisLabel = key => variables[key] ? label(key) + " (" + variables[key][1] + ")" : label(key);
const present = value => value !== null && value !== undefined && value !== "";
export const available = (event, key) => key in variables ? Number.isFinite(event[key]) : present(event[key]);

export function prepareCatalog(input) {
  const start = Date.parse(input.coverage_start), end = Date.parse(input.coverage_end);
  if (input.schema_version !== 1 || input.source !== "USGS ComCat" || !Number.isFinite(start)
    || !Number.isFinite(end) || start > end || !Array.isArray(input.rows) || !Array.isArray(input.columns)) {
    throw new Error("Unexpected scientific catalog format");
  }
  const fields = ["id", "location", "timestamp", "longitude", "latitude", ...Object.keys(variables), "magnitude_type", "review_status"];
  if (fields.some(field => !input.columns.includes(field))) throw new Error("Scientific fields missing");
  const events = input.rows.map(row => {
    const event = Object.fromEntries(input.columns.map((key, index) => [key, row[index] ?? null]));
    return {...event, day: dateKey(event.timestamp), region: regionFor(event)};
  });
  return {events, start: dateKey(start), end: dateKey(end), startTime: start, endTime: end, fields: input.columns};
}

export function selectEvents(events, filter) {
  return events.filter(event => event.day >= filter.from && event.day <= filter.to
    && event.magnitude >= filter.minMag && event.magnitude <= filter.maxMag
    && event.depth_km >= filter.minDepth && event.depth_km <= filter.maxDepth
    && (!filter.region || event.region === filter.region));
}

export function partialDays(catalog, from, to) {
  return utcPartialDays(catalog.startTime, catalog.endTime, from, to);
}

export const groupName = (event, key) => {
  if (!key) return "All events";
  if (!available(event, key)) return "Not reported";
  return key === "region" ? regions[event.region] : event[key];
};

export function validSpec({chart, x, y, group, aggregate}) {
  const numericX = Object.hasOwn(variables, x);
  const numericY = Object.hasOwn(variables, y);
  if (group && (!Object.hasOwn(dimensions, group) || group === x)) return false;
  if (chart === "scatter") return numericX && numericY && x !== y && !aggregate;
  if (chart === "histogram") return numericX && y === "count" && aggregate === "count";
  if (!(chart === "line" && x === "day" || chart === "bar" && Object.hasOwn(dimensions, x))) return false;
  return y === "count" ? aggregate === "count"
    : Boolean(numericY && variables[y][3] && ["median", "min", "max"].includes(aggregate));
}

function statistic(rows, key, method) {
  if (method === "count") return rows.length;
  if (!rows.length) return null;
  const values = rows.map(row => row[key]).sort((a, b) => a - b);
  if (method === "min") return values[0];
  if (method === "max") return values.at(-1);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

function bins(events, key) {
  if (key === "depth_km") return [-Infinity, 0, 70, 300, Infinity];
  if (!events.length) return [];
  const values = events.map(event => event[key]);
  const min = Math.min(...values), max = Math.max(...values);
  const base = variables[key][2];
  const step = base * Math.max(1, Math.ceil((max - min) / (17 * base)));
  const start = Math.floor(min / step) * step;
  return Array.from({length: Math.floor((max - start) / step + 1e-8) + 2},
    (_, index) => Number((start + index * step).toFixed(8)));
}

export function computeChart(events, spec, filters) {
  if (!validSpec(spec)) throw new Error("Unsupported scientific operation");
  const {chart, x, y, aggregate, group} = spec;
  const required = [x, y].filter(key => key in variables);
  const samples = events.filter(event => required.every(key => available(event, key)));
  const groups = group ? [...new Set(samples.map(event => groupName(event, group)))].sort() : ["All events"];
  const result = {points: [], categories: [], groups, samples, selected: events.length, required};
  if (chart === "scatter") {
    result.points = samples.map(event => ({x: event[x], y: event[y], group: groupName(event, group), events: [event]}));
    return result;
  }
  const byKey = new Map();
  const intervals = chart === "histogram" ? bins(samples, x) : [];
  const keyFor = event => {
    if (chart === "histogram") return intervals.findLastIndex(bound => event[x] >= bound);
    if (chart === "line") return event.day;
    return groupName(event, x);
  };
  for (const event of samples) {
    const key = keyFor(event);
    const category = byKey.get(key) ?? new Map();
    const name = groupName(event, group);
    const rows = category.get(name) ?? [];
    rows.push(event);
    category.set(name, rows);
    byKey.set(key, category);
  }
  let keys;
  if (chart === "line") {
    keys = [];
    for (let time = Date.parse(filters.from); time <= Date.parse(filters.to); time += DAY) keys.push(dateKey(time));
  } else if (chart === "histogram") keys = intervals.slice(1).map((_, index) => index);
  else keys = x === "region" ? Object.values(regions) : [...byKey.keys()].sort();
  result.categories = keys.map(key => {
    if (chart !== "histogram") return key;
    const low = intervals[key], high = intervals[key + 1];
    return !Number.isFinite(low) ? "<" + number.format(high)
      : !Number.isFinite(high) ? "≥" + number.format(low)
      : number.format(low) + "–<" + number.format(high);
  });
  keys.forEach((key, index) => {
    for (const name of groups) {
      const rows = byKey.get(key)?.get(name) ?? [];
      result.points.push({x: index, y: statistic(rows, y, aggregate), group: name,
        name: result.categories[index], events: rows,
        depthBand: chart === "histogram" && x === "depth_km" ? (index <= 1 ? 0 : index - 1) : null});
    }
  });
  return result;
}

export function filteredCsv(events, fields) {
  const escape = value => {
    if (value == null) return "";
    if (typeof value !== "string") return String(value);
    const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const columns = [...fields, "region"];
  return [columns.join(","), ...events.map(event => columns.map(key => escape(event[key])).join(","))].join("\r\n") + "\r\n";
}
