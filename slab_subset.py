"""Extract a 0.1 degree Tonga subset from the published Slab2 Kermadec depth XYZ."""

import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

WEST, EAST, SOUTH, NORTH = 1750, 1900, -280, -140


def subset(path):
    values = [None] * ((EAST - WEST + 1) * (NORTH - SOUTH + 1))
    with path.open(encoding="ascii", newline="") as handle:
        for longitude, latitude, depth in csv.reader(handle):
            x, y, z = float(longitude) * 10, float(latitude) * 10, float(depth)
            if not math.isclose(x, round(x), abs_tol=1e-7) or not math.isclose(y, round(y), abs_tol=1e-7):
                continue
            i, j = round(x), round(y)
            if WEST <= i <= EAST and SOUTH <= j <= NORTH and math.isfinite(z):
                values[(j - SOUTH) * (EAST - WEST + 1) + i - WEST] = round(-z, 2)
    if not any(value is not None for value in values):
        raise ValueError("No finite Slab2 cells inside the requested subset")
    return {"model": "USGS Slab2 Kermadec 02.24.18", "source_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "west": WEST / 10, "south": SOUTH / 10, "step": .1,
            "columns": EAST - WEST + 1, "rows": NORTH - SOUTH + 1, "depth_km": values}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(subset(args.source), allow_nan=False, separators=(",", ":")), encoding="utf-8")
