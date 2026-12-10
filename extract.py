"""USGS extraction with bounded retries and IPv4 by default."""

import argparse
import csv
import io
import json
import shutil
import subprocess
import time
from pathlib import Path
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent
USGS = "https://earthquake.usgs.gov"
FEED = USGS + "/earthquakes/feed/v1.0/summary/all_day.geojson"
DAILY_CSV = USGS + "/earthquakes/feed/v1.0/summary/all_day.csv"
CSV_FIELDS = frozenset("""
    time latitude longitude depth mag magType nst gap dmin rms net id updated place type
    horizontalError depthError magError magNst status locationSource magSource
""".split())


@dataclass(frozen=True)
class SourceResponse:
    format: str
    url: str
    retrieved_at: str
    body: bytes
    data: dict | list

    @property
    def row_count(self):
        return len(self.data["features"] if self.format == "geojson" else self.data)


def parse_geojson(body):
    payload = json.loads(body)
    if (not isinstance(payload, dict) or payload.get("type") != "FeatureCollection"
            or not isinstance(payload.get("features"), list)
            or payload.get("metadata", {}).get("count") != len(payload["features"])):
        raise ValueError("Incomplete USGS FeatureCollection")
    return payload


def parse_csv(body):
    reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig"), newline=""), strict=True)
    fields = reader.fieldnames or []
    if not CSV_FIELDS.issubset(fields) or len(fields) != len(set(fields)):
        raise ValueError("Invalid USGS CSV header")
    rows = list(reader)
    if any(None in row or None in row.values() for row in rows):
        raise ValueError("Invalid USGS CSV row width")
    return rows


def fetch(url, ipv4=True):
    return fetch_response(url, "geojson", ipv4).data


def fetch_response(url, format_name, ipv4=True):
    curl = shutil.which("curl.exe") or shutil.which("curl")
    if not curl:
        raise RuntimeError("Install curl and add it to PATH.")
    command = [curl, "--fail", "--silent", "--show-error",
               "--connect-timeout", "8", "--max-time", "25", url]
    if ipv4:
        command.insert(1, "-4")
    for attempt in range(3):
        try:
            body = subprocess.check_output(command, timeout=30)
            retrieved = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
            parser = parse_geojson if format_name == "geojson" else parse_csv
            return SourceResponse(format_name, url, retrieved, body, parser(body))
        except (subprocess.SubprocessError, ValueError, AttributeError, csv.Error):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def catalog(start, end, ipv4=True):
    scope = {
        "starttime": start.strftime("%Y-%m-%dT%H:%M:%S"), "endtime": end.strftime("%Y-%m-%dT%H:%M:%S"),
        "minmagnitude": 2.5, "eventtype": "earthquake", "orderby": "time-asc",
    }
    return tuple(
        fetch_response(f"{USGS}/fdsnws/event/1/query?{urlencode({'format': kind, **scope})}", kind, ipv4)
        for kind in ("geojson", "csv")
    )


def daily_sources(ipv4=True):
    return fetch_response(FEED, "geojson", ipv4), fetch_response(DAILY_CSV, "csv", ipv4)


def write_json(path, value):
    """Replace a JSON file only after serialization and writing succeed."""
    from tempfile import NamedTemporaryFile

    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                            delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(value, handle, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            handle.close()
            temporary.replace(path)
        finally:
            handle.close()
            temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Save the USGS past-day feed.")
    parser.add_argument("--allow-ipv6", action="store_true")
    args = parser.parse_args()
    raw = fetch(FEED, not args.allow_ipv6)
    write_json(ROOT / "data/raw/earthquakes.json", raw)
    print(f"Saved {len(raw['features'])} USGS events.")
