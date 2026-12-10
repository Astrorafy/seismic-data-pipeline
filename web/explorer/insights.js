import {summarize} from "../analytics.js";
import {eventName, layers, magnitudeLabel, number, symbol} from "./layers.js";

const byId = id => document.getElementById(id);

function distribution(events, layer) {
  const totals = new Map(layers[layer].bands.map(band => [band, 0]));
  for (const event of events) {
    const band = symbol(event, layer);
    totals.set(band, totals.get(band) + 1);
  }
  return [...totals].map(([band, total]) => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    const track = document.createElement("span");
    const bar = document.createElement("i");
    const count = document.createElement("b");
    label.textContent = band.label;
    track.className = "bar-track";
    track.setAttribute("aria-hidden", "true");
    bar.style.setProperty("--share", (events.length ? 100 * total / events.length : 0) + "%");
    bar.style.setProperty("--color", band.color);
    track.append(bar);
    count.textContent = number.format(total);
    row.append(label, track, count);
    return row;
  });
}

export function renderInsights(events, {from, to, day}, inspectEvent) {
  const {maximum, median, strong} = summarize(events);
  byId("summary-scope").textContent = (day || (from === to ? from : from + " to " + to)) + " UTC";
  byId("event-count").textContent = number.format(events.length);
  const strongest = byId("strongest");
  strongest.hidden = !maximum;
  byId("no-strongest").hidden = Boolean(maximum);
  if (maximum) {
    byId("strongest-mag").textContent = magnitudeLabel(maximum);
    byId("strongest-place").textContent = eventName(maximum);
    strongest.onclick = () => inspectEvent(maximum, true);
  } else strongest.onclick = null;
  byId("median-depth").textContent = median === null ? "—" : median.toFixed(1) + " km";
  byId("magnitude-distribution").replaceChildren(...distribution(events, "magnitude"));
  byId("depth-distribution").replaceChildren(...distribution(events, "depth"));

  const singleDay = Boolean(day) || from === to;
  byId("highlight-title").textContent = singleDay ? "M5.0 and above" : "Busiest UTC day";
  const highlight = byId("highlight");
  if (!events.length) {
    highlight.textContent = "No observations in view.";
  } else if (singleDay) {
    highlight.textContent = number.format(strong) + (strong === 1 ? " earthquake" : " earthquakes") + " on " + (day || from) + ".";
  } else {
    const daily = new Map();
    for (const event of events) daily.set(event.day, (daily.get(event.day) ?? 0) + 1);
    const [peakDay, total] = [...daily].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))[0];
    highlight.textContent = peakDay + " · " + number.format(total) + (total === 1 ? " earthquake" : " earthquakes");
  }
}
