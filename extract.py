import subprocess
import json
from pathlib import Path

url = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson"

data = json.loads(subprocess.check_output([
    "curl.exe", "-4", "--fail", "--silent",
    "--show-error", "--max-time", "30", url
]))

earthquakes = data["features"]

folder = Path(__file__).resolve().parent / "data" / "raw"
folder.mkdir(parents=True, exist_ok=True)

file = folder / "earthquakes.json"

with file.open("w", encoding="utf-8") as output:
    json.dump(data, output, indent=4)

print(f"Total earthquakes: {len(earthquakes)}")
print(f"Data saved to: {file}")