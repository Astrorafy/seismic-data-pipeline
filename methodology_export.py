"""Export inspectable project metadata from local data without modifying the warehouse."""

import argparse
from contextlib import closing
from datetime import datetime, timedelta, timezone
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess

from analysis_export import FIELDS
from extract import ROOT, write_json
from pipeline import COVERAGE, OVERLAP, RECONCILE, iso
from validate import validate


def read(path):
    return json.loads(path.read_bytes()) if path.is_file() else None


def identifier(name):
    return '"' + name.replace('"', '""') + '"'


def inquiry(db, site):
    check = db.execute("SELECT through, reconciled FROM refresh WHERE singleton=1").fetchone()
    start = iso(datetime.fromisoformat(check["through"]) - COVERAGE)
    scope = [start, check["through"]]
    columns = [row["name"] for row in db.execute("PRAGMA table_info(current_event_details)")]
    counts = db.execute("SELECT COUNT(*) AS total, " + ", ".join(
        f"COUNT({identifier(name)}) AS {identifier(name)}" for name in columns
    ) + " FROM current_event_details WHERE timestamp BETWEEN ? AND ?", scope).fetchone()
    fields = {name: counts[name] for name in columns}
    selection = " FROM current_event_details WHERE timestamp BETWEEN ? AND ?"
    fields.update({label: db.execute("SELECT COUNT(*)" + selection + f""" AND EXISTS (
        SELECT 1 FROM {table} AS member
        WHERE member.revision_id = current_event_details.revision_id {predicate})""", scope).fetchone()[0]
        for label, table, predicate in (
            ("event_aliases.alias", "event_aliases", "AND member.alias <> current_event_details.id"),
            ("event_contributors.contributor", "event_contributors", ""),
            ("event_product_types.product_type", "event_product_types", ""),
        )})
    relation_names = db.execute("SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') "
                                "AND name NOT LIKE 'sqlite_%' ORDER BY name")
    relations = []
    for name, kind in relation_names:
        quoted = identifier(name)
        cols = [{"name": c["name"], "type": c["type"] or None, "required": bool(c["notnull"]), "pk": c["pk"]}
                for c in db.execute(f"PRAGMA table_info({quoted})")]
        groups = {}
        for fk in db.execute(f"PRAGMA foreign_key_list({quoted})"):
            relation = groups.setdefault(fk["id"], {"target": fk["table"], "from": [], "to": []})
            relation["from"].append(fk["from"])
            relation["to"].append(fk["to"])
        relations.append({"name": name, "kind": kind, "fields": cols, "foreignKeys": list(groups.values()),
                          "rows": db.execute(f"SELECT COUNT(*) FROM {quoted}").fetchone()[0]})
    core = FIELDS[:7]
    ordered = " ORDER BY timestamp DESC, id"
    records = [dict(row) for row in db.execute("SELECT " + ", ".join(core) + selection + ordered, scope)]
    issue = None
    try:
        validate(records)
        if any(row["magnitude"] is None or row["magnitude"] < 2.5 for row in records):
            issue = "One or more values fall below the rolling catalog magnitude floor or are missing."
    except (ValueError, TypeError, KeyError) as exc:
        issue = str(exc)
    sha_failures, archive_count, raw_bytes, gzip_bytes = 0, 0, 0, 0
    for digest, size, compressed in db.execute("SELECT sha256, byte_count, gzip_payload FROM raw_payloads"):
        archive_count += 1
        raw_bytes += size
        gzip_bytes += len(compressed)
        try:
            body = gzip.decompress(compressed)
            sha_failures += len(body) != size or sha256(body).hexdigest() != digest
        except (EOFError, OSError):
            sha_failures += 1
    rolling = read(site / "earthquakes.json")
    analysis = read(site / "analysis/catalog.json")
    expected = [list(row) for row in db.execute("SELECT " + ", ".join(FIELDS) + selection + ordered, scope)]

    def same_bounds(doc):
        return doc is not None and [doc.get("coverage_start"), doc.get("coverage_end")] == scope

    return {"version": db.execute("PRAGMA user_version").fetchone()[0],
            "sqlite": sqlite3.sqlite_version, "total": counts["total"], "fields": fields, "relations": relations,
            "scope": scope, "reconciled": check["reconciled"],
            "observed": [records[-1]["timestamp"], records[0]["timestamp"]] if records else [None, None],
            "refresh": {"coverageDays": COVERAGE.days, "overlapDays": OVERLAP.days, "reconcileDays": RECONCILE.days},
            "reconciliation": {row[0] or "legacy": row[1] for row in db.execute(
                "SELECT csv_match_state, COUNT(*)" + selection + " GROUP BY csv_match_state", scope)},
            "checks": {"integrity": [row[0] for row in db.execute("PRAGMA integrity_check")],
                       "foreignKeyIssues": len(list(db.execute("PRAGMA foreign_key_check"))),
                       "duplicateIds": len(records) - len({row["id"] for row in records}),
                       "validationIssue": issue,
                       "archiveBodies": archive_count, "archiveIssues": sha_failures,
                       "rawBytes": raw_bytes, "archiveBytes": gzip_bytes,
                       "dashboardParity": None if rolling is None else same_bounds(rolling) and rolling.get("events") == records,
                       "analysisParity": None if analysis is None else same_bounds(analysis) and
                       analysis.get("columns") == FIELDS and analysis.get("rows") == expected}}


def datasets(site, daily_database):
    def metadata(path, rows=None, start=None, end=None):
        return {"rows": rows, "bytes": path.stat().st_size if path.exists() else None, "start": start, "end": end}

    result = {}
    for label, path, key in (("dashboard", site / "earthquakes.json", "events"),
                             ("analysis", site / "analysis/catalog.json", "rows")):
        document = read(path)
        result[label] = metadata(path, len(document[key]) if document else None,
                                 document.get("coverage_start") if document else None,
                                 document.get("coverage_end") if document else None)
    if daily_database.is_file():
        with closing(sqlite3.connect(daily_database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            result["daily"] = metadata(daily_database, *db.execute(
                "SELECT COUNT(*), MIN(timestamp), MAX(timestamp) FROM earthquakes").fetchone())
    packages = sorted((site / "event/data").glob("*.json"))
    result["dossiers"] = {"rows": len(packages), "bytes": sum(path.stat().st_size for path in packages)}
    hazards = []
    for path in sorted((site / "hazards/data").glob("*.json")):
        if re.fullmatch(r"[0-9a-f]+", path.stem):
            doc = read(path)
            hazards.append({key: doc[key] for key in ("id", "title", "time", "retrieved")
                            } | {"products": list(doc["coverage"]), "layers": list(doc["layers"])})
    result["hazards"] = hazards
    result["sequences"] = [{"name": doc["main"]["title"], "origin": doc["main"]["time"], "days": doc["days"],
                             "rows": len(doc["events"]), "source": doc["source"]}
                            for path in sorted((site / "lab/data").glob("*.json")) if (doc := read(path))]
    result["static"] = {}
    for name, relative in (("land", "land.json"), ("imagery", "explorer/assets/blue-marble.jpg"),
                           ("plates", "tectonics/assets/plates.json"),
                           ("boundaries", "explorer/assets/plate-boundaries.json"), ("slab", "tectonics/assets/tonga-slab.json")):
        path = site / relative
        doc = read(path) if name in ("plates", "boundaries", "slab") else None
        rows = (sum(value is not None for value in doc["depth_km"]) if name == "slab" else len(doc["features"])) if doc else None
        result["static"][name] = metadata(path, rows)
    return result


def test_evidence():
    import io
    import unittest
    suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"))
    names = []

    def collect(test):
        if isinstance(test, unittest.TestSuite):
            for child in test:
                collect(child)
        else:
            names.append(test.id())
    collect(suite)
    result = unittest.TextTestRunner(stream=io.StringIO()).run(suite)
    python = {"executed": result.testsRun, "failures": len(result.failures), "errors": len(result.errors),
              "skipped": len(result.skipped), "expectedFailures": len(result.expectedFailures),
              "unexpectedSuccesses": len(result.unexpectedSuccesses), "names": names, "ok": result.wasSuccessful()}
    javascript = None
    paths = sorted((ROOT / "tests").glob("*.test.mjs"))
    if paths and shutil.which("node"):
        run = subprocess.run(["node", "--test", "--test-reporter=tap", *map(str, paths)],
                             capture_output=True, text=True, timeout=90, check=False, cwd=ROOT)
        counters = {key: int(value) for key, value in re.findall(
            r"^# (tests|pass|fail|skipped|cancelled|todo) (\d+)\s*$", run.stdout, re.M)}
        if "tests" in counters:
            javascript = {**counters, "ok": run.returncode == 0,
                          "names": re.findall(r"^# Subtest: (.+)$", run.stdout, re.M)}
        else:
            javascript = {"ok": False, "names": [], "unparsed": True}
    return {"python": python, "javascript": javascript, "measuredAt": datetime.now(timezone.utc).isoformat()}


def build(database, site, run_tests=False):
    with closing(sqlite3.connect(database.resolve(strict=True).as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN")
        document = inquiry(db, site)
    document["bytes"] = database.stat().st_size
    document["datasets"] = datasets(site, database.parent / "earthquakes.db")
    document["tests"] = test_evidence() if run_tests else None
    document["measuredAt"] = datetime.now(timezone.utc).isoformat()
    return document


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=ROOT / "data/catalog.db")
    parser.add_argument("--site", type=Path, default=ROOT / "web")
    parser.add_argument("--with-tests", action="store_true")
    args = parser.parse_args()
    result = build(args.database, args.site, args.with_tests)
    write_json(args.site / "methodology/metadata.json", result)
    print(f"Measured {result['total']:,} rolling catalog rows, {len(result['relations'])} relations and {result['checks']['archiveBodies']} archived bodies.")
