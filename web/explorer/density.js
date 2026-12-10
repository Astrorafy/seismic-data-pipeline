import {BANDWIDTH, heatChannels} from "./layers.js";

const RAD = Math.PI / 180;

export function heatRaster(cells, wrapLongitude = false) {
  const columns = 180;
  const rows = 90;
  const values = new Float32Array(columns * rows);
  const latitudes = Array.from({length: rows}, (_, row) => (89 - row * 2) * RAD);
  const cosLatitudes = latitudes.map(Math.cos);
  const cosOffsets = Array.from({length: columns}, (_, index) => Math.cos(index * 2 * RAD));
  const sigma = BANDWIDTH * RAD;
  const cutoff = Math.cos(sigma * 3);
  for (const {lat, lng, count} of cells) {
    const rowCenter = (89 - lat) / 2;
    const columnCenter = (lng + 179) / 2;
    const angle = lat * RAD;
    for (let row = Math.max(0, rowCenter - 4); row <= Math.min(rows - 1, rowCenter + 4); row++) {
      const base = Math.sin(angle) * Math.sin(latitudes[row]);
      const longitudeScale = Math.cos(angle) * cosLatitudes[row];
      for (let column = 0; column < columns; column++) {
        const cosine = base + longitudeScale * cosOffsets[Math.abs(column - columnCenter)];
        if (cosine >= cutoff) {
          const distance = Math.acos(Math.min(1, cosine));
          values[row * columns + column] += count * Math.exp(-.5 * (distance / sigma) ** 2);
        }
      }
    }
  }

  const canvas = document.createElement("canvas");
  const padding = wrapLongitude ? 1 : 0;
  canvas.width = columns + 2 * padding;
  canvas.height = rows;
  const context = canvas.getContext("2d");
  const pixels = context.createImageData(canvas.width, rows);
  const peak = Math.max(0, ...values) || 1;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < canvas.width; column++) {
      const sourceColumn = (column - padding + columns) % columns;
      const [r, g, b, alpha] = heatChannels(values[row * columns + sourceColumn] / peak);
      pixels.data.set([r, g, b, alpha * 255], (row * canvas.width + column) * 4);
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}
