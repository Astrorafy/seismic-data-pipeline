# Data & Methodology

Open `/methodology/` on the local web server. Generate the measured metadata after the regular catalog and side exports are available.

~~~sh
python methodology_export.py --with-tests
python -m http.server 8877 --bind 127.0.0.1 --directory web
~~~

The generator reads the rolling SQLite database in a read-only transaction and writes `web/methodology/metadata.json`. SQLite databases, raw response bodies and generated local metadata stay out of version control. To include measured evidence in a future static build, run the generator before packaging `web/`. The page can still show its documentation if the metadata file is absent. Node.js is optional and enables reporting from the JavaScript test runner.

- **Completeness** counts non-null fields within the committed rolling query window. Related attributes count current events with at least one qualifying related row. Alias coverage excludes the preferred ID itself.
- **Integrity** records SQLite integrity and foreign-key checks, reruns batch validation, checks duplicate IDs, verifies gzip lengths and SHA-256 hashes, and compares both shared browser exports with the same committed rows and bounds.
- **Validation versus coverage** distinguishes schema and consistency checks from scientific uncertainties and detection completeness. The automated test inventory reports executed cases, not line or branch coverage.
- **Refresh schedule** describes the checked-in workflow configuration. The local metadata shows the actual query checkpoint and evidence measurement time independently of any scheduled build.
- **Schema** is inspected with SQLite PRAGMAs. The browser visualizes declared keys and identifies logical view inputs separately. Hazard packages remain outside this SQLite schema.

Technical notes for other sections are maintained in [the scientific catalog](scientific-catalog.md), [tectonics](tectonics.md), [impact and hazards](impact-hazards.md), and [the laboratory](scientific-laboratory.md).
