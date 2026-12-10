import {axisLabel, number} from "./model.js";

const palette = ["#8edbd9", "#e7b981", "#9caaf3", "#ec95ad", "#b9cc77", "#fbdfaa", "#8bbced", "#d5a8ea"];
const depth = ["#F0E7CE", "#B3C96B", "#B7794B"];
const ns = "http://www.w3.org/2000/svg";

function svg(tag, attrs, text) {
  const mark = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) mark.setAttribute(key, value);
  if (text !== undefined) mark.textContent = text;
  return mark;
}

function ticks(minimum, maximum) {
  const interval = (maximum - minimum) / 5;
  const power = 10 ** Math.floor(Math.log10(interval));
  const step = ([1, 2, 2.5, 5, 10].find(size => size * power >= interval) ?? 10) * power;
  const values = [];
  for (let value = Math.ceil(minimum / step) * step; value <= maximum + step / 1e6; value += step) {
    values.push(Math.abs(value) < step / 1e6 ? 0 : value);
  }
  return values;
}

function bounds(values, fromZero) {
  let min = Math.min(...values), max = Math.max(...values);
  if (fromZero) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  if (min === max) {
    max += Math.max(1, Math.abs(max) * .05);
    if (!fromZero) min -= Math.max(1, Math.abs(min) * .05);
  }
  return [min, max];
}

export function chartColor(point, model, spec) {
  if (point.depthBand != null && !spec.group) return depth[point.depthBand];
  return palette[model.groups.indexOf(point.group) % palette.length];
}

export function prepareChart(host, tooltip, model, spec, partial, inspect) {
  host.replaceChildren();
  tooltip.hidden = true;
  const points = model.points.filter(point => Number.isFinite(point.y));
  if (!model.samples.length || !points.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = model.selected ? "No events have the required values for this chart." : "No earthquakes match these filters.";
    host.append(empty);
    return;
  }
  const width = Math.max(240, Math.floor(host.clientWidth || 760));
  const height = width < 480 ? 365 : 440;
  const scatter = spec.chart === "scatter";
  const line = spec.chart === "line";
  const bars = !scatter && !line;
  const margins = {left: width < 480 ? 53 : 65, top: 18, right: 14, bottom: 80};
  const plotWidth = width - margins.left - margins.right;
  const plotHeight = height - margins.top - margins.bottom;
  const bottom = margins.top + plotHeight;
  const [yMin, yMax] = bounds(points.map(point => point.y), !scatter);
  const [xMin, xMax] = scatter ? bounds(points.map(point => point.x), false) : [0, model.categories.length - 1];
  const horizontal = value => margins.left + (scatter
    ? (value - xMin) / (xMax - xMin) * plotWidth
    : (value + .5) / model.categories.length * plotWidth);
  const vertical = value => margins.top + (yMax - value) / (yMax - yMin) * plotHeight;
  const canvas = svg("svg", {viewBox: "0 0 " + width + " " + height, width, height,
    role: "group", "aria-label": "Interactive " + spec.chart + ". Use arrow keys to browse marks, Enter to inspect."});
  const chart = svg("g", {});
  canvas.append(chart);
  for (const tick of ticks(yMin, yMax)) {
    chart.append(svg("path", {d: "M" + margins.left + " " + vertical(tick) + "H" + (width - margins.right), class: "gridline"}),
      svg("text", {x: margins.left - 7, y: vertical(tick) + 4, "text-anchor": "end"}, number.format(tick)));
  }
  const stride = Math.max(1, Math.ceil(model.categories.length / Math.max(2, Math.floor(plotWidth / (line ? 85 : 105)))));
  for (const [index, category] of model.categories.entries()) {
    if (line && partial.includes(category)) {
      chart.append(svg("rect", {x: horizontal(index) - plotWidth / model.categories.length / 2,
        y: margins.top, width: plotWidth / model.categories.length, height: plotHeight, class: "partial"}));
    }
    if (index % stride === 0 || bars && model.categories.length < 5) {
      const words = category.split(" ");
      const title = svg("text", {x: horizontal(index), y: bottom + 17, "text-anchor": "middle"});
      if (words.length > 1 && plotWidth / model.categories.length < 130) {
        title.append(svg("tspan", {x: horizontal(index)}, words.slice(0, -1).join(" ")),
          svg("tspan", {x: horizontal(index), dy: 13}, words.at(-1)));
      } else title.textContent = line && width < 480 ? category.slice(5) : category;
      chart.append(title);
    }
  }
  if (scatter) {
    for (const tick of ticks(xMin, xMax)) chart.append(svg("text", {
      x: horizontal(tick), y: bottom + 17, "text-anchor": "middle",
    }, number.format(tick)));
  }
  chart.append(svg("path", {d: "M" + margins.left + " " + margins.top + "V" + bottom + "H" + (width - margins.right), class: "axis-line"}));
  const xTitle = spec.chart === "histogram" ? axisLabel(spec.x) + " bands" : axisLabel(spec.x);
  const yTitle = spec.y === "count" ? "Earthquakes (count)"
    : (spec.aggregate ? spec.aggregate[0].toUpperCase() + spec.aggregate.slice(1) + " · " : "") + axisLabel(spec.y);
  chart.append(svg("text", {x: margins.left + plotWidth / 2, y: height - 15, "text-anchor": "middle", class: "axis-title"}, xTitle),
    svg("text", {transform: "translate(12 " + (margins.top + plotHeight / 2) + ") rotate(-90)",
      "text-anchor": "middle", class: "axis-title"}, yTitle));

  if (line) {
    for (const group of model.groups) {
      let path = "", previous = -2;
      for (const point of points.filter(point => point.group === group)) {
        path += (point.x === previous + 1 ? "L" : "M") + horizontal(point.x) + " " + vertical(point.y);
        previous = point.x;
      }
      chart.append(svg("path", {d: path, stroke: chartColor({group}, model, spec), class: "series"}));
    }
  }

  const marks = svg("g", {});
  const itemWidth = bars ? Math.min(72, plotWidth / model.categories.length * .8 / Math.max(1, model.groups.length)) : 0;
  const descriptions = [];
  for (const [index, point] of points.entries()) {
    const x = horizontal(point.x), y = vertical(point.y);
    const summary = scatter
      ? (point.events[0].location ?? point.events[0].id) + " · " + axisLabel(spec.x) + ": " + number.format(point.x)
        + " · " + axisLabel(spec.y) + ": " + number.format(point.y) + (spec.group ? " · " + point.group : "")
      : point.name + " · " + point.group + " · " + yTitle + ": " + number.format(point.y)
        + " · n=" + number.format(point.events.length) + (partial.includes(point.name) ? " · partial UTC day" : "");
    descriptions.push(summary);
    const attrs = {fill: chartColor(point, model, spec), "data-mark": index, role: "button", tabindex: index ? -1 : 0,
      "aria-label": summary, class: "mark " + (scatter ? "dot" : "")};
    const mark = bars
      ? svg("rect", {...attrs, x: x + (model.groups.indexOf(point.group) - model.groups.length / 2) * itemWidth,
        y: Math.min(vertical(0), y) - (point.y === 0 ? 2 : 0), width: Math.max(1, itemWidth - 1),
        height: Math.max(2, Math.abs(vertical(0) - y)), rx: 1})
      : svg("circle", {...attrs, cx: x, cy: y, r: scatter ? (points.length > 2000 ? 2.25 : 3) : 3.6});
    marks.append(mark);
  }
  chart.append(marks);
  host.append(canvas);

  function show(mark) {
    const index = Number(mark.dataset.mark), rect = mark.getBoundingClientRect(), container = host.getBoundingClientRect();
    tooltip.textContent = descriptions[index];
    tooltip.hidden = false;
    tooltip.style.left = Math.max(8, Math.min(rect.left - container.left, container.width - tooltip.offsetWidth - 8)) + "px";
    tooltip.style.top = Math.max(3, rect.top - container.top - tooltip.offsetHeight - 7) + "px";
  }

  canvas.addEventListener("pointerover", event => { if (event.target.dataset.mark !== undefined) show(event.target); });
  canvas.addEventListener("pointerleave", () => { tooltip.hidden = true; });
  canvas.addEventListener("focusin", event => { if (event.target.dataset.mark !== undefined) show(event.target); });
  canvas.addEventListener("focusout", () => { tooltip.hidden = true; });
  canvas.addEventListener("click", event => {
    if (event.target.dataset.mark !== undefined) inspect(points[Number(event.target.dataset.mark)], descriptions[Number(event.target.dataset.mark)]);
  });
  canvas.addEventListener("keydown", event => {
    if (event.target.dataset.mark === undefined) return;
    const index = Number(event.target.dataset.mark);
    const offsets = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -index, End: points.length - 1 - index};
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      inspect(points[index], descriptions[index], true);
    } else if (event.key in offsets) {
      event.preventDefault();
      event.target.tabIndex = -1;
      const next = marks.children[Math.max(0, Math.min(points.length - 1, index + offsets[event.key]))];
      next.tabIndex = 0;
      next.focus();
    } else if (event.key === "Escape") tooltip.hidden = true;
  });
}
