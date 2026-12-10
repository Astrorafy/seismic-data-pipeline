import {bandFor, eventName, magnitude} from "./analytics.js";

const SVG = "http://www.w3.org/2000/svg";
const WORLD = {x: 0, y: 0, width: 900, height: 450};
const point = event => ({x: (event.longitude + 180) * 2.5, y: (90 - event.latitude) * 2.5});

export function createMap(svg, onSelect) {
  const layer = svg.querySelector("#markers");
  const zoomIn = document.querySelector("#zoom-in");
  const zoomOut = document.querySelector("#zoom-out");
  const reset = document.querySelector("#zoom-reset");
  let view = {...WORLD};
  let drag;
  let moved = false;
  let markers = new Map();
  let active = null;

  function viewport() {
    view.x = Math.max(0, Math.min(WORLD.width - view.width, view.x));
    view.y = Math.max(0, Math.min(WORLD.height - view.height, view.y));
    svg.setAttribute("viewBox", [view.x, view.y, view.width, view.height].join(" "));
    svg.classList.toggle("zoomed", view.width < WORLD.width);
    zoomOut.disabled = view.width === WORLD.width;
    zoomIn.disabled = view.width <= 112.5;
  }

  function zoom(factor, center = {x: view.x + view.width / 2, y: view.y + view.height / 2}) {
    const width = Math.max(112.5, Math.min(WORLD.width, view.width * factor));
    view = {x: center.x - width / 2, y: center.y - width / 4, width, height: width / 2};
    viewport();
  }

  zoomIn.addEventListener("click", () => zoom(.65));
  zoomOut.addEventListener("click", () => zoom(1 / .65));
  reset.addEventListener("click", () => { view = {...WORLD}; viewport(); });
  svg.addEventListener("pointerdown", event => {
    moved = false;
    if (event.button !== 0 || view.width === WORLD.width) return;
    const scale = svg.getScreenCTM().a;
    drag = {id: event.pointerId, screenX: event.clientX, screenY: event.clientY,
      x: view.x, y: view.y, scale};
  });
  svg.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.screenX;
    const dy = event.clientY - drag.screenY;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    svg.setPointerCapture(event.pointerId);
    svg.classList.add("dragging");
    view.x = drag.x - dx / drag.scale;
    view.y = drag.y - dy / drag.scale;
    viewport();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    svg.addEventListener(type, () => {
      drag = undefined;
      svg.classList.remove("dragging");
    });
  }
  layer.addEventListener("click", event => {
    if (event.target.dataset.id && !moved) onSelect(event.target.dataset.id);
  });
  svg.addEventListener("keydown", event => {
    if (event.target.dataset.id && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      onSelect(event.target.dataset.id);
      return;
    }
    const offsets = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if (!offsets[event.key] || view.width === WORLD.width) return;
    event.preventDefault();
    const [dx, dy] = offsets[event.key];
    view.x += dx * view.width * .12;
    view.y += dy * view.height * .12;
    viewport();
  });

  viewport();
  return {
    render(events) {
      const fragment = document.createDocumentFragment();
      markers = new Map();
      active = null;
      for (const event of [...events].sort((a, b) => a.magnitude - b.magnitude)) {
        const {x, y} = point(event);
        const marker = document.createElementNS(SVG, "circle");
        marker.setAttribute("class", "marker " + bandFor(event).id);
        marker.setAttribute("cx", x);
        marker.setAttribute("cy", y);
        marker.setAttribute("r", Math.min(8, 1.6 + (event.magnitude - 2.5) * 1.25));
        marker.setAttribute("role", "button");
        marker.setAttribute("aria-label", "M" + magnitude(event.magnitude) + " · " + eventName(event));
        marker.setAttribute("tabindex", "-1");
        marker.dataset.id = event.id;
        markers.set(event.id, marker);
        fragment.append(marker);
      }
      layer.replaceChildren(fragment);
      markers.get(events[0]?.id)?.setAttribute("tabindex", "0");
    },
    select(event, center) {
      active?.classList.remove("selected");
      active = markers.get(event?.id);
      active?.classList.add("selected");
      if (center && event) zoom(400 / view.width, point(event));
    },
  };
}
