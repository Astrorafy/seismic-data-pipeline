# Impact & Hazards

The workstation is available at `/hazards/`. It loads a small per-event manifest and requests the selected ShakeMap grid, aggregated DYFI table or Ground Failure rasters only when the user opens the corresponding views. The Human Impact tab in each Earthquake Investigation links to the same event ID. Events without a locally generated manifest link to the official ComCat record.

## Build the local data

~~~sh
python hazard_ingest.py ci38457511 us6000qw60 us6000u18k us6000uee5
python -m http.server 8877 --bind 127.0.0.1 --directory web
~~~

Use additional ComCat IDs as arguments to ingest more events. The collector selects the highest-weight active product of each type, breaking ties by update time. It uses HTTPS, IPv4, bounded retries and timeouts, and a 4 MB input limit per product file. The bulk catalog and its schedule are independent. When preparing a static build, generate the desired event packages before packaging `web/`. Raw files and generated browser data are gitignored.

The collector archives the raw event detail and downloaded product files under `data/raw/hazards/` with SHA-256 content identifiers. Product manifests identify the contributor, product update time, source URL, and SHA-256 checksum for ingested files. Versioned layer filenames keep old manifests valid during refreshes. A failed refresh preserves the prior manifest when a previously ingested event's files fail validation or retrieval.

## Product methods and coverage

| Source | Use in the workstation | Limitations |
| --- | --- | --- |
| [USGS ShakeMap](https://earthquake.usgs.gov/data/shakemap/) and [product formats](https://ghsc.code-pages.usgs.gov/esi/shakemap/docs2020/manual4_0/ug_products.html) | Low-resolution CoverageJSON MMI, PGA and PGV maps. PGA converts from ln(g) to %g using 100 × exp(value); PGV converts from ln(cm/s) to cm/s using exp(value). | Grids represent modeled spatial estimates informed by available data. Older products may lack compatible CoverageJSON. Color bands display the exported cells and point readouts interpolate. |
| [USGS Did You Feel It?](https://earthquake.usgs.gov/data/dyfi/) | Published geographic cells (CDI and response counts). An optional comparison samples ShakeMap MMI at the same cell centers and reports equal-weight mean CDI minus MMI. | Participation is voluntary. Suspect cells and cells without four finite surrounding grid nodes are excluded. ShakeMap can use DYFI inputs, so the comparison is not independent. Map colors and community markers represent different evidence types. |
| [USGS PAGER](https://earthquake.usgs.gov/data/pager/onepager.php) | Historical alert and official probability bins for fatalities and economic loss. Economic bins in the tested PAGER format are in million USD, as shown on the official reports. | Probabilities are modeled, and cover shaking-related losses. They exclude tsunami, liquefaction and landslides. The interface preserves raw probability mass and does not normalize invalid distributions. |
| [USGS Ground Failure](https://earthquake.usgs.gov/data/ground-failure/) | Preferred published landslide and liquefaction rasters registered using USGS extent metadata. The official product links give model-dependent legends. | A model overlay indicates susceptibility or modeled affected proportions where specified. It does not confirm field occurrences. Models, source geometry and units can differ by event and revision. |
| [USGS ComCat](https://earthquake.usgs.gov/fdsnws/event/1/) and [NOAA NCEI](https://www.ncei.noaa.gov/products/natural-hazards/tsunamis-earthquakes-volcanoes/tsunamis) | ComCat tsunami screening flag, NOAA historical database, and event-specific NOAA analysis for the 2025 Kamchatka tsunami. | The ComCat flag is a screening indicator. Historical products are retrospective. Consult the responsible warning agency for current bulletins. |

The local case studies are the 2019 Ridgecrest and 2025 Kamchatka earthquakes. Both have all three ShakeMap layers, geocoded DYFI data, PAGER distributions and both Ground Failure rasters. Kamchatka has a set ComCat tsunami flag and an independent NOAA analysis. The local selector also includes two catalog events. The Panama package has all four product families, and the Attu package has ShakeMap, DYFI and PAGER. Attu has a set tsunami screening flag, with no Ground Failure product listed in the retrieved detail. Coverage is specific to the revisions retrieved.

Run `python -m unittest discover -s tests` for ingestion tests and `node --test tests/hazard_science.test.mjs` for spatial calculations.
