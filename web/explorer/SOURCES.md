# Earth Explorer prototype

Serve the existing web folder and open the explorer route.

~~~shell
python -m http.server 8877 --bind 127.0.0.1 --directory web
~~~

Open [Earth Explorer](http://127.0.0.1:8877/explorer/) or open [directly in 2D](http://127.0.0.1:8877/explorer/?view=2d). If the shared snapshot is missing or stale, run `python pipeline.py` before loading the page. The explorer reads the existing snapshot and requires no separate ingestion process.

## Sources and methods

- **Selection summary.** Counts, strongest event, median depth, and distributions describe the events currently visible after date and timeline selection. Distribution bars show the share of that selection. The busiest UTC day is based on catalog counts and ties show the earliest day.

- **Earthquakes.** The existing project snapshot is derived from the [USGS Earthquake Catalog](https://earthquake.usgs.gov/fdsnws/event/1/). Dates and timeline bins use UTC. The outer dates of the snapshot can be partial days.
- **Seismic density.** Each event contributes one count to a 2° coordinate bin. Both views smooth the weighted bin centers over spherical distance with a 2.4° Gaussian bandwidth and truncate contributions beyond three bandwidths. A teal-to-warm sequential palette and a power stretch (exponent 0.30) bring out smaller concentrations. Near-zero values fade into the basemap. The legend uses the same colors and opacity and labels percentages of the peak within the current date selection. These values describe relative catalog concentration. They do not estimate seismic hazard, future earthquake probability, or comparable rates across selections.
- **Magnitude and depth.** Magnitude uses the USGS preferred estimate. Increasing circle sizes and a cool-to-warm palette show magnitude bands. Equal-size circles with dark outlines show reported depth in km: Limestone below 70 km, Olivine from 70 to below 300 km, and Copper at 300 km and above. Both views plot epicenters at the surface.
- **Imagery.** NASA Earth Observatory, [Blue Marble Next Generation with Topography and Bathymetry, December 2004 composite](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/). The global JPEG was resized to 2048 × 1024 for browser use. It is a historical composite.
- **Plate boundaries.** Peter Bird (2003), [An updated digital model of plate boundaries](https://doi.org/10.1029/2001GC000252). [GeoJSON conversion](https://github.com/fraxen/tectonicplates) by Hugo Ahlenius / Nordpil with GeoJSON prepared by csterling, licensed under [ODC Attribution 1.0](https://opendatacommons.org/licenses/by/1-0/). The independent overlay shows labeled subduction segments as solid lines and unclassified segments as dashed lines.
- **Globe.GL.** The local browser bundle is the pinned [2.46.2 npm distribution](https://www.npmjs.com/package/globe.gl/v/2.46.2), distributed with the [upstream MIT license](assets/globe.gl-LICENSE). The globe loads this bundle from the same host as the app.
