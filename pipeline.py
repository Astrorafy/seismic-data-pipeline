"""Run date-window refreshes and export a browser-ready USGS snapshot."""

import argparse
import logging
import sqlite3
from contextlib import closing
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from analysis_export import export_analysis

from extract import ROOT, catalog, daily_sources, write_json
from event_export import export_event_details
from home_export import export_activity
from load import initialize, upsert
from science import normalize_window
from science_store import initialize_science, record_run, save_window
from validate import validate

COVERAGE = timedelta(days=90)
OVERLAP = timedelta(days=7)
RECONCILE = timedelta(days=7)


def iso(value):
    return value.isoformat(timespec="milliseconds")


def collect(start, end, query):
    windows = []
    records = []
    cursor = start
    while cursor < end:
        stop = min(cursor + OVERLAP, end)
        geojson, csv = query(cursor, stop)
        if max(geojson.row_count, csv.row_count) >= 20000:
            raise ValueError("USGS result limit reached. Reduce the query window.")
        window = normalize_window(geojson, csv, cursor, stop)
        batch = [event["core"] for event in window.events]
        if any(not iso(cursor) <= row["timestamp"] <= iso(stop)
               or row["magnitude"] is None or row["magnitude"] < 2.5
               for row in batch):
            raise ValueError("USGS response outside catalog query scope")
        # USGS time bounds are inclusive. Assign boundary events to the next window.
        owned = [item for item in window.events if item["core"]["timestamp"] < iso(stop) or stop == end]
        windows.append(replace(window, events=owned))
        records.extend(item["core"] for item in owned)
        cursor = stop
    logging.info("Catalog quality: %s", validate(records))
    return windows, records


def refresh(data, snapshot, now, query):
    now = now.astimezone(timezone.utc).replace(microsecond=0)
    coverage_start = now - COVERAGE
    data.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(data / "catalog.db", timeout=30)) as connection:
        connection.row_factory = sqlite3.Row
        with connection:
            initialize(connection)
            initialize_science(connection)
            connection.execute("""
                CREATE TABLE IF NOT EXISTS refresh (
                    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                    through TEXT NOT NULL, reconciled TEXT NOT NULL
                )
            """)
        previous = connection.execute("SELECT * FROM refresh WHERE singleton=1").fetchone()
        expanded = connection.execute(
            "SELECT 1 FROM ingestion_runs WHERE mode='catalog' LIMIT 1"
        ).fetchone() is not None
        if previous and expanded and datetime.fromisoformat(previous["through"]) >= now:
            export_latest(connection, snapshot)
            return
        if previous and datetime.fromisoformat(previous["through"]) > now:
            raise ValueError("Refresh time precedes the current catalog snapshot")
        rebuild = (not expanded or previous is None
                   or now - datetime.fromisoformat(previous["reconciled"]) >= RECONCILE)
        query_start = coverage_start if rebuild else max(
            coverage_start, datetime.fromisoformat(previous["through"]) - OVERLAP
        )
        logging.info("Querying USGS from %s through %s", query_start, now)
        windows, records = collect(query_start, now, query)
        with connection:
            connection.execute("BEGIN IMMEDIATE")
            latest = connection.execute("SELECT * FROM refresh WHERE singleton=1").fetchone()
            latest_expanded = connection.execute(
                "SELECT 1 FROM ingestion_runs WHERE mode='catalog' LIMIT 1"
            ).fetchone() is not None
            if latest != previous or latest_expanded != expanded:
                raise RuntimeError("Catalog changed during fetch. Retry the refresh.")
            run = record_run(connection, "catalog", iso(now))
            for window in windows:
                save_window(connection, run, window)
            connection.execute("DELETE FROM earthquakes WHERE timestamp >= ? OR timestamp < ?",
                               (iso(query_start), iso(coverage_start)))
            upsert(connection, records)
            connection.execute("INSERT OR REPLACE INTO refresh VALUES (1, ?, ?)",
                               (iso(now), iso(now) if rebuild else previous["reconciled"]))
            write_json(data / "raw/catalog.json", [window.geojson.data for window in windows])
            write_json(data / "processed/catalog.json", records)
        export_latest(connection, snapshot)


def export_latest(connection, snapshot):
    # Serialize publication with database writers and always export the latest commit.
    with connection:
        connection.execute("BEGIN IMMEDIATE")
        through = connection.execute("SELECT through FROM refresh WHERE singleton=1").fetchone()[0]
        export(connection, snapshot, through)


def export(connection, snapshot, through):
    start = datetime.fromisoformat(through) - COVERAGE
    rows = connection.execute("""
        SELECT id, location, magnitude, longitude, latitude, depth_km, timestamp
        FROM earthquakes WHERE timestamp >= ? AND timestamp <= ?
        ORDER BY timestamp DESC, id
    """, (iso(start), through))
    records = [dict(row) for row in rows]
    export_event_details(connection, snapshot.parent / "event/data")
    export_analysis(connection, snapshot.parent / "analysis/catalog.json", iso(start), through)
    document = {
        "schema_version": 1,
        "source": "USGS Earthquake Catalog",
        "coverage_start": iso(start),
        "coverage_end": through,
        "minimum_magnitude": 2.5,
        "events": records,
    }
    export_activity(document, snapshot.parent)
    write_json(snapshot, document)
    logging.info("Exported %d events to %s", len(records), snapshot)
    print(f"Exported {len(records):,} USGS earthquakes to {snapshot}")


def daily(data, ipv4):
    geojson, csv = daily_sources(ipv4)
    window = normalize_window(geojson, csv)
    records = [item["core"] for item in window.events]
    logging.info("Daily quality: %s", validate(records))
    data.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(data / "earthquakes.db", timeout=30)) as connection:
        initialize(connection)
        initialize_science(connection)
        with connection:
            connection.execute("BEGIN IMMEDIATE")
            run = record_run(connection, "daily", geojson.retrieved_at)
            save_window(connection, run, window)
            upsert(connection, records)
            write_json(data / "raw/earthquakes.json", geojson.data)
            write_json(data / "processed/earthquakes.json", records)
            total = connection.execute("SELECT COUNT(*) FROM earthquakes").fetchone()[0]
    print(f"Daily SQLite total: {total:,}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--daily", action="store_true", help="Run the original past-day ETL.")
    parser.add_argument("--allow-ipv6", action="store_true")
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data")
    parser.add_argument("--output", type=Path, default=ROOT / "web/earthquakes.json")
    args = parser.parse_args()
    logs = args.data_dir / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(filename=logs / "pipeline.log", level=logging.INFO,
                        format="%(asctime)s | %(levelname)s | %(message)s")
    logging.info("Pipeline started")
    try:
        if args.daily:
            daily(args.data_dir, not args.allow_ipv6)
        else:
            refresh(args.data_dir, args.output, datetime.now(timezone.utc),
                    lambda start, end: catalog(start, end, not args.allow_ipv6))
    except Exception:
        logging.exception("Pipeline failed")
        raise
    logging.info("Pipeline completed")


if __name__ == "__main__":
    main()
