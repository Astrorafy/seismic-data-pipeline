"""Export standalone, on-demand event dossiers for static hosting."""

import json
import sqlite3
from collections import defaultdict
from contextlib import closing
from itertools import groupby
from pathlib import Path

from extract import ROOT, write_json
from validate import validate_event_id


def event_filename(event_id):
    validate_event_id(event_id)
    # Hex is case-safe and avoids reserved Windows filenames.
    return event_id.encode("ascii").hex() + ".json"


def export_event_details(connection, directory):
    related = {}
    for table, field in (("event_aliases", "alias"), ("event_contributors", "contributor"),
                         ("event_product_types", "product_type")):
        rows = defaultdict(list)
        for revision, value in connection.execute(f"SELECT revision_id, {field} FROM {table} ORDER BY {field}"):
            rows[revision].append(value)
        related[table] = rows

    # Batch the SQLite reads. Each export contains one event and its own recorded history.
    query = """
        SELECT r.*, o.origin_time, o.longitude, o.latitude, o.depth_km,
            o.author_network AS location_source, o.station_count AS location_station_count,
            o.phase_count, o.azimuthal_gap_deg, o.nearest_station_deg, o.travel_time_rms_sec,
            o.horizontal_error_km, o.depth_error_km,
            m.magnitude, m.magnitude_type, m.author_network AS magnitude_source,
            m.magnitude_error, m.station_count AS magnitude_station_count,
            geo.retrieved_at AS observed_at, geo.request_url AS geojson_url, geo.sha256 AS geojson_sha256,
            csv.retrieved_at AS csv_retrieved_at, csv.request_url AS csv_url, csv.sha256 AS csv_sha256,
            e.id IS NOT NULL AS in_rolling_catalog
        FROM event_revisions r
        JOIN source_responses geo ON geo.response_id = r.geojson_response_id
        JOIN source_responses csv ON csv.response_id = r.csv_response_id
        LEFT JOIN origin_solutions o ON o.revision_id = r.revision_id AND o.is_preferred = 1
        LEFT JOIN magnitude_solutions m ON m.revision_id = r.revision_id AND m.is_preferred = 1
        LEFT JOIN earthquakes e ON e.id = r.event_id
        ORDER BY r.event_id, r.revision_id DESC
    """
    for event_id, history in groupby(connection.execute(query), lambda row: row["event_id"]):
        rows = iter(history)
        current = dict(next(rows))
        revision = current.pop("revision_id")
        for field in ("fingerprint", "geojson_response_id", "csv_response_id"):
            del current[field]
        current["in_rolling_catalog"] = bool(current["in_rolling_catalog"])
        revisions = [revision_summary(current), *(revision_summary(row) for row in rows)]
        document = {
            "schema_version": 1,
            "event": current,
            "aliases": related["event_aliases"][revision],
            "contributors": related["event_contributors"][revision],
            "product_types": related["event_product_types"][revision],
            "revisions": revisions,
        }
        output = directory / event_filename(event_id)
        encoded = json.dumps(document, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
        if not output.exists() or output.read_bytes() != encoded:
            write_json(output, document)


def revision_summary(row):
    return {field: row[field] for field in (
        "source_updated_at", "observed_at", "origin_time", "magnitude", "magnitude_type",
        "depth_km", "review_status", "csv_match_state"
    )}


def export_local(database, destination):
    uri = database.resolve(strict=True).as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("BEGIN")
        export_event_details(connection, destination)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=ROOT / "data/catalog.db")
    parser.add_argument("--output", type=Path, default=ROOT / "web/event/data")
    args = parser.parse_args()
    export_local(args.database, args.output)
