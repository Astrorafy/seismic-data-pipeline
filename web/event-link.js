export function investigationUrl(id) {
  const url = new URL("./event/", import.meta.url);
  url.searchParams.set("id", id);
  return url.href;
}

export function eventDataFilename(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
  return Array.from(id, character => character.charCodeAt(0).toString(16)).join("") + ".json";
}

let coverage;
export function loadCoverage() {
  coverage ??= fetch(new URL("./coverage.json", import.meta.url), {signal: AbortSignal.timeout(6000)})
    .then(response => response.ok ? response.json() : null)
    .catch(() => null);
  return coverage;
}
