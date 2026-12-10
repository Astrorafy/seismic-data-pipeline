export const DAY = 86400000;
export const dateKey = time => new Date(time).toISOString().slice(0, 10);
export const eventName = event => event.location || "Location unavailable";
export const magnitude = value => value.toFixed(2).replace(/0$/, "");

export const bands = [
  {id: "low", label: "M2.5–<4", min: 2.5},
  {id: "medium", label: "M4.0–<5", min: 4},
  {id: "high", label: "M5.0–<6", min: 5},
  {id: "major", label: "M6.0+", min: 6},
];

export function bandFor(event) {
  return bands.findLast(band => event.magnitude >= band.min);
}

export function regionFor(event) {
  if (event.latitude < -60) return "polar";
  if (event.longitude >= -170 && event.longitude < -30) return "americas";
  if (event.longitude >= -30 && event.longitude < 60) return "emea";
  return "asia";
}

function depthFor(depth) {
  if (depth < 70) return "shallow";
  return depth < 300 ? "intermediate" : "deep";
}

export function filterEvents(events, {from, to, minimum, depth, region, band}) {
  return events.filter(event => event.day >= from && event.day <= to
    && event.magnitude >= minimum && (!depth || depthFor(event.depth_km) === depth)
    && (!region || regionFor(event) === region) && (!band || bandFor(event).id === band));
}

export function summarize(events) {
  const maximum = events.reduce((largest, event) =>
    !largest || event.magnitude > largest.magnitude ? event : largest, null);
  const depths = events.map(event => event.depth_km).sort((a, b) => a - b);
  const middle = Math.floor(depths.length / 2);
  const median = depths.length ? (depths[middle] + depths[Math.floor((depths.length - 1) / 2)]) / 2 : null;
  return {maximum, median, strong: events.filter(event => event.magnitude >= 5).length};
}
