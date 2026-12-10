"""Fetch and normalize versioned USGS impact products into static, per-event files."""

import argparse
import csv
import hashlib
import io
import json
import math
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode, urlsplit

from event_export import event_filename
from extract import ROOT, USGS, write_json

PRODUCTS = ("shakemap", "dyfi", "losspager", "ground-failure", "tsunami")
MAX_BYTES = 4_000_000


def number(value):
    if isinstance(value, bool):
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def official(url):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc != "earthquake.usgs.gov":
        raise ValueError("Expected an official USGS earthquake product URL")
    return url


def request(url):
    official(url)
    for attempt in range(3):
        try:
            return subprocess.check_output(
                ["curl", "-4", "--fail", "--silent", "--show-error", "--connect-timeout", "8",
                 "--max-time", "22", "--max-filesize", str(MAX_BYTES), url], timeout=25)
        except subprocess.SubprocessError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def preferred(products):
    return max((item for item in products if item.get("status") == "UPDATE"),
               key=lambda item: (item.get("preferredWeight", 0), item.get("updateTime", 0)), default=None)


def grid(data, key):
    domain = data["domain"]
    if not any(ref["coordinates"] == ["x", "y"] and ref["system"]["id"].endswith("/CRS84")
               for ref in domain["referencing"]):
        raise ValueError("Unsupported grid CRS")
    shape = data["ranges"][key]
    if shape["axisNames"] != ["y", "x"]:
        raise ValueError("Unsupported grid axes")
    axes = [[float(axis["start"]), float(axis["stop"]), axis["num"]] for axis in
            (domain["axes"]["x"], domain["axes"]["y"])]
    if any(not isinstance(n, int) or n < 2 or not (math.isfinite(a) and math.isfinite(b) and a != b)
           for a, b, n in axes):
        raise ValueError("Invalid grid axes")
    nx, ny = axes[0][2], axes[1][2]
    if shape["shape"] != [ny, nx] or nx * ny != len(shape["values"]):
        raise ValueError("Invalid grid shape")
    if abs(axes[0][1] - axes[0][0]) > 360 or any(abs(a) > 90 for a in axes[1][:2]):
        raise ValueError("Invalid geographic extent")
    unit = data["parameters"][key].get("unit", {}).get("symbol", {}).get("value")
    if key != "MMI" and unit != {"PGA": "ln(g)", "PGV": "ln(cm/s)"}[key]:
        raise ValueError(f"Unsupported {key} units")
    values = []
    for raw in shape["values"]:
        v = number(raw)
        if v is not None and key != "MMI":
            v = math.exp(v) * (100 if key == "PGA" else 1)
        values.append(None if v is None else float(f"{v:.5g}"))
    return {"axes": axes, "values": values, "units": {"MMI": "MMI", "PGA": "%g", "PGV": "cm/s"}[key]}


def communities(body):
    lines = body.decode("utf-8-sig").splitlines()
    if not lines or not lines[0].startswith("# Columns: Geocoded box,CDI,No. of responses,Hypocentral distance,Latitude,Longitude,Suspect?"):
        raise ValueError("Unsupported DYFI community table")
    cells = []
    for row in csv.reader(lines[1:]):
        if len(row) < 7:
            continue
        cdi, responses, lat, lon = [number(row[i]) for i in (1, 2, 4, 5)]
        if (None not in (cdi, responses, lat, lon) and 0 <= cdi <= 12 and responses >= 1
                and -90 <= lat <= 90 and -180 <= lon <= 180 and row[6].strip() in ("0", "1")):
            cells.append({"name": row[8] if len(row) > 8 and row[8] else row[0],
                          "cdi": cdi, "responses": int(responses), "lat": lat, "lon": lon, "suspect": row[6].strip() == "1"})
    return cells


def distributions(doc):
    result = {}
    for key in ("fatality", "economic"):
        group = doc.get(key, {})
        expected = "fatalities" if key == "fatality" else "usd"
        bins = group.get("bins", [])
        if str(group.get("units", "")).lower() != expected or not bins:
            continue
        rows = [{field: number(item.get(field)) for field in ("min", "max", "probability")} for item in bins]
        if (all(None not in row.values() and 0 <= row["min"] < row["max"] and 0 <= row["probability"] <= 1 for row in rows)
                and all(a["max"] == b["min"] for a, b in zip(rows, rows[1:]))
                and math.isclose(sum(row["probability"] for row in rows), 1, abs_tol=.005)):
            result[key] = {"level": group.get("level"), "bins": rows}
    return result


def png(body):
    if not body.startswith(bytes.fromhex("89504e470d0a1a0a")):
        raise ValueError("Invalid Ground Failure PNG")
    return body


def write_blob(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        try:
            handle.write(body)
            handle.close()
            temporary.replace(path)
        finally:
            handle.close()
            temporary.unlink(missing_ok=True)


def write_index(directory):
    events = []
    for path in directory.glob("*.json"):
        if not path.stem or any(char not in "0123456789abcdef" for char in path.stem):
            continue
        doc = json.loads(path.read_bytes())
        if isinstance(doc, dict) and {"id", "title", "time"} <= doc.keys():
            events.append({key: doc[key] for key in ("id", "title", "time")})
    write_json(directory / "index.json", sorted(events, key=lambda event: event["time"] or 0, reverse=True))


class Ingestion:
    def __init__(self, raw, output, fetch=request):
        self.raw, self.output, self.fetch = raw, output, fetch

    def read(self, url, cache=True):
        key = hashlib.sha256(url.encode()).hexdigest()
        path = self.raw / (key + ".json")
        if cache and path.exists():
            body = (self.raw / json.loads(path.read_bytes())["sha256"]).read_bytes()
        else:
            body = self.fetch(official(url))
            if not body or len(body) > MAX_BYTES:
                raise ValueError("Empty or oversized USGS response")
            self.raw.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256(body).hexdigest()
            stored = self.raw / digest
            if not stored.exists():
                write_blob(stored, body)
            if cache and key != digest:
                write_json(path, {"url": url, "sha256": digest})
        return body, {"url": url, "sha256": hashlib.sha256(body).hexdigest()}

    def event(self, event_id):
        filename = event_filename(event_id)
        path = self.output / filename
        previous = json.loads(path.read_bytes()) if path.exists() else None
        url = f"{USGS}/fdsnws/event/1/query?{urlencode({'format': 'geojson', 'eventid': event_id})}"
        body, source = self.read(url, cache=False)
        event = json.loads(body)
        p = event["properties"]
        aliases = p.get("ids", "").strip(",").split(",")
        if event.get("type") != "Feature" or event_id not in [event["id"], *aliases]:
            raise ValueError("USGS returned a different event")
        lon, lat, _ = event["geometry"]["coordinates"]
        selected = {key: preferred(p.get("products", {}).get(key, [])) for key in PRODUCTS}
        coverage = {}
        output = {"id": event_id, "canonicalId": event["id"], "retrieved": datetime.now(timezone.utc).isoformat(),
                  "source": source, "lat": lat, "lon": lon, "coverage": coverage,
                  **{name: p.get(name) for name in ("title", "mag", "time", "felt", "cdi", "mmi", "alert", "tsunami")}}

        def asset(kind, name, parser=None):
            product = selected[kind]
            file = product["contents"].get(name) if product and name else None
            if not file or not file.get("url"):
                return None
            url = official(file["url"])
            if parser is None:
                return url
            if (file.get("length") or 0) > MAX_BYTES:
                coverage[kind]["issues"].append(f"{name} exceeds the ingestion cap")
                return None
            try:
                blob, provenance = self.read(url)
                value = parser(blob)
                coverage[kind]["files"][name] = provenance
                return value
            except (ValueError, KeyError, TypeError, OverflowError, csv.Error, subprocess.SubprocessError) as exc:
                coverage[kind]["issues"].append(f"{name} could not be ingested ({type(exc).__name__})")
                return None

        for key, product in selected.items():
            if product:
                coverage[key] = {**{k: product.get(k) for k in ("id", "source", "updateTime", "code")},
                                 "issues": [], "files": {}}

        output["layers"] = {}
        for key in ("MMI", "PGA", "PGV"):
            value = asset("shakemap", f"download/coverage_{key.lower()}_low_res.covjson",
                          lambda body: grid(json.loads(body), key))
            if value:
                name = filename[:-5] + "-" + key.lower() + "-" + hashlib.sha256(
                    json.dumps(value, separators=(",", ":")).encode()).hexdigest()[:16] + ".json"
                layer = self.output / name
                if not layer.exists():
                    write_json(layer, value)
                output["layers"][key] = name
        cells = asset("dyfi", "cdi_geo.txt", communities)
        if cells is not None:
            name = filename[:-5] + "-dyfi-" + hashlib.sha256(
                json.dumps(cells, separators=(",", ":")).encode()).hexdigest()[:16] + ".json"
            write_json(self.output / name, cells)
            output["communities"] = name
        output["pager"] = asset("losspager", "json/alerts.json", lambda body: distributions(json.loads(body)))
        output["pagerReport"] = asset("losspager", "onepager.pdf")
        output["pagerAlert"] = selected["losspager"]["properties"].get("alertlevel") if selected["losspager"] else None
        ground = asset("ground-failure", "info.json", json.loads)
        output["hazards"] = {}
        if ground:
            output["pointSource"] = ground.get("Summary", {}).get("point_source")
            for key in ("Landslides", "Liquefaction"):
                model = next((m for m in ground.get(key, []) if m.get("preferred") is True), None)
                if model:
                    output["hazards"][key] = {k: model.get(k) for k in ("id", "title", "units", "longref", "extent", "hazard_alert")}
                    info = output["hazards"][key]
                    info["image"] = asset("ground-failure", model.get("overlay"))
                    image = asset("ground-failure", model.get("overlay"), png)
                    if image:
                        name = hashlib.sha256(image).hexdigest() + ".png"
                        if not (self.output / name).exists():
                            write_blob(self.output / name, image)
                        info["local"] = name
        if previous and any(record["issues"] for record in coverage.values()):
            raise ValueError(f"Incomplete refresh for {event_id}; retained last usable manifest")
        write_json(path, output)
        return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("events", nargs="+")
    parser.add_argument("--raw", type=Path, default=ROOT / "data/raw/hazards")
    parser.add_argument("--output", type=Path, default=ROOT / "web/hazards/data")
    args = parser.parse_args()
    failed = False
    for event_id in dict.fromkeys(args.events):
        try:
            event = Ingestion(args.raw, args.output).event(event_id)
            print(event_id, list(event["layers"]), list(event["coverage"]))
            for record in event["coverage"].values():
                for issue in record["issues"]:
                    print(" ", issue)
        except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as exc:
            failed = True
            print(f"{event_id}: {exc}")
    if args.output.exists():
        write_index(args.output)
    raise SystemExit(int(failed))
