# Scientific catalog and bulk field reference

The Observatory stores USGS bulk GeoJSON and CSV in SQLite. The browser still reads the original version 1 JSON snapshot with the seven fields used by the dashboard and Earth Explorer. The warehouse exposes a wider, read-only SQL view for future investigation pages.

## Schema

| Relation | Grain and purpose |
| --- | --- |
| `earthquakes`, `refresh` | Existing seven-column catalog projection with one row per preferred USGS ID. The rolling catalog has a refresh boundary and reconciliation date. |
| `ingestion_runs`, `source_responses`, `raw_payloads` | Completed ingest runs, one source response per requested window and format, and exact response bodies stored as gzip BLOBs keyed by SHA-256. Each response records the request URL, retrieval UTC time, row count, and requested time bounds where applicable. GeoJSON envelope fields, metadata, bounding box, and unknown fields in either format remain available in the original bytes. |
| `catalog_events`, `event_revisions` | One identity per preferred ComCat ID, with one revision per consecutive change in the normalized preferred record or CSV reconciliation state. Revisions identify both raw responses. An unchanged observation preserves the same revision. A later reversion to an earlier value still creates a new revision. |
| `event_aliases`, `event_contributors`, `event_product_types` | One row per alias, contributor, or product type observed on an event revision. An index supports alias lookup. Alias claims remain attributable to revisions and do not automatically merge registry records. |
| `origin_solutions`, `magnitude_solutions` | One row per solution key and event revision, with at most one preferred row per solution type. The bulk ingest stores only its preferred solution under a local key. A magnitude may link to an origin in the same revision. This leaves room for alternative solutions with their own source IDs. |
| `product_versions` | Reserved for event-specific product versions, indexed by event, type, source, code, and upstream update time. Bulk responses populate `event_product_types`. They do not supply downloadable product versions. |
| `current_event_details` | One row per current dashboard event with its latest scientific metadata and preferred solution fields. Related aliases, contributors, and advertised product types can be joined using `revision_id`. |

Use `catalog_schema.sql` for the exact DDL. The first successful v2 catalog run refetches the rolling window so rows created by the previous pipeline receive the new fields. Existing daily rows remain queryable. Daily records outside the currently available feed can lack a scientific revision. The standalone extract/transform/validate/load commands remain the legacy seven-field workflow. Use `python pipeline.py --daily` for the scientific daily ingest.

## Field dictionary

| USGS fields | SQLite fields | Definition and units |
| --- | --- | --- |
| Feature `id`, `ids`, `net`, `code`, `sources` | `id` / `event_id`, `event_aliases.alias`, `preferred_network`, `network_code`, `event_contributors.contributor` | Preferred identifier, associated identifiers, preferred contributing network, that network's event code, and contributing network identifiers. Event codes are scoped to their network. |
| `place`, `title`, `type`, `status` | `location` / `place`, `title`, `event_type`, `review_status` | Geographic description, presentation title, event classification, and review status. Review status describes processing and is not a numerical uncertainty. |
| `time`, `updated`, `tz` | `timestamp` / `origin_time`, `source_updated_at`, `timezone_offset_min` | Origin time and last USGS update in ISO 8601 UTC with milliseconds. The reported epicentral UTC offset is in minutes and is frequently unavailable. |
| `geometry.coordinates`; CSV `longitude`, `latitude`, `depth` | `longitude`, `latitude`, `depth_km` | Preferred hypocenter solution. Longitude and latitude are WGS84 decimal degrees. Depth is in km. Negative reported depths remain valid and the reference can vary by network. |
| `mag`, `magType`, `magSource`, `magError`, `magNst` | `magnitude`, `magnitude_type`, `magnitude_source`, `magnitude_error`, `magnitude_station_count` | Preferred logarithmic magnitude, magnitude method, authoring network, magnitude standard error for that method, and count of magnitude stations. |
| `locationSource`, `horizontalError`, `depthError` | `location_source`, `horizontal_error_km`, `depth_error_km` | Location authoring network and reported horizontal and vertical uncertainties in km. |
| `nst`, `nph`, `dmin`, `gap`, `rms` | `location_station_count`, `phase_count`, `nearest_station_deg`, `azimuthal_gap_deg`, `travel_time_rms_sec` | Station count for the location and P/S phase count if supplied, minimum epicentral station distance in degrees, largest station azimuth gap in degrees, and RMS travel-time residual in seconds. `nph` is documented by USGS but was absent from the sampled bulk responses. |
| `url`, `detail`, `types` | `event_url`, `detail_url`, `event_product_types.product_type` | USGS event page, machine-readable detail endpoint, and advertised product type identifiers. |
| `felt`, `cdi` | `felt_reports`, `dyfi_max_cdi` | Number of submitted Did You Feel It? reports and maximum community intensity derived from responses. The count measures submissions, not everyone who felt the event. |
| `mmi`, `alert` | `shakemap_max_mmi`, `pager_alert` | Maximum ShakeMap intensity estimate on the Modified Mercalli scale and a PAGER impact model category. ShakeMap combines instrumental information and modeling. PAGER categories are modeled impact estimates, not confirmed losses. |
| `tsunami`, `sig` | `tsunami_flag`, `significance` | USGS 0/1 tsunami information flag and composite significance score. Neither field is a direct measurement. The tsunami flag is not a confirmation or warning. |

The six CSV additions over the bulk GeoJSON event fields are `locationSource`, `magSource`, `horizontalError`, `depthError`, `magError`, and `magNst`. Hypocenters and magnitudes are preferred network solutions estimated from seismic observations. The schema names distinguish them from community reports, ShakeMap estimates, and PAGER model outputs.

References: [USGS GeoJSON format](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php), [CSV format](https://earthquake.usgs.gov/earthquakes/feed/v1.0/csv.php), [ComCat event terms](https://earthquake.usgs.gov/data/comcat/data-eventterms.php/), and [ComCat products](https://earthquake.usgs.gov/data/products/).

## Reconciliation and retention

- GeoJSON defines the event set. One CSV query uses the same bounds and selection, or the corresponding daily feed. The merge requires the same event ID, upstream update time, origin time, and equivalent magnitude and coordinates within 0.0001 in each field's units. Unmatched rows remain in the source archive. The event receives a reconciliation status and the unverified CSV values stay null.
- Validation checks response shape, CSV header and row widths, unique IDs, required origin fields, finite numbers, and defined bounds for flags, intensities, and angles. Blanks and documented unknown numeric values remain SQL `NULL`. Supplied zeros and negative depths remain values. The overlap assigns an event at an exact shared time boundary to only one query window.
- The raw archive, scientific revisions, rolling rows, and refresh checkpoint commit together. The rolling projection can remove expired events and events absent from a replacement window. Their historical revisions remain available. Absence does not establish that USGS deleted an event. Retention is local and open-ended. The archive may store similar responses each time USGS regenerates the envelope. The SHA-256 key deduplicates identical bytes only.
- The catalog records versions observed by the Observatory from the first scientific ingest. It does not infer earlier versions, automatically resolve changes in preferred IDs, or bulk-download products. A full reconciliation brings in older changes within the rolling 90-day window.

## Inspect locally

~~~shell
python catalog_report.py
python catalog_report.py data/earthquakes.db
python -m unittest discover -s tests -v
~~~

A future event page can query the current record and obtain related rows by revision ID.

~~~sql
SELECT * FROM current_event_details WHERE id = ?;

SELECT r.event_id, a.alias, r.source_updated_at
FROM event_aliases a JOIN event_revisions r USING (revision_id)
WHERE a.alias = ?
ORDER BY r.revision_id DESC;
~~~

To recover the source body of a known response, join `source_responses.sha256` to `raw_payloads.sha256` and call Python's `gzip.decompress` on `gzip_payload`. The SHA-256 digest applies to the original uncompressed body.

### Investigation export

The rolling pipeline writes `web/event/data/` before replacing the seven-field browser snapshot. Each generated JSON document contains one preferred event ID, its latest recorded metrics, aliases, networks, advertised product types, and revision summaries. Historical events keep their investigation URLs as long as the retained SQLite archive backs the build. A cold bootstrap or cache loss rebuilds the rolling window and can omit older IDs. For unavailable IDs, the page offers the official USGS event link. Generated event files are ignored by Git. The browser requests a single event file on demand and shares the existing NASA imagery asset.

### Analysis export

The rolling pipeline writes a separate `web/analysis/catalog.json` for the analysis workstation. It contains only current rolling records and the needed scientific attributes. Columns appear once in the payload, and row values are arrays in the same order. The dashboard and Explorer continue to load their existing seven-field export. `python analysis_export.py` regenerates only the analysis data from the current SQLite checkpoint.

The builder counts events in histograms and offers median, minimum, and maximum for eligible physical and quality variables grouped by UTC day or category. Magnitude and intensity are available for point plots and distributions. Missing values are excluded only when required by a chart, with coverage reported per field. A zero count in a covered UTC bin differs from a missing statistic. Geographic sectors are broad coordinate bands, and their counts are not normalized by area or detection coverage. The first and last days may be partial and are identified using the export coverage timestamps.

## Local verification on 9 December 2026

The rolling database contained **7,076 current events** after migration and one incremental refresh. Every current event matched its CSV row at the same upstream revision.

| Field or relationship | Populated events | Share |
| --- | ---: | ---: |
| Geometry, origin time, magnitude, update time, review status, and both authoring networks | 7,076 | 100.00% |
| Geographic place | 7,075 | 99.99% |
| Horizontal uncertainty | 7,019 | 99.19% |
| Depth uncertainty | 7,065 | 99.84% |
| Magnitude uncertainty | 7,039 | 99.48% |
| Magnitude station count | 7,066 | 99.86% |
| At least one alias besides the preferred ID | 2,263 | 31.98% |
| DYFI felt reports and maximum community intensity | 896 | 12.66% |
| ShakeMap maximum MMI | 808 | 11.42% |
| PAGER alert | 214 | 3.02% |
| Epicentral UTC offset and phase count | 0 | 0.00% |

| Storage | Bytes |
| --- | ---: |
| Rolling SQLite before migration | 1,265,664 |
| Rolling SQLite after migration | 8,605,696 |
| Rolling SQLite after one additional incremental refresh | 8,687,616 |
| Rolling raw archive inside SQLite, compressed | 1,132,821 |
| Original source response bodies in that archive | 6,909,471 |
| Daily SQLite after migration | 430,080 |
| Version 1 browser JSON after the incremental refresh | 1,288,772 |

The rolling archive contains 30 responses. The first measured incremental refresh added 81,920 SQLite bytes. Growth will vary with refresh frequency, response volumes, and the number of revised solutions. The daily warehouse has 235 scientifically enriched events and 36 preserved legacy projection rows. The 1.29 MB browser JSON remains in the original format and does not carry the scientific archive.

All 12 automated tests passed. Live daily, rolling migration, and incremental requests succeeded with IPv4. SQLite integrity and foreign-key checks passed for both databases, and all 32 archived response bodies matched their recorded byte counts and SHA-256 hashes after decompression. The browser export matched the seven-column rolling projection exactly. Chrome smoke tests passed for the original dashboard and the 3D and 2D Explorer views.
