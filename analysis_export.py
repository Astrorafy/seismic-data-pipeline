"""Build the compact, column-indexed rolling dataset used only by Seismic Analysis."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path

from extract import ROOT, write_json

FIELDS = """
id location timestamp longitude latitude magnitude depth_km magnitude_type review_status
location_station_count magnitude_station_count horizontal_error_km depth_error_km magnitude_error
azimuthal_gap_deg nearest_station_deg travel_time_rms_sec felt_reports dyfi_max_cdi shakemap_max_mmi
""".split()


def export_analysis(connection, destination, start, end):
    rows = connection.execute(
        f"SELECT {', '.join(FIELDS)} FROM current_event_details "
        "WHERE timestamp BETWEEN ? AND ? ORDER BY timestamp DESC, id", (start, end),
    )
    write_json(destination, {"schema_version": 1, "source": "USGS ComCat",
                             "coverage_start": start, "coverage_end": end,
                             "columns": FIELDS, "rows": [list(row) for row in rows]})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=ROOT / "data/catalog.db")
    parser.add_argument("--output", type=Path, default=ROOT / "web/analysis/catalog.json")
    args = parser.parse_args()
    from datetime import datetime, timedelta

    with closing(sqlite3.connect(args.database.resolve(strict=True).as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("BEGIN")
        through = db.execute("SELECT through FROM refresh WHERE singleton=1").fetchone()[0]
        start = (datetime.fromisoformat(through) - timedelta(days=90)).isoformat(timespec="milliseconds")
        export_analysis(db, args.output, start, through)
