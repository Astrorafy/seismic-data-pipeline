"""Transactional SQLite persistence shared by both pipeline modes."""

import json
import sqlite3
from contextlib import closing
from extract import ROOT
from validate import validate


def initialize(connection):
    connection.execute("""
        CREATE TABLE IF NOT EXISTS earthquakes (
            id TEXT PRIMARY KEY, location TEXT, magnitude REAL,
            longitude REAL, latitude REAL, depth_km REAL, timestamp TEXT
        )
    """)
    connection.execute("CREATE INDEX IF NOT EXISTS earthquakes_time ON earthquakes(timestamp)")


def upsert(connection, records):
    connection.executemany("""
        INSERT INTO earthquakes (id, location, magnitude, longitude, latitude, depth_km, timestamp)
        VALUES (:id, :location, :magnitude, :longitude, :latitude, :depth_km, :timestamp)
        ON CONFLICT(id) DO UPDATE SET location=excluded.location, magnitude=excluded.magnitude,
            longitude=excluded.longitude, latitude=excluded.latitude,
            depth_km=excluded.depth_km, timestamp=excluded.timestamp
    """, records)


def load_daily(path, records):
    validate(records)
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as connection, connection:
        initialize(connection)
        upsert(connection, records)
        return connection.execute("SELECT COUNT(*) FROM earthquakes").fetchone()[0]


if __name__ == "__main__":
    records = json.loads((ROOT / "data/processed/earthquakes.json").read_text(encoding="utf-8"))
    print(f"Total records in database: {load_daily(ROOT / 'data/earthquakes.db', records)}")
