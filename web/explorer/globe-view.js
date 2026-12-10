import {TEXTURE, WORLD_VIEW, boundaryStyle, nearestEvent} from "./layers.js";
import {heatRaster} from "./density.js";
import {createEpicenters} from "./epicenters.js";

function loadLibrary() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "./assets/globe.gl-2.46.2.min.js";
    script.onload = () => window.Globe ? resolve(window.Globe) : reject(new Error("Globe.GL unavailable"));
    script.onerror = () => reject(new Error("Globe.GL failed to load"));
    document.head.append(script);
  });
}

async function textureReady() {
  const image = new Image();
  image.src = TEXTURE;
  await image.decode();
  return image;
}

export async function createGlobe(container, {select, onLost, onRotateEnd}) {
  if (!document.createElement("canvas").getContext("webgl2")) {
    throw new Error("WebGL 2 unavailable");
  }
  const [Globe, blueMarble] = await Promise.all([loadLibrary(), textureReady()]);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let activeLayer = "density";
  const boundaryColor = boundary => boundaryStyle(boundary, activeLayer).color;
  const boundaryStroke = boundary => activeLayer === "density" ? (boundary.subduction ? .32 : .23) : null;
  const world = new Globe(container, {
    animateIn: false,
    waitForGlobeReady: true,
    rendererConfig: {antialias: true, alpha: true, powerPreference: "low-power"},
  })
    .backgroundColor("rgba(0,0,0,0)")
    .enablePointerInteraction(false)
    .globeImageUrl(TEXTURE)
    .atmosphereColor("#68b9f0")
    .atmosphereAltitude(.135)
    .pathPoints(boundary => boundary.points)
    .pathPointLat(point => point[1])
    .pathPointLng(point => point[0])
    .pathPointAlt(.014)
    .pathColor(boundaryColor)
    .pathStroke(boundaryStroke)
    .pathDashLength(boundary => boundary.subduction ? 1 : .009)
    .pathDashGap(boundary => boundary.subduction ? 0 : .006)
    .pathTransitionDuration(0);

  const controls = world.controls();
  const ambient = world.lights().find(light => light.isAmbientLight);
  if (ambient) ambient.intensity = 2.8;
  world.globeMaterial().shininess = 4;
  const surface = document.createElement("canvas");
  surface.width = blueMarble.naturalWidth;
  surface.height = blueMarble.naturalHeight;
  const surfaceContext = surface.getContext("2d");
  let overlay;

  function updateTexture() {
    const texture = world.globeMaterial().map;
    if (!texture) return;
    if (overlay) {
      surfaceContext.clearRect(0, 0, surface.width, surface.height);
      surfaceContext.drawImage(blueMarble, 0, 0);
      // Include one wrapped sample at each edge for smooth interpolation across ±180°.
      const padding = surface.width / (overlay.width - 2);
      surfaceContext.drawImage(overlay, -padding, 0, surface.width + 2 * padding, surface.height);
    }
    const image = overlay ? surface : blueMarble;
    if (overlay || texture.image !== image) {
      texture.image = image;
      texture.needsUpdate = true;
    }
  }
  world.onGlobeReady(updateTexture);
  controls.enableDamping = true;
  controls.dampingFactor = .12;
  controls.autoRotateSpeed = .38;
  controls.enablePan = false;
  controls.addEventListener("start", () => {
    controls.autoRotate = false;
    onRotateEnd();
  });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  world.renderer().setPixelRatio(pixelRatio);
  const canvas = world.renderer().domElement;
  const epicenters = createEpicenters(container, world);
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    world.pauseAnimation();
    onLost();
  });

  let visibleEvents = [];
  let down;
  canvas.addEventListener("pointerdown", event => {
    if (event.isPrimary && event.button === 0) down = {x: event.clientX, y: event.clientY};
    else down = undefined;
  });
  canvas.addEventListener("pointercancel", () => { down = undefined; });
  canvas.addEventListener("pointerup", event => {
    const start = down;
    down = undefined;
    if (!event.isPrimary || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (activeLayer !== "density") {
      const picked = epicenters.pick(x, y);
      if (picked) select(picked);
      return;
    }
    const location = world.toGlobeCoords(x, y);
    if (!location) return;
    const radius = Math.min(5, Math.max(.6, world.pointOfView().altitude * 1.6));
    const picked = nearestEvent(visibleEvents, location.lat, location.lng, radius);
    if (picked) select(picked);
  });

  const size = () => {
    if (!container.clientWidth || !container.clientHeight) return;
    world.width(container.clientWidth).height(container.clientHeight);
    epicenters.size(container.clientWidth, container.clientHeight, pixelRatio);
  };
  const observer = new ResizeObserver(size);
  observer.observe(container);
  size();

  function reset(duration) {
    const aspect = container.clientWidth / container.clientHeight;
    const altitude = Math.max(WORLD_VIEW.altitude, 2.48 / Math.max(.38, aspect) - 1);
    world.pointOfView({...WORLD_VIEW, altitude}, duration);
  }
  reset(0);

  return {
    render({events, cells, boundaries, layer}) {
      visibleEvents = events;
      const restyle = (activeLayer === "density") !== (layer === "density");
      activeLayer = layer;
      overlay = layer === "density" && cells.length ? heatRaster(cells, true) : null;
      updateTexture();
      if (restyle) {
        world.pathColor(boundary => boundaryColor(boundary))
          .pathStroke(boundary => boundaryStroke(boundary));
      }
      if (world.pathsData() !== boundaries) world.pathsData(boundaries);
      epicenters.render(events, layer);
    },
    show(visible) {
      container.hidden = !visible;
      epicenters.show(visible);
      if (visible) { size(); world.resumeAnimation(); }
      else world.pauseAnimation();
    },
    focus(event, move = false) {
      epicenters.focus(event);
      if (move && event) world.pointOfView({
        lat: event.latitude, lng: event.longitude, altitude: Math.min(1.35, world.pointOfView().altitude),
      }, motion.matches ? 0 : 650);
    },
    zoom(factor) {
      const view = world.pointOfView();
      view.altitude = Math.max(.21, Math.min(5, view.altitude * factor));
      world.pointOfView(view, motion.matches ? 0 : 300);
    },
    rotate(enabled) { controls.autoRotate = enabled && !motion.matches; },
    reset() { reset(motion.matches ? 0 : 500); },
  };
}
