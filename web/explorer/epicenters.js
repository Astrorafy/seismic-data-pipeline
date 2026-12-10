import {symbol} from "./layers.js";

// Screen-space discs keep apparent radius independent of zoom and camera angle.
export function createEpicenters(container, world) {
  const canvas = document.createElement("canvas");
  canvas.className = "epicenter-overlay";
  canvas.setAttribute("aria-hidden", "true");
  container.append(canvas);
  const context = canvas.getContext("2d");
  const matrix = world.camera().projectionMatrix.clone();
  const radiusSquared = world.getGlobeRadius() ** 2;
  let groups = [];
  let selected;
  let projected = [];
  let width = 0;
  let height = 0;
  let frame;
  let visible = true;

  function position(event) {
    return {event, ...world.getCoords(event.latitude, event.longitude, .001)};
  }

  function draw() {
    frame = undefined;
    const camera = world.camera();
    camera.updateMatrixWorld();
    const m = matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    const origin = camera.position;
    const project = point => {
      const {x, y, z} = point;
      if (origin.x * x + origin.y * y + origin.z * z < radiusSquared) return;
      const clip = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (clip <= 0) return;
      const sx = width * (.5 + .5 * (m[0] * x + m[4] * y + m[8] * z + m[12]) / clip);
      const sy = height * (.5 - .5 * (m[1] * x + m[5] * y + m[9] * z + m[13]) / clip);
      if (sx < -12 || sx > width + 12 || sy < -12 || sy > height + 12) return;
      return {x: sx, y: sy};
    };

    context.clearRect(0, 0, width, height);
    projected = [];
    for (const [style, points] of groups) {
      context.beginPath();
      for (const point of points) {
        const screen = project(point);
        if (!screen) continue;
        projected.push({...screen, event: point.event, size: style.size});
        context.moveTo(screen.x + style.size, screen.y);
        context.arc(screen.x, screen.y, style.size, 0, Math.PI * 2);
      }
      context.fillStyle = style.color;
      context.fill();
      context.lineWidth = .9;
      context.strokeStyle = "#07121d";
      context.stroke();
    }

    const target = selected && project(selected);
    if (target) {
      const {x, y} = target;
      context.beginPath();
      context.arc(x, y, 10, 0, Math.PI * 2);
      context.lineWidth = 3;
      context.strokeStyle = "#0a1622";
      context.stroke();
      context.lineWidth = 1.5;
      context.strokeStyle = "#f1fbff";
      context.stroke();
      context.beginPath();
      context.arc(x, y, 2, 0, Math.PI * 2);
      context.fillStyle = "#f1fbff";
      context.fill();
    }
  }

  function queue() {
    if (visible && frame === undefined && width && height) frame = requestAnimationFrame(draw);
  }
  world.onZoom(queue);

  return {
    render(events, layer) {
      const batches = new Map();
      if (layer !== "density") {
        for (const event of events) {
          const style = symbol(event, layer);
          if (!batches.has(style)) batches.set(style, []);
          batches.get(style).push(position(event));
        }
      }
      groups = [...batches].sort(([a], [b]) => a.size - b.size || layersOrder(a, b));
      queue();
    },
    size(nextWidth, nextHeight, ratio) {
      if (nextWidth === width && nextHeight === height) return;
      width = nextWidth;
      height = nextHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      queue();
    },
    focus(event) {
      selected = event ? position(event) : null;
      queue();
    },
    show(nextVisible) {
      visible = nextVisible;
      if (!visible && frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
      queue();
    },
    pick(x, y) {
      let best;
      let distance = Infinity;
      for (const point of projected) {
        const delta = (point.x - x) ** 2 + (point.y - y) ** 2;
        if (delta <= Math.max(7, point.size + 3) ** 2 && delta <= distance) {
          best = point.event;
          distance = delta;
        }
      }
      return best;
    },
  };
}

function layersOrder(a, b) {
  return a.min === b.min ? 0 : a.min < b.min ? -1 : 1;
}
