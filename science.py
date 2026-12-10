"""Normalize the bulk catalog fields without inferring missing measurements."""

import math
from dataclasses import dataclass
from datetime import datetime, timezone

from extract import SourceResponse
from transform import transform
from validate import validate, validate_event_id

EVENT_FIELDS = {
    "title": ("title", str),
    "type": ("event_type", str),
    "net": ("preferred_network", str),
    "code": ("network_code", str),
    "status": ("review_status", str),
    "tz": ("timezone_offset_min", int),
    "url": ("event_url", str),
    "detail": ("detail_url", str),
    "felt": ("felt_reports", int),
    "cdi": ("dyfi_max_cdi", float),
    "mmi": ("shakemap_max_mmi", float),
    "alert": ("pager_alert", str),
    "tsunami": ("tsunami_flag", int),
    "sig": ("significance", int),
}
ORIGIN_FIELDS = {
    "nst": ("station_count", int),
    "nph": ("phase_count", int),
    "gap": ("azimuthal_gap_deg", float),
    "dmin": ("nearest_station_deg", float),
    "rms": ("travel_time_rms_sec", float),
    "horizontalError": ("horizontal_error_km", float),
    "depthError": ("depth_error_km", float),
    "locationSource": ("author_network", str),
}
MAGNITUDE_FIELDS = {
    "magType": ("magnitude_type", str),
    "magError": ("magnitude_error", float),
    "magNst": ("station_count", int),
    "magSource": ("author_network", str),
}
NONNEGATIVE = {
    "felt", "cdi", "mmi", "sig", "nst", "nph", "gap", "dmin", "rms",
    "horizontalError", "depthError", "magError", "magNst",
}
BOUNDS = {"gap": (0, 360), "dmin": (0, 180), "tsunami": (0, 1),
          "tz": (-1440, 1440), "cdi": (0, 12), "mmi": (0, 12)}


@dataclass(frozen=True)
class BulkWindow:
    geojson: SourceResponse
    csv: SourceResponse
    start: datetime | None
    end: datetime | None
    events: list


def timestamp(value):
    if value is None or value == "":
        return None
    if type(value) is int:
        date = datetime.fromtimestamp(value / 1000, tz=timezone.utc)
    else:
        date = datetime.fromisoformat(value)
        if date.utcoffset() is None:
            raise ValueError("USGS timestamp must include a UTC offset")
        date = date.astimezone(timezone.utc)
    return date.isoformat(timespec="milliseconds")


def field_value(key, value, kind):
    if value is None or isinstance(value, str) and not value.strip():
        return None
    if kind is str:
        if not isinstance(value, str):
            raise ValueError(f"Invalid USGS text field {key}: {value!r}")
        return value
    # Some contributors supply the documented unknown uncertainty as text.
    if isinstance(value, str) and value.strip().lower() in {"unknown", "null", "na", "n/a"}:
        return None
    if type(value) is bool or kind is int and type(value) is float:
        raise ValueError(f"Invalid USGS numeric field {key}: {value!r}")
    result = kind(value)
    if (not math.isfinite(result) or key in NONNEGATIVE and result < 0
            or key in BOUNDS and not BOUNDS[key][0] <= result <= BOUNDS[key][1]):
        raise ValueError(f"Invalid USGS numeric field {key}: {value!r}")
    return result


def normalize_fields(source, supplement, mapping):
    normalized = {}
    for key, (target, kind) in mapping.items():
        value = field_value(key, source.get(key), kind)
        normalized[target] = supplement.get(key) if value is None else value
    return normalized


def tokens(value):
    if value is None:
        return []
    if not isinstance(value, str) or len(value) > 20000:
        raise ValueError("Invalid USGS identifier list")
    return sorted({part.strip() for part in value.split(",") if part.strip()})


def csv_index(rows):
    index = {}
    for row in rows:
        event_id = row["id"]
        validate_event_id(event_id)
        if event_id in index:
            raise ValueError(f"Duplicate USGS CSV ID: {event_id}")
        converted = {
            "id": event_id, "timestamp": timestamp(row["time"]), "updated": timestamp(row["updated"]),
            "latitude": field_value("latitude", row["latitude"], float),
            "longitude": field_value("longitude", row["longitude"], float),
            "depth_km": field_value("depth", row["depth"], float),
            "magnitude": field_value("mag", row["mag"], float),
            "location": field_value("place", row["place"], str),
        }
        converted["optional"] = {
            key: field_value(key, row.get(key), kind)
            for mapping in (EVENT_FIELDS, ORIGIN_FIELDS, MAGNITUDE_FIELDS)
            for key, (_, kind) in mapping.items() if key in row
        }
        index[event_id] = converted
    validate(index.values())
    return index


def match_csv(core, updated, row):
    if row is None:
        return "missing"
    if updated is None or row["updated"] is None:
        return "unverified"
    if updated != row["updated"] or core["timestamp"] != row["timestamp"]:
        return "different_revision"
    for key in ("latitude", "longitude", "depth_km", "magnitude"):
        a, b = core[key], row[key]
        if a != b and (a is None or b is None or not math.isclose(a, b, rel_tol=0, abs_tol=.0001)):
            return "different_revision"
    return "matched"


def normalize_window(geojson, csv, start=None, end=None):
    cores = transform(geojson.data)
    validate(cores)
    supplemental = csv_index(csv.data)
    results = []
    for core, feature in zip(cores, geojson.data["features"], strict=True):
        properties = feature["properties"]
        updated = timestamp(properties.get("updated"))
        csv_row = supplemental.get(core["id"])
        state = match_csv(core, updated, csv_row)
        supplement = csv_row["optional"] if state == "matched" else {}
        if state == "matched" and core["location"] is None:
            core["location"] = csv_row["location"]

        aliases = sorted({core["id"], *tokens(properties.get("ids"))})
        for alias in aliases:
            validate_event_id(alias)

        results.append({
            "core": core,
            "event": {**normalize_fields(properties, supplement, EVENT_FIELDS),
                      "source_updated_at": updated, "csv_match_state": state},
            "origin": normalize_fields(properties, supplement, ORIGIN_FIELDS),
            "magnitude": normalize_fields(properties, supplement, MAGNITUDE_FIELDS),
            "aliases": aliases,
            "contributors": tokens(properties.get("sources")),
            "products": tokens(properties.get("types")),
        })
    return BulkWindow(geojson, csv, start, end, results)
