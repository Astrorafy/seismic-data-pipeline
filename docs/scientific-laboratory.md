# Scientific Laboratory

Local route: `/lab/`. Links can open individual experiments using `?experiment=energy`, `waves`, `stations`, `interior`, `aftershock` or `frequency`.

## Run with observations

~~~sh
python lab_export.py
python analysis_export.py
python -m http.server 8877 --bind 127.0.0.1 --directory web
~~~

The first command obtains separately attributed, 30-day historical ComCat windows around the 2019 Ridgecrest and 2018 Anchorage earthquakes. Each window is limited to M2.5 and above within 100 km of its mainshock. Files contain the queries, preferred origin and magnitude records, and retrieval time. The generated files are gitignored. The Frequency–Magnitude tab reuses the existing analytical snapshot, whose start and end may change when regenerated. Both observation experiments load data on demand. The four simulations require no catalog downloads.

## Scientific methods

| Experiment | Calculation and assumptions |
| --- | --- |
| [Seismic energy](https://www.usgs.gov/programs/earthquake-hazards/earthquake-magnitude-energy-release-and-shaking-intensity) | Uses the USGS moment-magnitude relationship log₁₀(E/J) = 5.24 + 1.44 Mw. Relative energy is 10 raised to 1.44 times the magnitude difference. The empirical relation estimates radiated seismic energy. |
| [Wave propagation](https://www.earthscope.org/what-is/seismology/) | Constant P and S speeds along a common straight path give arrival times d/v. Particle displacements illustrate parallel P motion and transverse S motion. Animation time and particle amplitudes are scaled. |
| [Epicenter location](https://www.usgs.gov/programs/earthquake-hazards/science-earthquakes) | S–P lag gives station radius in a homogeneous flat model. A linear circle solution initializes a least-squares fit to radial residuals. Degenerate station geometry is rejected. Source and picks are simulated. |
| [Earth interior](https://doi.org/10.1016/0031-9201(81)90046-7) | Geometric rays preserve p = r sin(i)/v across concentric constant-velocity shells. The shell path is straight, has a closest approach of pv, and reflects at modeled critical interfaces. Direct S cannot transmit through the liquid outer core. The approximate observed shadow zones are shown separately from the solver and describe direct arrivals. [USGS shadow-zone illustration](https://www.usgs.gov/media/images/shadowzonegif) |
| [Aftershocks](https://doi.org/10.1029/2004GL019808) | Filters historical observations by elapsed days, great-circle distance and reported magnitude. A modified Omori model with fixed c = 0.1 days integrates expected counts in exact one-day intervals. A bounded likelihood search estimates p with normalization over the included window. The fit requires at least 30 events, seven fitted days and three occupied days. Catalog detection can be incomplete, and the space–time window can include unrelated background events. |
| [Frequency–magnitude](https://doi.org/10.1002/2015JB012719) | Rebins magnitudes to a 0.1 grid and uses the geometric likelihood for a discretized Gutenberg–Richter tail. It conditions on the user-selected Mc and one magnitude method. It requires 50 retained events, five occupied bins and a span of ≥0.5 magnitude units. These checks do not establish completeness or independence. The app also identifies partial UTC observation days. |

Run calculation tests with `node --test tests/lab_science.test.mjs`.
