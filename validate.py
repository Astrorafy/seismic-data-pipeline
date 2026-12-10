"""Validate event batches before any warehouse changes."""

import json
import math
import re
from datetime import datetime, timedelta
from extract import ROOT


def finite(value):
    return type(value) in (float, int) and math.isfinite(value)


def validate_event_id(event_id):
    if not isinstance(event_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", event_id):
        raise ValueError(f"Invalid event ID: {event_id!r}")


def validate(records):
    seen = set()
    missing_magnitudes = 0
    for record in records:
        event_id = record["id"]
        validate_event_id(event_id)
        if event_id in seen:
            raise ValueError(f"Duplicate event ID: {event_id}")
        seen.add(event_id)
        for key, minimum, maximum in (("latitude", -90, 90), ("longitude", -180, 180)):
            if not finite(record[key]) or not minimum <= record[key] <= maximum:
                raise ValueError(f"Invalid {key} for {event_id}")
        if not finite(record["depth_km"]):
            raise ValueError(f"Invalid depth for {event_id}")
        magnitude = record["magnitude"]
        if magnitude is None:
            missing_magnitudes += 1
        elif not finite(magnitude):
            raise ValueError(f"Invalid magnitude for {event_id}")
        if not record["timestamp"] or datetime.fromisoformat(record["timestamp"]).utcoffset() != timedelta(0):
            raise ValueError(f"Timestamp must be UTC for {event_id}")
        if record["location"] is not None and not isinstance(record["location"], str):
            raise ValueError(f"Invalid location for {event_id}")
    return {"records": len(records), "missing_magnitudes": missing_magnitudes}


if __name__ == "__main__":
    records = json.loads((ROOT / "data/processed/earthquakes.json").read_text(encoding="utf-8"))
    print(f"Data quality check passed: {validate(records)}")
