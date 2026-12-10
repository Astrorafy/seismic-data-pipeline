"""Normalize USGS GeoJSON into the SQLite event schema."""

import json
from datetime import datetime, timezone
from extract import ROOT, write_json


def transform(payload):
    records = []
    for feature in payload["features"]:
        properties = feature["properties"]
        geometry = feature["geometry"]
        if geometry["type"] != "Point":
            raise ValueError("Expected Point geometry")
        longitude, latitude, depth = geometry["coordinates"]
        records.append({
            "id": feature["id"],
            "location": properties["place"],
            "magnitude": properties["mag"],
            "longitude": longitude,
            "latitude": latitude,
            "depth_km": depth,
            "timestamp": datetime.fromtimestamp(
                properties["time"] / 1000, tz=timezone.utc
            ).isoformat(timespec="milliseconds"),
        })
    return records


if __name__ == "__main__":
    records = transform(json.loads((ROOT / "data/raw/earthquakes.json").read_text(encoding="utf-8")))
    write_json(ROOT / "data/processed/earthquakes.json", records)
    print(f"Transformed {len(records)} events.")
