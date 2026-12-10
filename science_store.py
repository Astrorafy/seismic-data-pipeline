"""Persist exact source responses and changed preferred solutions transactionally."""

import gzip
import hashlib
import json
from pathlib import Path

SCHEMA = Path(__file__).with_name("catalog_schema.sql")


def initialize_science(connection):
    connection.execute("PRAGMA foreign_keys = ON")
    version = connection.execute("PRAGMA user_version").fetchone()[0]
    if version > 2:
        raise RuntimeError(f"Unsupported catalog schema version: {version}")
    if version < 2:
        connection.executescript(SCHEMA.read_text(encoding="ascii"))


def record_run(connection, mode, through):
    return connection.execute(
        "INSERT INTO ingestion_runs (mode, catalog_through) VALUES (?, ?)", (mode, through)
    ).lastrowid


def archive_response(connection, run, source, start, end):
    checksum = hashlib.sha256(source.body).hexdigest()
    if connection.execute("SELECT 1 FROM raw_payloads WHERE sha256=?", (checksum,)).fetchone() is None:
        connection.execute("INSERT INTO raw_payloads VALUES (?, ?, ?)",
                           (checksum, len(source.body), gzip.compress(source.body, mtime=0)))
    return connection.execute("""
        INSERT INTO source_responses
            (run_id, window_start, window_end, format, request_url, retrieved_at, row_count, sha256)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (run, start, end, source.format, source.url, source.retrieved_at,
          source.row_count, checksum)).lastrowid


def save_window(connection, run, window):
    start = window.start.isoformat(timespec="milliseconds") if window.start else None
    end = window.end.isoformat(timespec="milliseconds") if window.end else None
    geojson_id = archive_response(connection, run, window.geojson, start, end)
    csv_id = archive_response(connection, run, window.csv, start, end)
    for event in window.events:
        save_revision(connection, event, geojson_id, csv_id)


def save_revision(connection, event, geojson_id, csv_id):
    core = event["core"]
    event_id = core["id"]
    encoded = json.dumps(event, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
    fingerprint = hashlib.sha256(encoded).hexdigest()
    latest = connection.execute(
        "SELECT fingerprint FROM event_revisions WHERE event_id=? ORDER BY revision_id DESC LIMIT 1",
        (event_id,),
    ).fetchone()
    if latest and latest[0] == fingerprint:
        return
    connection.execute("INSERT OR IGNORE INTO catalog_events VALUES (?)", (event_id,))

    revision_id = connection.execute("""
        INSERT INTO event_revisions (
            event_id, geojson_response_id, csv_response_id, fingerprint, place, source_updated_at,
            csv_match_state, title, event_type, preferred_network, network_code, review_status,
            timezone_offset_min, event_url, detail_url, felt_reports, dyfi_max_cdi, shakemap_max_mmi,
            pager_alert, tsunami_flag, significance
        ) VALUES (
            :event_id, :geojson_id, :csv_id, :fingerprint, :location, :source_updated_at,
            :csv_match_state, :title, :event_type, :preferred_network, :network_code, :review_status,
            :timezone_offset_min, :event_url, :detail_url, :felt_reports, :dyfi_max_cdi, :shakemap_max_mmi,
            :pager_alert, :tsunami_flag, :significance
        )
    """, {**event["event"], "event_id": event_id, "location": core["location"],
          "geojson_id": geojson_id, "csv_id": csv_id, "fingerprint": fingerprint}).lastrowid

    origin_id = connection.execute("""
        INSERT INTO origin_solutions (
            revision_id, solution_key, is_preferred, origin_time, longitude, latitude, depth_km,
            author_network, horizontal_error_km, depth_error_km, station_count, phase_count,
            nearest_station_deg, azimuthal_gap_deg, travel_time_rms_sec
        ) VALUES (
            :revision, 'bulk-preferred', 1, :timestamp, :longitude, :latitude, :depth_km,
            :author_network, :horizontal_error_km, :depth_error_km, :station_count, :phase_count,
            :nearest_station_deg, :azimuthal_gap_deg, :travel_time_rms_sec
        )
    """, {**core, **event["origin"], "revision": revision_id}).lastrowid
    if core["magnitude"] is not None or any(value is not None for value in event["magnitude"].values()):
        connection.execute("""
            INSERT INTO magnitude_solutions (
                revision_id, origin_id, solution_key, is_preferred, magnitude, magnitude_type,
                author_network, magnitude_error, station_count
            ) VALUES (
                :revision, :origin, 'bulk-preferred', 1, :magnitude, :magnitude_type,
                :author_network, :magnitude_error, :station_count
            )
        """, {**event["magnitude"], "revision": revision_id, "origin": origin_id,
              "magnitude": core["magnitude"]})
    for table, key in (("event_aliases", "aliases"), ("event_contributors", "contributors"),
                       ("event_product_types", "products")):
        connection.executemany(f"INSERT INTO {table} VALUES (?, ?)",
                               ((revision_id, value) for value in event[key]))
