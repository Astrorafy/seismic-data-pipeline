import json
import sqlite3
from pathlib import Path

folder = Path(__file__).resolve().parent

with (folder / "data/processed/earthquakes.json").open(
    encoding="utf-8"
) as file:
    records = json.load(file)

connection = sqlite3.connect(folder / "data/earthquakes.db")
cursor = connection.cursor()

cursor.execute("""
    CREATE TABLE IF NOT EXISTS earthquakes (
        id TEXT PRIMARY KEY,
        location TEXT,
        magnitude REAL,
        longitude REAL,
        latitude REAL,
        depth_km REAL,
        timestamp TEXT
    )
""")

cursor.executemany("""
    INSERT OR REPLACE INTO earthquakes
    VALUES (:id, :location, :magnitude, :longitude,
            :latitude, :depth_km, :timestamp)
""", records)

connection.commit()

cursor.execute("SELECT COUNT(*) FROM earthquakes")
print(f"Total records in database: {cursor.fetchone()[0]}")

connection.close()