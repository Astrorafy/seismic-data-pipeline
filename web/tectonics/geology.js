const RAD = Math.PI / 180;
export const EARTH_RADIUS_KM = 6371.0088;
export const TONGA = {a: {lat: -20.8, lon: -172}, b: {lat: -20.8, lon: 177}, width: 320};
export const wrapLongitude = value => ((value + 180) % 360 + 360) % 360 - 180;
export const unwrapLongitude = (value, center) => center + wrapLongitude(value - center);
const clamp = value => Math.max(-1, Math.min(1, value));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const vector = ({lat, lon}) => [Math.cos(lat*RAD)*Math.cos(lon*RAD), Math.cos(lat*RAD)*Math.sin(lon*RAD), Math.sin(lat*RAD)];

export function transect(a, b) {
  if (![a?.lat,a?.lon,b?.lat,b?.lon].every(Number.isFinite)
    || Math.abs(a.lat) > 90 || Math.abs(b.lat) > 90 || Math.abs(a.lon) > 180 || Math.abs(b.lon) > 180) return null;
  const start = vector(a), end = vector(b);
  const raw = cross(start, end);
  const scale = Math.hypot(...raw);
  const angle = Math.atan2(scale, dot(start, end));
  if (angle * EARTH_RADIUS_KM < 1 || angle > 170 * RAD) return null;
  const normal = raw.map(value => value / scale);
  const tangent = cross(normal, start);
  const length = angle * EARTH_RADIUS_KM;
  return {
    length,
    project(position) {
      const point = vector(position);
      return {along: Math.atan2(dot(point, tangent), dot(point, start)) * EARTH_RADIUS_KM,
        across: Math.asin(clamp(dot(point, normal))) * EARTH_RADIUS_KM};
    },
    point(distance, offset = 0) {
      const at = distance / EARTH_RADIUS_KM, away = offset / EARTH_RADIUS_KM;
      const p = start.map((value, index) => (value * Math.cos(at) + tangent[index] * Math.sin(at)) * Math.cos(away)
        + normal[index] * Math.sin(away));
      return {lat: Math.asin(clamp(p[2])) / RAD, lon: wrapLongitude(Math.atan2(p[1], p[0]) / RAD)};
    },
  };
}

export function corridorEvents(events, section, width) {
  return events.flatMap(event => {
    const projection = section.project({lat: event.latitude, lon: event.longitude});
    return projection.along >= -1e-7 && projection.along <= section.length + 1e-7
      && Math.abs(projection.across) <= width / 2
      ? [{...event, distance: Math.max(0, Math.min(section.length, projection.along)), offset: projection.across}] : [];
  });
}

export function slabDepth(grid, position) {
  const x = (unwrapLongitude(position.lon, grid.west + (grid.columns - 1) * grid.step / 2) - grid.west) / grid.step;
  const y = (position.lat - grid.south) / grid.step;
  const i = Math.floor(x), j = Math.floor(y);
  if (i < 0 || j < 0 || i + 1 >= grid.columns || j + 1 >= grid.rows) return null;
  const base = j * grid.columns + i;
  const values = [base, base+1, base+grid.columns, base+grid.columns+1].map(index => grid.depth_km[index]);
  if (!values.every(Number.isFinite)) return null;
  const dx = x-i, dy = y-j;
  return values[0]*(1-dx)*(1-dy) + values[1]*dx*(1-dy) + values[2]*(1-dx)*dy + values[3]*dx*dy;
}

export function slabProfile(grid, section) {
  const intervals = Math.max(1, Math.ceil(section.length / 10));
  return Array.from({length: intervals + 1}, (_, index) => {
    const distance = section.length * index / intervals;
    return {distance, depth: slabDepth(grid, section.point(distance))};
  });
}

function insideRing(ring, lon, lat) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x1, y1] = ring[index], [x2, y2] = ring[previous];
    if ((y1 > lat) !== (y2 > lat) && lon < (x2-x1)*(lat-y1)/(y2-y1)+x1) inside = !inside;
  }
  return inside;
}

function containsPolygon(rings, lon, lat) {
  return insideRing(rings[0], lon, lat) && !rings.slice(1).some(ring => insideRing(ring, lon, lat));
}

export function plateContains(plate, longitude, latitude) {
  const lon = wrapLongitude(longitude);
  return plate.polygons.some(polygon => containsPolygon(polygon, lon, latitude));
}

export function preparePlates(collection) {
  const grouped = new Map();
  for (const {geometry, properties} of collection.features) {
    const plate = grouped.get(properties.Code) ?? {id: properties.Code, name: properties.PlateName, polygons: []};
    plate.polygons.push(...(geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates));
    grouped.set(plate.id, plate);
  }
  return [...grouped.values()].sort((a,b) => a.name.localeCompare(b.name));
}

export function plateLabel(plate, center) {
  const options = [];
  for (const polygon of plate.polygons) {
    const ring = polygon[0];
    const x = ring.map(point => point[0]), y = ring.map(point => point[1]);
    const left = Math.min(...x), right = Math.max(...x), bottom = Math.min(...y), top = Math.max(...y);
    const middle = (left+right)/2;
    const candidates = [[middle,(top+bottom)/2]];
    for(let i=1;i<=5;i++) for(let j=1;j<=5;j++) candidates.push([left + (right-left)*i/6, bottom+(top-bottom)*j/6]);
    const candidate = candidates.find(([lon,lat]) => containsPolygon(polygon, lon, lat));
    if (candidate) options.push({lon: unwrapLongitude(candidate[0],center), lat:candidate[1], area:(right-left)*(top-bottom)});
  }
  return options.sort((a,b) => b.area-a.area);
}

export const depthBands = [
  {label:"<70 km", color:"#F0E7CE"}, {label:"70–<300 km",color:"#B3C96B"}, {label:"≥300 km",color:"#B7794B"},
];
export const depthColor = value => depthBands[value < 70 ? 0 : value < 300 ? 1 : 2].color;
