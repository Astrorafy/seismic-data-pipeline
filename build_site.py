"""Assemble and validate the complete static Observatory outside the source tree."""

import argparse
import json
from pathlib import Path
import shutil

from event_export import event_filename
from extract import ROOT, write_json
from hazard_ingest import Ingestion, write_index
from home_export import activity
from lab_export import CASES, export as export_lab
from methodology_export import build as evidence
import subprocess
import sys

HAZARD_EVENTS = ("ci38457511", "us6000qw60", "us6000u18k", "us6000uee5")
GENERATED = {"earthquakes.json", "activity.json", "analysis/catalog.json", "event/data", "hazards/data",
             "lab/data", "methodology/metadata.json", "coverage.json"}


def read(path):
    return json.loads(path.read_bytes())


def prepare_site(output):
    source = ROOT / "web"
    if output.exists() and any(output.iterdir()):
        raise ValueError("Use an empty staging directory")

    def ignore(parent, names):
        rel = Path(parent).relative_to(source)
        return [name for name in names if (rel / name).as_posix() in GENERATED]

    shutil.copytree(source, output, dirs_exist_ok=True, ignore=ignore)


def coverage(site):
    """Describe package availability without sending event payloads to the browser."""
    investigations = [bytes.fromhex(path.stem).decode("ascii")
                      for path in sorted((site / "event/data").glob("*.json"))]
    exported = read(site / "hazards/data/index.json")
    write_json(site / "coverage.json", {"investigations": investigations,
                                      "hazards": [event["id"] for event in exported]})


def verify(site, featured=HAZARD_EVENTS, sequences=CASES):
    evidence_doc = read(site / "methodology/metadata.json")
    checks = evidence_doc["checks"]
    if (checks["integrity"] != ["ok"] or checks["foreignKeyIssues"] or checks["duplicateIds"]
        or checks["validationIssue"] or checks["archiveIssues"]
        or checks["dashboardParity"] is not True or checks["analysisParity"] is not True):
        raise ValueError("Static evidence failed warehouse or export checks")
    tests = evidence_doc.get("tests")
    if not tests or not tests["python"]["ok"] or not (tests.get("javascript") or {}).get("ok"):
        raise ValueError("Both automated test suites must pass")
    index = read(site / "coverage.json")
    dossiers = set(index["investigations"])
    snapshot = read(site / "earthquakes.json")
    if read(site / "activity.json") != activity(snapshot):
        raise ValueError("Homepage activity briefing does not match the Monitor snapshot")
    current = snapshot["events"]
    if not current or any(event["id"] not in dossiers for event in current):
        raise ValueError("Rolling catalog event missing its investigation dossier")
    for event_id in featured:
        root = site / "hazards/data"
        doc = read(root / event_filename(event_id))
        if doc["id"] != event_id or event_id not in index["hazards"] or "MMI" not in doc["layers"]:
            raise ValueError(f"Incomplete featured hazards package: {event_id}")
        assets = [*doc["layers"].values(), doc.get("communities"),
                  *(data.get("local") for data in doc["hazards"].values())]
        for file in (file for file in assets if file):
            if Path(file).name != file or not (root / file).is_file():
                raise ValueError(f"Missing or invalid asset: {file}")
    for case in sequences:
        if not read(site / "lab/data" / f"{case}.json")["events"]:
            raise ValueError(f"Empty historical sequence: {case}")
    print(f"Verified {len(current):,} catalog rows, {len(dossiers):,} dossiers, "
          f"{len(featured)} hazards packages and {len(sequences)} historical windows.")


def build(site, data):
    prepare_site(site)
    subprocess.run([sys.executable, str(ROOT / "pipeline.py"), "--data-dir", str(data), "--output",
                    str(site / "earthquakes.json")], check=True)
    hazards = Ingestion(data / "raw/hazards", site / "hazards/data")
    for event_id in HAZARD_EVENTS:
        hazards.event(event_id)
    write_index(site / "hazards/data")
    export_lab(site / "lab/data")
    write_json(site / "methodology/metadata.json", evidence(data / "catalog.db", site, run_tests=True))
    coverage(site)
    verify(site)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--data-dir", type=Path, required=True)
    args = parser.parse_args()
    build(args.site.resolve(), args.data_dir.resolve())
