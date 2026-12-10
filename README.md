# Global Seismic Observatory

**GitHub Pages:** [astrorafy.github.io/seismic-data-pipeline](https://astrorafy.github.io/seismic-data-pipeline/)

Global Seismic Observatory is an independent site for exploring earthquake observations, regional patterns, geological models, and earthquake impacts. The public site provides USGS-derived catalog exports, calculation methods, coverage, and data-quality evidence. This is an independent educational resource.

Use it to compare earthquake activity across dates, examine the depth or magnitude distribution in a geographic region, and find the original USGS page for an individual event. The dashboard covers a rolling 90 days of magnitude 2.5+ earthquakes and opens on the seven most recent UTC calendar dates.

## Platform capabilities

| Section | What you can investigate |
| --- | --- |
| Seismic Monitor and Earth Explorer | Search the rolling catalog and explore epicenters, depths, event concentrations, and plate boundaries. |
| Earthquake Investigation and Impact & Hazards | Inspect preferred solutions, historical modeled shaking, community reports, loss estimates, and available Ground Failure products. |
| Seismic Analysis | Compare catalog fields, filter records, and export selected events to CSV. |
| Tectonics & Subsurface | Compare hypocenters with plate geometry and a modeled Slab2 cross-section. |
| Scientific Laboratory | Experiment with seismic waves and location methods or examine historical earthquake sequences. |
| Data & Methodology | Review the schema, validation results, scientific methods, and source attribution. |

## Seismic Monitor

Screenshots show a locally generated USGS snapshot from December 9, 2026.

![Desktop dashboard showing filters, seismic KPIs, the world epicenter map, charts, and searchable records](docs/observatory-desktop.png)

[View the mobile dashboard screenshot](docs/observatory-mobile.png)

## Run locally

Install Python 3.12 or later and curl. Use a recent Chrome, Edge, Firefox, or Safari release. The pipeline and dashboard require no Python packages, npm install, API key, or paid service.

~~~shell
python pipeline.py
python -m http.server 8000 --bind 127.0.0.1 --directory web
~~~

Open the [Observatory homepage](http://127.0.0.1:8000/) or [Seismic Monitor](http://127.0.0.1:8000/monitor/). The first pipeline run builds the 90-day catalog. Run the same command again to refresh it. On Windows, you can replace `python` with `.venv\Scripts\python.exe` if using the repository's local virtual environment.

The [local Earth Explorer](http://127.0.0.1:8000/explorer/) and dashboard both offer **Investigate earthquake** after event selection. The shareable route is `/event/?id=<USGS ID>`. A tab link adds `&tab=overview`, `seismology`, `quality`, `impact`, or `sources`. Pages serve one compact scientific JSON file on demand. To regenerate the files from an existing local catalog without fetching USGS again, run `python event_export.py`.

[Seismic Analysis](http://127.0.0.1:8000/analysis/) provides seven guided studies and a custom chart builder. It loads a separate column-indexed catalog with scientific measurements. Select an event or chart mark to inspect the contributing records. CSV downloads contain all events matching the filters, including rows missing the fields required by the current chart. To regenerate only the analysis data from SQLite, run `python analysis_export.py`.

~~~shell
python -m unittest discover -s tests -v
python pipeline.py --daily
~~~

`--daily` reads the original USGS past-day GeoJSON feed and the corresponding CSV feed. It writes the original raw and transformed JSON paths and updates `data/earthquakes.db`. The standalone `extract.py`, `transform.py`, `validate.py`, and `load.py` commands still support the original seven-field workflow. The dashboard and Earth Explorer use a separate rolling M2.5+ catalog snapshot.

Both modes use **IPv4 by default** because it resolved the original Windows connection issue. Use `--allow-ipv6` to let curl choose the IP family. Runs log to `data/logs/pipeline.log`. Use `--data-dir` and `--output` to isolate a catalog run or change its export destination.

## Architecture

~~~mermaid
flowchart LR
    U[USGS GeoJSON and CSV] --> E[Python and curl extraction]
    E --> R[Raw JSON from latest refresh]
    E --> T[Normalize and validate]
    T --> P[Processed JSON from latest refresh]
    T --> S[(SQLite catalog)]
    S --> J[Versioned browser exports]
    S --> C[Verified recovery checkpoint]
    U --> J
    J --> B[Static scientific workstations]
    A[GitHub Actions] --> E
    A --> G[GitHub Pages]
    B --> G
~~~

| Component | Purpose |
| --- | --- |
| `extract.py`, `transform.py`, `validate.py` | Request USGS GeoJSON, normalize fields and validate batches. |
| `science.py`, `science_store.py`, `catalog_schema.sql` | Reconcile the bulk formats, preserve exact source bodies, and retain preferred solutions and revision history in SQLite. |
| `load.py`, `pipeline.py` | Upsert the legacy projection into SQLite, reconcile event windows, and generate the browser snapshot. |
| `web/` | HTML, CSS and JavaScript handle filtering, KPIs, SVG mapping, chart interaction, and pagination. The land layer uses Natural Earth geometry. |
| `.github/workflows/` | Run the pipeline tests and prepare scheduled catalog builds and deployment, with an explicit deployment opt-in. |

### Data model

The browser snapshot has one USGS event per event ID. Times use UTC throughout. The [scientific catalog field reference](docs/scientific-catalog.md) describes the wider database schema, source archive, field units, and completeness report.

| Field | SQLite type | Meaning |
| --- | --- | --- |
| `id` | TEXT primary key | Stable identifier used for deduplication and linking back to USGS. |
| `location` | TEXT | USGS place description, which can be missing. |
| `magnitude` | REAL | USGS preferred magnitude. The dashboard includes events at or above 2.5. |
| `longitude`, `latitude` | REAL | Epicenter in decimal degrees. |
| `depth_km` | REAL | USGS depth in kilometers. Finite negative depths are retained. |
| `timestamp` | TEXT | UTC origin time in ISO 8601 with milliseconds. A time index supports retention and export. |

The catalog database also stores the last completed query boundary and the last full reconciliation time. The snapshot contains the schema version, source, coverage bounds, magnitude floor, and event rows ordered newest first. The dashboard uses the coverage end as its freshness timestamp and marks the snapshot stale after eight hours.

### Incremental refresh and data quality

1. **Extract.** A first run retrieves 90 days in windows of at most seven days. A normal refresh starts seven days before the previous successful run and queries forward. The overlap captures new arrivals, recent revisions, and recent removals. A full reconciliation runs at least seven days after the last reconciliation, when a refresh next succeeds.
2. **Validate.** Check the GeoJSON collection and feature count, point geometry, ID shape and uniqueness, finite values, coordinate bounds, UTC timestamps, event time and magnitude scope. USGS bounds are inclusive, so events exactly on a shared boundary belong to the following window. The daily feed allows and counts null magnitudes.
3. **Load.** Fetch and validate every window before replacing its rows. SQLite commits scientific revisions, source response archives, current rows, and the refresh boundary together. Rows outside the 90-day window leave the current projection. Their scientific revisions remain in SQLite.
4. **Export.** Replace the version 1 browser JSON after the database commits. If export fails, the previous file remains readable, and a rerun can export from committed data. Raw and processed JSON files show the latest fetched windows. SQLite preserves the exact GeoJSON and CSV responses for all successful runs.

Curl uses an eight-second connection timeout, a 25-second request timeout and at most three attempts per request. Network failures or failed validation stop the refresh before warehouse changes. For scheduled builds, an unsuccessful build leaves the previously deployed site available. Git ignores generated event datasets, caches, and local environment files. The unit tests use isolated fixtures that never enter the site.

## Metrics and filters

- **Earthquakes** counts the events matching the active date, magnitude, depth, region and chart filters.
- **Strongest event** displays the maximum reported magnitude and its USGS location. **M5.0 and above** counts matching events at or above that threshold.
- **Median depth** is the middle value after sorting depths. With an even number of events, it averages the two middle values.
- Selecting a day in the activity chart narrows the date range. A magnitude band toggles a filter while the magnitude distribution continues to show the available bands under the form filters. Record search narrows the table by place or event ID within the current results.

## GitHub Actions and Pages

The repository includes a CI workflow for pushes and pull requests and a deployment workflow scheduled every three hours at minute 23. The deployment workflow checks that it is on the default branch and requires the repository variable `ENABLE_SEISMIC_PAGES=true`.

After approving publication, configure **Settings → Pages → Build and deployment → Source → GitHub Actions**, set the repository Actions variable, then run **Refresh USGS catalog and deploy Pages** from the default branch. The **github-pages** environment reports the deployment URL. The workflow restores a verified SQLite checkpoint from the configured durable store or a workflow artifact. A cold build requires explicit bootstrap approval. Pages receives a staged build with the required scientific exports. See the [static build and retention guide](docs/release-build.md).

An open dashboard checks for a newer snapshot every ten minutes. A failed browser refresh keeps the last loaded data visible and displays an error. Check the workflow run and the on-page UTC timestamp to verify a published refresh. [GitHub Pages custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Design decisions and trade-offs

- **SQLite and a static export.** SQLite gives the ingestion process a primary key, transactions and an inspectable SQL database. A generated JSON file lets GitHub Pages serve the results with minimal infrastructure. A hosted API with PostGIS would offer more efficient spatial queries and broader history, at the cost of operating a backend.
- **Overlapping windows.** Querying by earthquake time and replacing a bounded interval captures events that USGS removed or revised within that interval. An update-time feed would reduce data transfer, but would still need deletion handling and periodic reconciliation.
- **Local map geometry and browser analytics.** The map uses a local Natural Earth basemap and a simple equirectangular projection. This avoids tile service keys and keeps the dashboard self-contained. A tile-based map with clustering would improve legibility for heavier datasets and closer zoom levels. [Natural Earth land data](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/)

## Scientific sources

Earthquake observations and products come from [USGS ComCat](https://earthquake.usgs.gov/fdsnws/event/1/). The site separately labels network solutions, modeled estimates, community reports, and educational simulations. Tectonic and map layers use [Bird PB2002](https://doi.org/10.1029/2001GC000252), [USGS Slab2](https://doi.org/10.5066/F7PV6JNV), and [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/). Image credits, scientific references, and redistribution terms are listed in [Attribution](web/ATTRIBUTION.md).

## Known limitations

- The catalog covers USGS earthquake observations at or above M2.5 for the last 90 days. The first and last UTC dates can be partial days. Reporting completeness varies by location and magnitude. Counts are useful for catalog exploration and can change as USGS revises records. [USGS Earthquake Catalog](https://earthquake.usgs.gov/fdsnws/event/1/)
- Geographic filters are coarse coordinate groups, including offshore events. Latitude south of 60° S is Antarctic. Elsewhere, longitudes from −170° up to −30° are Americas, −30° up to 60° are Europe, Africa and West Asia, and the remaining longitudes are Asia and Oceania.
- Markers can overlap in dense clusters. Zooming or using the records table makes individual events easier to inspect. The map projection distorts area near the poles.
- Scheduled runs may be delayed or interrupted by GitHub or USGS availability. The site is intended for historical and educational analysis. Relative density does not estimate hazard or future earthquake probability. Product coverage varies by event, and some USGS products are available only through the upstream links.

See the [Tectonics and Subsurface Exploration notes](docs/tectonics.md) for geological sources and cross-section methods.

See the [Impact & Hazards notes](docs/impact-hazards.md) for event-product ingestion, coverage, and scientific methods.

See the [Scientific Laboratory notes](docs/scientific-laboratory.md) for the experiment equations and local data setup.

See the [Data & Methodology notes](docs/data-methodology.md) for the local evidence export and its interpretation.
