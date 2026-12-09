import json
from pathlib import Path
from datetime import datetime, timezone

folder = Path(__file__).resolve().parent

with (folder / "data/raw/earthquakes.json").open(
    encoding="utf-8"
) as file:
    data = json.load(file)

records = []

for earthquake in data["features"]:
    properties = earthquake["properties"]
    coordinates = earthquake["geometry"]["coordinates"]

    records.append({
        "id": earthquake["id"],
        "location": properties["place"],
        "magnitude": properties["mag"],
        "longitude": coordinates[0],
        "latitude": coordinates[1],
        "depth_km": coordinates[2],
        "timestamp": datetime.fromtimestamp(
            properties["time"] / 1000,
            tz=timezone.utc
        ).isoformat()
    })

print(f"Transformed records: {len(records)}")
print(json.dumps(records[:3], indent=4))

output_folder = folder / "data" / "processed"
output_folder.mkdir(parents=True, exist_ok=True)

output_file = output_folder / "earthquakes.json"

with output_file.open("w", encoding="utf-8") as file:
    json.dump(records, file, indent=4)

print(f"Transformed data saved to: {output_file}")