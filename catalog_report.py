"""Report bulk field completeness and archive storage for a local v2 database."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path


def report(path):
    uri = path.resolve(strict=True).as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as database:
        database.row_factory = sqlite3.Row
        schema = database.execute("PRAGMA user_version").fetchone()[0]
        if schema != 2:
            raise ValueError(f"Expected catalog schema version 2, found {schema}")
        fields = [row["name"] for row in database.execute("PRAGMA table_info(current_event_details)")]
        identifiers = ['"' + name.replace('"', '""') + '"' for name in fields]
        count_columns = ", ".join(f"COUNT({name}) AS {name}" for name in identifiers)
        coverage = database.execute(
            f"SELECT COUNT(*) AS total, {count_columns} FROM current_event_details"
        ).fetchone()
        total = coverage["total"]
        print(f"{path} | schema v{schema} | {total:,} current rows | {path.stat().st_size:,} database bytes")
        print("Field                         Populated         %")
        for name in fields:
            count = coverage[name]
            percentage = f"{count / total:9.2%}" if total else "        -"
            print(f"{name:28} {count:10,} {percentage}")
        print("\nCSV reconciliation")
        for state, count in database.execute("""
            SELECT csv_match_state, COUNT(*) FROM current_event_details
            GROUP BY csv_match_state ORDER BY csv_match_state
        """):
            print(f"{state or 'legacy projection only'}: {count:,}")
        print("\nRelated fields populated on current events")
        for table, condition in (("event_aliases", "related.alias <> current.id"),
                                 ("event_contributors", "1"), ("event_product_types", "1")):
            count = database.execute(f"""
                SELECT COUNT(*) FROM current_event_details current
                WHERE EXISTS (SELECT 1 FROM {table} related
                              WHERE related.revision_id = current.revision_id AND {condition})
            """).fetchone()[0]
            print(f"{table}: {count:,}")
        raw = database.execute("""
            SELECT COUNT(*), COALESCE(SUM(byte_count), 0), COALESCE(SUM(LENGTH(gzip_payload)), 0)
            FROM raw_payloads
        """).fetchone()
        print(f"\nRaw archive: {raw[0]:,} distinct response bodies, {raw[1]:,} source bytes, {raw[2]:,} compressed bytes")
        for table in ("ingestion_runs", "source_responses", "event_revisions", "product_versions"):
            size = database.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            print(f"{table}: {size:,}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path, nargs="?", default=Path("data/catalog.db"))
    report(parser.parse_args().database)
