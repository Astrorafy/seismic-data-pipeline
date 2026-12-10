import json
import math
import tempfile
import unittest
from pathlib import Path

from event_export import event_filename
from hazard_ingest import Ingestion, communities, distributions, grid, official, preferred


def coverage(key, values, unit):
    return {
        "domain": {"axes": {"x": {"start": 179, "stop": 181, "num": 2},
                            "y": {"start": -1, "stop": 1, "num": 2}},
                   "referencing": [{"coordinates": ["x", "y"], "system": {"id": "http://test/CRS84"}}]},
        "ranges": {key: {"axisNames": ["y", "x"], "shape": [2, 2], "values": values}},
        "parameters": {key: {"unit": {"symbol": {"value": unit}}}},
    }


class HazardTest(unittest.TestCase):
    def test_preference_and_deleted(self):
        updates = [{"status": "UPDATE", "preferredWeight": 1, "updateTime": 9},
                   {"status": "DELETE", "preferredWeight": 9, "updateTime": 10},
                   {"status": "UPDATE", "preferredWeight": 2, "updateTime": 2},
                   {"status": "UPDATE", "preferredWeight": 2, "updateTime": 4}]
        self.assertIs(preferred(updates), updates[-1])
        self.assertIsNone(preferred([updates[1]]))

    def test_units_and_missing(self):
        pga = coverage("PGA", [math.log(.3), 0, None, math.log(.01)], "ln(g)")
        self.assertEqual(grid(pga, "PGA")["values"], [30, 100, None, 1])
        pgv = coverage("PGV", [0, math.log(2), None, math.log(.05)], "ln(cm/s)")
        self.assertEqual(grid(pgv, "PGV")["values"], [1, 2, None, .05])
        pgv["parameters"]["PGV"]["unit"]["symbol"]["value"] = "cm/s"
        with self.assertRaises(ValueError):
            grid(pgv, "PGV")
        pga["ranges"]["PGA"]["shape"] = [3, 2]
        with self.assertRaises(ValueError):
            grid(pga, "PGA")

    def test_community_and_pager_fields(self):
        data = (b'# Columns: Geocoded box,CDI,No. of responses,Hypocentral distance,Latitude,Longitude,Suspect?,City\n'
                b'"sample",4.5,3,15,52,160,0\n"flagged",6,1,15,52,160,1\n"missing",,1,15,52,160,0')
        result = communities(data)
        self.assertEqual([row["suspect"] for row in result], [False, True])
        economic = {"units": "USD", "level": "yellow",
                    "bins": [{"min": "0", "max": "1", "probability": .4},
                             {"min": "1", "max": "10", "probability": .6}]}
        self.assertEqual(distributions({"economic": economic})["economic"]["bins"][1]["min"], 1)
        economic["bins"][1]["probability"] = .9
        self.assertEqual(distributions({"economic": economic}), {})
        with self.assertRaises(ValueError):
            official("https://earthquake.usgs.gov@untrusted.example/file")

    def test_versioned_payload_and_previous_manifest_on_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            url = "https://earthquake.usgs.gov/product/shakemap/test/us/1/item"
            product = {"status": "UPDATE", "source": "us", "id": "test", "preferredWeight": 1,
                       "updateTime": 1, "contents": {"download/coverage_mmi_low_res.covjson": {"url": url}}}
            event = {"id": "test", "type": "Feature", "geometry": {"coordinates": [180, 0, 5]},
                     "properties": {"products": {"shakemap": [product]}, "felt": 0}}
            documents = {url: coverage("MMI", [2, 3, 4, None], None)}
            get = lambda u: json.dumps(documents.get(u, event)).encode()
            ingestion = Ingestion(root / "raw", root / "web", get)
            manifest = ingestion.event("test")
            self.assertEqual(manifest["felt"], 0)
            self.assertTrue((root / "web" / manifest["layers"]["MMI"]).exists())
            digest = manifest["coverage"]["shakemap"]["files"]["download/coverage_mmi_low_res.covjson"]["sha256"]
            self.assertTrue((root / "raw" / digest).exists())
            manifest_path = root / "web" / event_filename("test")
            old = manifest_path.read_bytes()
            changed = url + "2"
            product["contents"]["download/coverage_mmi_low_res.covjson"]["url"] = changed
            documents[changed] = {"broken": True}
            with self.assertRaises(ValueError):
                ingestion.event("test")
            self.assertEqual(manifest_path.read_bytes(), old)
