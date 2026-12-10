# Static build and catalog retention

From the repository root, with Python, Node 24 and curl:

~~~sh
python build_site.py --data-dir data --site _site
python -m pip install playwright==1.65.3
python -m playwright install chromium
python tests/browser_smoke.py --site _site --prefix /seismic-data-pipeline/ --full
~~~

Use an empty staging directory per build. The builder copies the current static source, generates the rolling catalog, homepage briefing and event dossiers, refreshes the four featured hazard packages and the historical sequence windows, and exports the evidence and event coverage index. It verifies required files, matching catalog exports, SQLite integrity, archive checksums and both unit suites before packaging. Snapshots are reproducible from the same checkpoint and upstream product revisions; USGS update times and export measurement timestamps naturally change between executions.

## Recover catalog history

~~~sh
python catalog_checkpoint.py save data/catalog.db checkpoint/catalog-checkpoint.zip
python catalog_checkpoint.py restore data/restored/catalog.db checkpoint/catalog-checkpoint.zip
python build_site.py --data-dir data/restored --site _site_incremental
~~~

Checkpoints use SQLite's backup API, include a schema version, cutoff and SHA-256, and are verified before installation into an empty destination. Keep a copy of the ZIP outside Git and independently of any Actions storage. The ZIP holds the rolling warehouse and its raw response and revision archive. Historic hazard and laboratory packages are regenerated from USGS; their side archives are outside the checkpoint.

Scheduled Pages runs require the existing explicit publication flag and default branch. The preferred free recovery path uses the private GitHub repository named by `CATALOG_CHECKPOINT_REPOSITORY`. The private `checkpoint-store` release keeps a verified `catalog-checkpoint-seed.zip` plus the three latest scheduled checkpoints. Store a fine-grained token scoped only to that private repository with Contents read/write as the public repository's `CATALOG_CHECKPOINT_TOKEN` Actions secret. With this path configured, the archive is uploaded only to the private store and the build fails closed if the store is inaccessible. Without it, the workflow tries a configured private S3 object, then an Actions artifact. A run with neither fails before ingest unless an operator explicitly permits bootstrap in a manual run. Artifacts are configured for 30 days and may expire or be deleted. An optional durable store uses repository variables `CATALOG_CHECKPOINT_S3_URI` (an exact `s3://bucket/key`), `CATALOG_CHECKPOINT_AWS_ROLE`, and `CATALOG_CHECKPOINT_AWS_REGION`. Configure a private versioned bucket, a default-branch OIDC trust, and only the needed List/Get/Put permissions. For long-term retention without S3, keep a portable checkpoint separately, and restore it locally or place it in the configured store before resuming scheduled builds. GitHub hosting and S3 credentials are not needed to verify the build locally.

See [asset attribution and reuse](../web/ATTRIBUTION.md). New upstream products with separately credited material require a product-level reuse review.


## Initial deployment checklist

1. Build a complete candidate and run the prefixed browser smoke test. Retain the checked ZIP separately from the candidate. A ZIP saved by `catalog_checkpoint.py` is suitable for initial seeding.
2. After publication approval, select GitHub Actions as the Pages build source. To preserve this Observatory's existing recorded revisions, seed the verified ZIP in the private GitHub backup release and configure the scoped Actions secret before dispatch. If using the optional versioned S3 path, verify access with the default-branch OIDC role. If intentionally starting without prior Observatory history, dispatch with the bootstrap input enabled.
3. Set `ENABLE_SEISMIC_PAGES=true` and dispatch **Refresh USGS catalog and deploy Pages** from the default branch. Review completed checks, artifact creation, and the deployed HTTPS URL. Confirm the live root, Monitor, example event, Ridgecrest products and both Ground Failure legends, the historical laboratory sequence, and Data & Methodology evidence.
4. The schedule is `23 */3 * * *`, every three hours at minute 23 UTC. A successful scheduled refresh uses the newest available validated checkpoint and publishes only after the complete build and browser check pass. A scheduled run with no checkpoint stops. If a backup expires or the configured store becomes unavailable, restore a retained verified ZIP before resuming. The previous successful Pages build continues serving.
5. Verify the first subsequent scheduled run and updated on-page catalog cutoff. GitHub can delay schedules, and endpoint outages can prevent a refresh. The cutoff indicates the actual coverage.

The Pages artifact contains browser JSON, aggregate build verification, and permitted visual assets. SQLite, exact archived upstream response bodies, and checkpoint ZIPs are operational evidence outside the site. Workflow artifacts are governed by repository access and retention settings. The durable S3 path requires separate provisioning and live verification.
