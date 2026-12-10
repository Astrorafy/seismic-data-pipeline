-- Scientific catalog schema v2. The legacy earthquakes table remains the public projection.
BEGIN IMMEDIATE;

CREATE TABLE IF NOT EXISTS ingestion_runs (
    run_id INTEGER PRIMARY KEY,
    mode TEXT NOT NULL CHECK (mode IN ('catalog', 'daily')),
    catalog_through TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS raw_payloads (
    sha256 TEXT PRIMARY KEY,
    byte_count INTEGER NOT NULL CHECK (byte_count >= 0),
    gzip_payload BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS source_responses (
    response_id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES ingestion_runs(run_id),
    window_start TEXT,
    window_end TEXT,
    format TEXT NOT NULL CHECK (format IN ('geojson', 'csv')),
    request_url TEXT NOT NULL,
    retrieved_at TEXT NOT NULL,
    row_count INTEGER NOT NULL CHECK (row_count >= 0),
    sha256 TEXT NOT NULL REFERENCES raw_payloads(sha256)
);
CREATE INDEX IF NOT EXISTS source_responses_run ON source_responses(run_id);

CREATE TABLE IF NOT EXISTS catalog_events (
    event_id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS event_revisions (
    revision_id INTEGER PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES catalog_events(event_id),
    geojson_response_id INTEGER NOT NULL REFERENCES source_responses(response_id),
    csv_response_id INTEGER NOT NULL REFERENCES source_responses(response_id),
    fingerprint TEXT NOT NULL,
    source_updated_at TEXT,
    csv_match_state TEXT NOT NULL CHECK (csv_match_state IN ('matched', 'missing', 'unverified', 'different_revision')),
    place TEXT,
    title TEXT,
    event_type TEXT,
    preferred_network TEXT,
    network_code TEXT,
    review_status TEXT,
    timezone_offset_min INTEGER,
    event_url TEXT,
    detail_url TEXT,
    felt_reports INTEGER CHECK (felt_reports >= 0),
    dyfi_max_cdi REAL CHECK (dyfi_max_cdi BETWEEN 0 AND 12),
    shakemap_max_mmi REAL CHECK (shakemap_max_mmi BETWEEN 0 AND 12),
    pager_alert TEXT,
    tsunami_flag INTEGER CHECK (tsunami_flag IN (0, 1)),
    significance INTEGER CHECK (significance >= 0)
);
CREATE INDEX IF NOT EXISTS event_revisions_lookup ON event_revisions(event_id, revision_id DESC);

CREATE TABLE IF NOT EXISTS event_aliases (
    revision_id INTEGER NOT NULL REFERENCES event_revisions(revision_id),
    alias TEXT NOT NULL,
    PRIMARY KEY (revision_id, alias)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS event_aliases_lookup ON event_aliases(alias);

CREATE TABLE IF NOT EXISTS event_contributors (
    revision_id INTEGER NOT NULL REFERENCES event_revisions(revision_id),
    contributor TEXT NOT NULL,
    PRIMARY KEY (revision_id, contributor)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS event_product_types (
    revision_id INTEGER NOT NULL REFERENCES event_revisions(revision_id),
    product_type TEXT NOT NULL,
    PRIMARY KEY (revision_id, product_type)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS origin_solutions (
    origin_id INTEGER PRIMARY KEY,
    revision_id INTEGER NOT NULL REFERENCES event_revisions(revision_id),
    solution_key TEXT NOT NULL,
    is_preferred INTEGER NOT NULL CHECK (is_preferred IN (0, 1)),
    origin_time TEXT NOT NULL,
    longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    depth_km REAL NOT NULL,
    author_network TEXT,
    horizontal_error_km REAL,
    depth_error_km REAL,
    station_count INTEGER,
    phase_count INTEGER,
    nearest_station_deg REAL,
    azimuthal_gap_deg REAL,
    travel_time_rms_sec REAL,
    UNIQUE (revision_id, solution_key),
    UNIQUE (revision_id, origin_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS preferred_origin ON origin_solutions(revision_id) WHERE is_preferred = 1;

CREATE TABLE IF NOT EXISTS magnitude_solutions (
    magnitude_id INTEGER PRIMARY KEY,
    revision_id INTEGER NOT NULL REFERENCES event_revisions(revision_id),
    origin_id INTEGER,
    solution_key TEXT NOT NULL,
    is_preferred INTEGER NOT NULL CHECK (is_preferred IN (0, 1)),
    magnitude REAL,
    magnitude_type TEXT,
    author_network TEXT,
    magnitude_error REAL,
    station_count INTEGER,
    UNIQUE (revision_id, solution_key),
    FOREIGN KEY (revision_id, origin_id) REFERENCES origin_solutions(revision_id, origin_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS preferred_magnitude ON magnitude_solutions(revision_id) WHERE is_preferred = 1;

-- Bulk responses list product types. Downloadable product versions belong here when a detail adapter is added.
CREATE TABLE IF NOT EXISTS product_versions (
    product_version_id INTEGER PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES catalog_events(event_id),
    product_type TEXT NOT NULL,
    source TEXT NOT NULL,
    code TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    product_status TEXT,
    preferred_weight INTEGER,
    properties_json TEXT,
    contents_json TEXT,
    UNIQUE (event_id, product_type, source, code, updated_at)
);

CREATE VIEW IF NOT EXISTS current_event_details AS
SELECT e.*, r.revision_id, r.source_updated_at, r.csv_match_state, r.title, r.event_type,
    r.preferred_network, r.network_code, r.review_status, r.timezone_offset_min,
    r.event_url, r.detail_url, r.felt_reports, r.dyfi_max_cdi, r.shakemap_max_mmi,
    r.pager_alert, r.tsunami_flag, r.significance,
    o.author_network AS location_source, o.station_count AS location_station_count,
    o.phase_count, o.azimuthal_gap_deg, o.nearest_station_deg, o.travel_time_rms_sec,
    o.horizontal_error_km, o.depth_error_km,
    m.magnitude_type, m.author_network AS magnitude_source, m.magnitude_error,
    m.station_count AS magnitude_station_count
FROM earthquakes e
LEFT JOIN event_revisions r ON r.revision_id = (
    SELECT MAX(revision_id) FROM event_revisions WHERE event_id = e.id
)
LEFT JOIN origin_solutions o ON o.revision_id = r.revision_id AND o.is_preferred = 1
LEFT JOIN magnitude_solutions m ON m.revision_id = r.revision_id AND m.is_preferred = 1;

PRAGMA user_version = 2;
COMMIT;
