"""Export bounded, attributed historical ComCat windows for the scientific lab."""

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from extract import ROOT, USGS, write_json
from hazard_ingest import request
import json

CASES = {"ridgecrest": "ci38457511", "anchorage": "us1000hyfh"}
DAYS = 30
RADIUS_KM = 100
MIN_MAG = 2.5
ENDPOINT = USGS + "/fdsnws/event/1/query?"


def query(**params):
    url = ENDPOINT + urlencode({"format": "geojson", **params})
    return url, json.loads(request(url))


def event(feature):
    properties = feature["properties"]
    lon, lat, depth = feature["geometry"]["coordinates"]
    return {"id": feature["id"], "title": properties["title"], "time": properties["time"],
            "mag": properties["mag"], "type": properties["magType"], "lat": lat, "lon": lon, "depth": depth}


def export(output=ROOT / "web/lab/data"):
    for case, identifier in CASES.items():
        origin_url, origin = query(eventid=identifier)
        main = event(origin)
        end = datetime.fromtimestamp(main["time"] / 1000, timezone.utc) + timedelta(days=DAYS)
        url, result = query(starttime=datetime.fromtimestamp(main["time"] / 1000, timezone.utc).isoformat(),
                            endtime=end.isoformat(), latitude=main["lat"], longitude=main["lon"],
                            maxradiuskm=RADIUS_KM, minmagnitude=MIN_MAG, eventtype="earthquake", orderby="time-asc")
        features = result["features"]
        if result["metadata"]["count"] != len(features) or len(features) >= 20000:
            raise ValueError("Incomplete or potentially truncated USGS response")
        rows = [event(feature) for feature in features if feature["id"] != main["id"]
                and main["time"] < feature["properties"]["time"] < end.timestamp() * 1000]
        payload = {"source": url, "originSource": origin_url, "retrieved": datetime.now(timezone.utc).isoformat(),
                   "main": main, "days": DAYS, "radius": RADIUS_KM, "minMag": MIN_MAG, "events": rows}
        write_json(output / (case + ".json"), payload)
        print(case, len(rows))


if __name__ == "__main__":
    export()
