"""Derive the homepage activity briefing from the committed Monitor snapshot."""

from datetime import datetime, timedelta
from pathlib import Path
import json

from extract import ROOT, write_json


def activity(snapshot):
    cutoff = datetime.fromisoformat(snapshot["coverage_end"])
    start = max(cutoff - timedelta(hours=24), datetime.fromisoformat(snapshot["coverage_start"]))
    records = [(origin, event) for event in snapshot["events"]
               if start <= (origin := datetime.fromisoformat(event["timestamp"])) <= cutoff]
    records.sort(key=lambda pair: (-pair[0].timestamp(), pair[1]["id"]))
    return {"schema_version": 1, "source": snapshot["source"],
            "coverage_end": snapshot["coverage_end"], "window_start": start.isoformat(),
            "minimum_magnitude": snapshot["minimum_magnitude"], "event_count": len(records),
            "events": [event for _, event in records[:5]]}


def export_activity(snapshot, directory):
    write_json(directory / "activity.json", activity(snapshot))


if __name__ == "__main__":
    snapshot_path = ROOT / "web/earthquakes.json"
    export_activity(json.loads(snapshot_path.read_bytes()), snapshot_path.parent)
