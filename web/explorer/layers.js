import {DAY, dateKey, eventName} from "../analytics.js";

export {DAY, dateKey, eventName};
export const number = new Intl.NumberFormat("en");
export const utc = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
});
export const TEXTURE = "./assets/blue-marble.jpg";
export const BANDWIDTH = 2.4;
export const WORLD_VIEW = {lat: 23, lng: 150, altitude: 1.6};

export const layers = {
  density: {title: "Seismic density · % of peak", short: "Density", note: "Relative concentration of cataloged events · 2.4° Gaussian bandwidth. Colors show the selected peak scale, not seismic hazard or future earthquake probability."},
  magnitude: {title: "USGS preferred magnitude", short: "Magnitude", note: "Circle size and color show magnitude bands.", bands: [
    {min: 2.5, label: "M2.5–<4", color: "#84b7e2", size: 2},
    {min: 4, label: "M4–<5", color: "#c1afd9", size: 3.25},
    {min: 5, label: "M5–<6", color: "#f4a478", size: 4.8},
    {min: 6, label: "M6+", color: "#ffe19b", size: 6.8},
  ]},
  depth: {title: "Hypocentral depth", short: "Depth", note: "USGS depth in km · one circle per event.", bands: [
    {min: -Infinity, label: "<70 km", color: "#F0E7CE", size: 3},
    {min: 70, label: "70–<300 km", color: "#B3C96B", size: 3},
    {min: 300, label: "≥300 km", color: "#B7794B", size: 3},
  ]},
};

export const boundaryBands = [
  {label: "Subduction", color: "#8de4d6"},
  {label: "Other boundaries", color: "#bba8e4"},
];

export const densityBoundaryBands = [
  {label: "Subduction", color: "#f0f7ff"},
  {label: "Other boundaries", color: "#c1cbea"},
];

export function symbol(event, layer) {
  const value = layer === "depth" ? event.depth_km : event.magnitude;
  return layers[layer].bands.findLast(band => value >= band.min);
}

export function boundaryStyle(boundary, layer) {
  const bands = layer === "density" ? densityBoundaryBands : boundaryBands;
  return bands[boundary.subduction ? 0 : 1];
}

export function prepareBoundaries(geojson) {
  return geojson.features.flatMap(feature => {
    const paths = feature.geometry.type === "LineString"
      ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    return paths.map(points => ({
      points, subduction: feature.properties.Type === "subduction",
    }));
  });
}

export function densityPoints(events) {
  // Each observation contributes one count to a 2° bin. Smoothing uses these weighted centers.
  const bins = new Map();
  for (const event of events) {
    const lat = Math.min(89, Math.floor((event.latitude + 90) / 2) * 2 - 89);
    const lng = Math.floor(((event.longitude + 180) % 360) / 2) * 2 - 179;
    const key = lat * 360 + lng;
    const cell = bins.get(key) ?? {lat, lng, count: 0};
    cell.count++;
    bins.set(key, cell);
  }
  return [...bins.values()];
}

const densityPalette = [
  [24, 117, 130], [46, 161, 166], [109, 187, 158], [188, 198, 127],
  [223, 190, 109], [245, 187, 126], [255, 219, 174],
];
const DENSITY_EXPONENT = .30;

export function densityDisplay(value) {
  return Math.max(0, Math.min(1, value)) ** DENSITY_EXPONENT;
}

export function heatChannels(relative) {
  const position = densityDisplay(relative) * (densityPalette.length - 1);
  const index = Math.min(densityPalette.length - 2, Math.floor(position));
  const ratio = position - index;
  const rgb = densityPalette[index].map((channel, i) =>
    Math.round(channel + ratio * (densityPalette[index + 1][i] - channel)));
  // Faster fade near zero, with stronger contrast once a cluster is visible.
  const alpha = .9 * (1 - Math.exp(-4.3 * Math.max(0, relative) ** .43)) / (1 - Math.exp(-4.3));
  return [...rgb, alpha];
}

export function densityGradient() {
  const stops = Array.from({length: 25}, (_, index) => {
    const relative = (index / 24) ** (1 / DENSITY_EXPONENT);
    return "rgba(" + heatChannels(relative).join(",") + ")";
  });
  return "linear-gradient(90deg," + stops.join(",") + ")";
}

const RAD = Math.PI / 180;

export function angularDistance(aLat, aLng, bLat, bLng) {
  const deltaLat = (aLat - bLat) * RAD;
  const deltaLng = (aLng - bLng) * RAD;
  const halfChord = Math.sin(deltaLat / 2) ** 2
    + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(deltaLng / 2) ** 2;
  return 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, halfChord)))) / RAD;
}

export function nearestEvent(events, latitude, longitude, maxDistance) {
  let closest;
  for (const event of events) {
    const distance = angularDistance(latitude, longitude, event.latitude, event.longitude);
    if (distance <= maxDistance) {
      closest = event;
      maxDistance = distance;
    }
  }
  return closest;
}

export function magnitudeLabel(event) {
  return "M" + event.magnitude.toFixed(2).replace(/0$/, "");
}
