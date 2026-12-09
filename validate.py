import json
from pathlib import Path

folder = Path(__file__).resolve().parent

with (folder / "data/processed/earthquakes.json").open(
    encoding="utf-8"
) as file:
    records = json.load(file)

ids = [record["id"] for record in records]

duplicates = len(ids) - len(set(ids))

invalid_coordinates = sum(
    not (-90 <= record["latitude"] <= 90
         and -180 <= record["longitude"] <= 180)
    for record in records
)

missing_magnitudes = sum(
    record["magnitude"] is None
    for record in records
)

print(f"Records: {len(records)}")
print(f"Duplicate IDs: {duplicates}")
print(f"Invalid coordinates: {invalid_coordinates}")
print(f"Missing magnitudes: {missing_magnitudes}")

if duplicates or invalid_coordinates:
    raise SystemExit("Data quality check failed!")

print("Data quality check passed!")