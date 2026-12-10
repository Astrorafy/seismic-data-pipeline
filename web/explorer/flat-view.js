import {TEXTURE, boundaryStyle, nearestEvent, symbol} from "./layers.js";
import {heatRaster} from "./density.js";

const NS = "http://www.w3.org/2000/svg";
const WIDTH = 900;
const HEIGHT = 450;
const xy = (lat, lng) => [(lng + 180) * 2.5, (90 - lat) * 2.5];

function svgNode(tag, attributes = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function pathData(points) {
  let last;
  return points.map(([lng, lat]) => {
    const point = xy(lat, lng);
    const command = last === undefined || Math.abs(lng - last) > 180 ? "M" : "L";
    last = lng;
    return command + point.join(",");
  }).join("");
}

export function createFlat(container, select) {
  const map = svgNode("svg", {viewBox: "0 0 900 450", tabindex: "0", role: "group",
    "aria-label": "Flat earthquake map. Use the arrow keys to pan when zoomed."});
  const base = svgNode("image", {width: WIDTH, height: HEIGHT, href: TEXTURE, opacity: .72});
  const grid = svgNode("path", {fill: "none", stroke: "#9ac1dc", opacity: ".36", "stroke-width": ".5"});
  const lines = [];
  for (let x = 0; x <= WIDTH; x += 75) lines.push("M" + x + ",0V450");
  for (let y = 0; y <= HEIGHT; y += 75) lines.push("M0," + y + "H900");
  grid.setAttribute("d", lines.join(""));
  const background = svgNode("rect", {width: WIDTH, height: HEIGHT, fill: "#14283d"});
  const raster = svgNode("image", {width: WIDTH, height: HEIGHT});
  const paths = svgNode("g", {fill: "none", "stroke-width": "1.3"});
  const dots = svgNode("g");
  const focusRing = svgNode("circle", {r: 10, fill: "none", stroke: "#fff", "stroke-width": "1.5",
    "vector-effect": "non-scaling-stroke",
    "pointer-events": "none", visibility: "hidden"});
  map.append(background, base, grid, raster, paths, dots, focusRing);
  container.append(map);

  let view = {x: 0, y: 0, width: WIDTH};
  let events = [];
  let drag;
  let moved = false;
  let pixelScale;

  function sizeMarkers() {
    const scale = map.getScreenCTM()?.a;
    if (!scale || scale === pixelScale && dots.firstChild?.hasAttribute("r")) return;
    pixelScale = scale;
    for (const circle of dots.children) circle.setAttribute("r", circle.dataset.size / scale);
    focusRing.setAttribute("r", 10 / scale);
  }
  new ResizeObserver(sizeMarkers).observe(container);

  function drawViewport() {
    view.x = Math.min(WIDTH - view.width, Math.max(0, view.x));
    view.y = Math.min(HEIGHT - view.width / 2, Math.max(0, view.y));
    map.setAttribute("viewBox", [view.x, view.y, view.width, view.width / 2].join(" "));
    sizeMarkers();
  }

  function zoom(factor, center = [view.x + view.width / 2, view.y + view.width / 4]) {
    const width = Math.max(95, Math.min(WIDTH, factor * view.width));
    view = {x: center[0] - width / 2, y: center[1] - width / 4, width};
    drawViewport();
  }

  map.addEventListener("wheel", event => {
    if (!event.ctrlKey && document.activeElement !== map) return;
    event.preventDefault();
    zoom(event.deltaY > 0 ? 1.2 : .83);
  }, {passive: false});
  map.addEventListener("keydown", event => {
    const offsets = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if (!offsets[event.key] || view.width === WIDTH) return;
    event.preventDefault();
    const [x, y] = offsets[event.key];
    view.x += x * view.width * .1;
    view.y += y * view.width * .1;
    drawViewport();
  });
  map.addEventListener("pointerdown", event => {
    moved = false;
    if (event.button !== 0 || view.width === WIDTH) return;
    drag = {screenX: event.clientX, screenY: event.clientY, x: view.x, y: view.y};
  });
  map.addEventListener("pointermove", event => {
    if (!drag) return;
    const dx = event.clientX - drag.screenX;
    const dy = event.clientY - drag.screenY;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    map.setPointerCapture(event.pointerId);
    map.classList.add("dragging");
    const scale = map.getScreenCTM().a;
    view.x = drag.x - dx / scale;
    view.y = drag.y - dy / scale;
    drawViewport();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    map.addEventListener(type, () => { drag = null; map.classList.remove("dragging"); });
  }
  map.addEventListener("click", event => {
    if (moved) return;
    if (event.target.dataset.id) {
      select(events.find(item => item.id === event.target.dataset.id));
      return;
    }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(map.getScreenCTM().inverse());
    if (point.x < 0 || point.x > WIDTH || point.y < 0 || point.y > HEIGHT) return;
    const picked = nearestEvent(events, 90 - point.y / 2.5, point.x / 2.5 - 180, Math.max(1, view.width / 260));
    if (picked) select(picked);
  });

  let previousBoundaries;
  let previousDensityStyle;
  return {
    render(state) {
      events = state.events;
      const {layer, cells, boundaries} = state;
      if (layer === "density" && cells.length) raster.setAttribute("href", heatRaster(cells).toDataURL());
      else raster.removeAttribute("href");
      const densityStyle = layer === "density";
      if (previousBoundaries !== boundaries || previousDensityStyle !== densityStyle) {
        paths.replaceChildren(...boundaries.map(boundary => svgNode("path", {
          d: pathData(boundary.points), stroke: boundaryStyle(boundary, layer).color,
          "vector-effect": "non-scaling-stroke",
          "stroke-dasharray": boundary.subduction ? "none" : "3 3",
          "stroke-width": densityStyle ? "1.55" : "1.3",
        })));
        paths.style.filter = densityStyle ? "drop-shadow(0 0 1px #0b1b2d)" : "";
        previousBoundaries = boundaries;
        previousDensityStyle = densityStyle;
      }
      dots.replaceChildren(...(layer === "density" ? [] : events.map(event => {
        const [cx, cy] = xy(event.latitude, event.longitude);
        const {size, color} = symbol(event, layer);
        return svgNode("circle", {
          cx, cy, "data-size": size, "data-id": event.id, fill: color, class: "event-mark",
          stroke: "#07121d", "stroke-width": ".9", "vector-effect": "non-scaling-stroke",
        });
      })));
      sizeMarkers();
    },
    show(visible) { container.hidden = !visible; },
    focus(event, move = false) {
      if (event) {
        const [cx, cy] = xy(event.latitude, event.longitude);
        focusRing.setAttribute("cx", cx);
        focusRing.setAttribute("cy", cy);
        if (move) zoom(Math.min(1, 520 / view.width), [cx, cy]);
      }
      focusRing.setAttribute("visibility", event ? "visible" : "hidden");
    },
    zoom,
    rotate() {},
    reset() { view = {x: 0, y: 0, width: WIDTH}; drawViewport(); },
  };
}
