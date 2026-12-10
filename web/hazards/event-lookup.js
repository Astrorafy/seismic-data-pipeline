import {eventDataFilename} from "../event-link.js";

const endpoint = "https://earthquake.usgs.gov/fdsnws/event/1/query";

export async function verifyEventId(id, request = fetch) {
  if (!eventDataFilename(id)) return {state:"invalid"};
  const url = new URL(endpoint);
  url.search = new URLSearchParams({format:"geojson", eventid:id, nodata:"404"});
  try {
    const response = await request(url, {signal:AbortSignal.timeout(6500)});
    if (response.status === 404 || response.status === 204) return {state:"not-found"};
    if (!response.ok) return {state:"unverified"};
    const record = await response.json();
    const aliases = typeof record.properties?.ids === "string" ? record.properties.ids.split(",") : [];
    if (record.type !== "Feature" || !eventDataFilename(record.id ?? "") ||
        ![record.id, ...aliases].includes(id) || record.properties?.type !== "earthquake") {
      return {state:"unverified"};
    }
    return {state:"verified", id:record.id, title:record.properties.title};
  } catch {
    return {state:"unverified"};
  }
}
