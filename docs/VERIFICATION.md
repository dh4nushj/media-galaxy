# Private Apple library preview

Verified the BOM-aware CSV import, private checkpoint replay, recording matching and both graph modes. The import directories are ignored by Git and denied by the dev HTTP server. An audit of all files in the production bundle found no private recording IDs or CSVs. The shipped public music JSON retains the SHA-256 recorded below. The checked-in tests use invented private examples exclusively.

The first online run retained completed searches when MusicBrainz repeatedly returned HTTP 503. A slower resumed run collected additional candidates, then deferred that service on further 503 responses and completed available AcousticBrainz requests. Cached-only replay works without credentials or network. The ignored local report contains match status, coverage, both directed-graph summaries, baseline layouts and measured recall. Its lower-quartile buckets are descriptive of the matched sample. The partial lookup order follows ISRC batches and can bias decade and genre coverage. Catalog representation cannot establish recommendation accuracy.

Opened the actual local hybrid JSON via the browser file picker on a loopback Vite development origin. Verified automatic title selection and traversal to the recorded first outgoing neighbor. The session made zero external requests and zero uploads. Desktop software-WebGL review used a temporary capture with recording labels masked. Reviewing the mixed layout prompted moving unconnected catalog shelves to the outer volume and reducing their display size. The existing glow shaders and camera code did not require changes.

Run the following checks after installing the documented dependencies:

```sh
.venv/bin/python -m unittest discover -s data/scripts
npm run data:check
npx --no-install tsc --noEmit
npm run lint
npm test
npm run build
PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers npm run test:e2e
```

The Playwright configuration serves the release on port 4173 and the private development workflow on 4174. Browser checks include private file selection, search, the empty connection state, an unreachable destination, denial of HTTP reads of invented private inputs and the production restriction. The existing public, fixture, mobile and Journey regressions are included. The [private workflow](MUSIC-DATA.md#private-apple-music-workflow) documents resumption.

# Real music archive release

The default Music catalog contains 844 MagnaTagATune recordings, 796 listener-compared pairs, 1,592 reciprocal directed arcs and 226 components. The 300-recording pilot passed production-browser traversal before bounded expansion. Both builds used only the three cached, checksummed metadata tables. Stable IDs, original vote counts, their denominators and paired directions are present in the served artifact. No source key is required for this archive.

| Release check | Result |
| --- | --- |
| Graph-neighbor recall@10, hierarchical / diffusion-UMAP | 99.74% / 96.17% |
| Selected 3D layout, principal variance shares | 34.71%, 33.38%, 31.91% |
| Selected layout, minor/major RMS axis ratio | 0.959 |
| Recordings with mapped genres | 790 of 844 |
| Static JSON / gzip | 438,587 / 113,857 bytes |
| Build using cached raw tables | 17.88 seconds |
| Independent second build after resuming the normalization checkpoint | Identical JSON under byte comparison |
| Release JSON SHA-256 | `8dcc78ab2fe62de712eccfaf74ed64c07caaebcb03be04a2528b2987af24f6bf` |

Release timings were measured on Linux x86-64 with Python 3.14.10 and the pinned layout dependencies. The separate-process RSS, runtime, stability and graph coverage reports are in the [data guide](MUSIC-DATA.md) and [machine-readable release metrics](music-release.json). The synthetic feature-space recall numbers in the historical report below use a different reference graph.

The browser review rendered both pilot layouts at 1280×800 through Chromium software WebGL. The expanded graph initially showed merged foreground highlights. Using a cubic mapping for normalized favorable-vote activity restored visible dark gaps around smaller objects in the second capture. This change affects the real catalog’s display scale. Selection and paths still read the original vote-share adjacency. No hardware GPU timing was collected.

### Reproduction and checks

```sh
.venv/bin/python data/scripts/build_music.py --limit 2500 --report docs/music-release.json
.venv/bin/python data/scripts/build_music.py --output /tmp/music-release-rebuilt.json --report /tmp/music-release-rebuilt-report.json
cmp public/data/music-real.json /tmp/music-release-rebuilt.json
.venv/bin/python -m unittest discover -s data/scripts
npm run data:check
npx --no-install tsc --noEmit
npm run lint
npm test
npm run build
PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers npm run test:e2e
```

TypeScript, ESLint and the production build passed. The final runs passed 29 Vitest cases, 12 Python cases and 12 Playwright cases. Real-data browser coverage includes credits and browsing at 360×800 with reduced motion, plus rejection and successful retry of a synthetic file served at the real-data URL.

The original two fixtures still reproduce exactly, each with 126 nodes and 630 directed edges. Python tests use invented tables to exercise parsing, normalization, alternate identities, vote aggregation, retries, failed checksums and restart behavior. Vitest checks the packaged real catalog, invalid evidence, a stable ID lookup and the expected weighted two-hop route from “Southbound” to “Maaz zami”. The production-browser test follows the same route, visits an intermediate recording, inspects the destination and switches to Movies. It also checks for external requests during exploration.

## Historical synthetic bloom and spatial distribution refinement

Verified against commit `afc2d14` using the production bundle. Both 126-object catalogs share the same synthetic geometry. Comparing the parsed artifacts after removing only the position field confirmed identical IDs, metadata, adjacency order and weights in both catalogs.

## Measurements

| Metric | Baseline | Refined |
| --- | ---: | ---: |
| X range | −98.49 to 97.08 | −72.06 to 72.02 |
| Y range | −61.65 to 60.27 | −75.51 to 58.90 |
| Z range | −16.90 to 15.80 | −59.84 to 66.11 |
| Principal variance fractions, descending | 71.88%, 26.69%, 1.43% | 37.28%, 35.76%, 26.96% |
| Feature-neighbor recall@10 | 0.7905 | 0.9127 |
| Fixed baseline home projection, minor/major RMS extent | 0.608 | 0.845 |
| Fixed baseline edge-on projection, minor/major RMS extent | 0.260 | 0.776 |

Run `python3 data/scripts/measure_layout.py` from the checkout. PCA uses centered, unweighted world positions. Recall averages the fraction of each point’s ten Euclidean nearest neighbors in canonical feature space found among its ten nearest in display space. It excludes the point itself. The stored graph has five outgoing edges per object. The diagnostic derives ten reference neighbors directly from the underlying features.

The baseline multiplied the feature axes by 110, 67 and 50 even though the third feature already had much lower variance. The original positive-Z camera showed the broad face of this shallow arrangement. Orbiting 87.2° horizontally and 11.6° vertically exposed the compressed depth. The projection ratios above use identical perspective cameras at distance 150 for both sets of coordinates and include all projected centers before viewport cropping. This isolates the layout effect from the change in home orientation. The aspect-correct perspective camera itself did not distort the axes.

The new fixture applies one rigid tilt per radial community about its local tangent through the shared origin. A single world scale of 84 preserves distances inside each community up to rounding. The crossover object stays at the origin. Original feature distances still determine every edge. The resulting volume retains the original community structure while admitting different overlaps from different directions.

## Rendering and visual review

Removed the shader’s disc mask, simulated surface normal, limb and bands. Three continuous Gaussian lobes form a pale inner source, colored glow and faint extended halo within the existing billboard footprint. There is no interior radius at which the shader switches materials. Exposure compresses the linear emission before sRGB encoding. Screen blending on the opaque canvas keeps overlapping sources bounded. The shader emits its color contribution directly with a matching fading alpha and no extra source-alpha multiplication. Media still render in one instanced draw with no fullscreen bloom pass.

Captured the baseline and revised app at 1440 × 900 with the same orbit gesture and two zoom-in clicks. The first revised pass removed the visible rims in the zoomed view and dispersed the edge-on column. The rotated view separated the major color groups more clearly than the first candidate home view. The final framing uses −112° azimuth and 23° elevation and gives more color to the center of each glow. The final home and orbit captures show the communities changing their apparent order, with dark gaps and individual light sources still visible. Also inspected the selected, route and mobile compositions.

| Desktop view | Baseline | Refined |
| --- | --- | --- |
| Home | [Before](screenshots/before/desktop.png) | [After](screenshots/desktop.png) |
| Orbit | [Before](screenshots/before/rotated.png) | [After](screenshots/rotated.png) |
| Selection | [Before](screenshots/before/selection.png) | [After](screenshots/selection.png) |
| Zoom | [Before](screenshots/before/zoomed.png) | [After](screenshots/zoomed.png) |

## Checks

- `npx --no-install tsc --noEmit`, `npm run lint` and `npm run build` passed.
- `npm run data:generate` and `npm run data:check` reproduced both fixtures.
- `npm test` passed all 27 cases. `.venv/bin/python -m unittest discover -s data/scripts` passed all four fixture tests, including volumetric spread, recall and rigid community geometry.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers npm run test:e2e` passed all nine tests, exercising picking, typed focus, neighbor traversal, trail navigation, weighted paths, Journey playback, mode switching, touch emulation and fallback states.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers node scripts/capture.mjs` produced the screenshots. Chromium 159.0.8154.6 reported ANGLE Vulkan through SwiftShader. Physical GPU performance and large-catalog frame times were not measured.

---

# Immersive redesign verification

The production bundle was served locally and exercised with Playwright 1.65.1 and Chromium 159.0.8154.6. WebGL reported ANGLE Vulkan through SwiftShader. The two checked-in fixtures each contain 126 objects and 630 outgoing similarity links in total. They retain their original coordinates and adjacency.

## Reproduction and results

| Command | Verified outcome |
| --- | --- |
| `npm run data:generate` and `npm run data:check` | Both fixtures regenerated deterministically with normalized synthetic popularity. |
| `npx --no-install tsc --noEmit`, `npm run lint`, `npm run build` | TypeScript, ESLint and the static production build passed. |
| `npm test` | 27 Vitest cases passed, including fuzzy ranking, legacy data, edge validation, weighted routes, disconnected nodes and asymmetric reachability. |
| `.venv/bin/python -m unittest discover -s data/scripts` | Both generator tests passed. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers npm run test:e2e` | Nine tests passed against the production build. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers node scripts/capture.mjs` | Captured five production views. The script reports the browser version and graphics renderer. Omit the environment variable when Chromium is installed in Playwright’s default location. |

The browser tests cover canvas picking, movement toward a matched object, immediate typing, timeout and fresh queries, typo tolerance, no match, modifier keys, editable elements and composition events. They also exercise per-medium state, linked traversal, trail backtracking and clearing, destination choice, instant paths, automated stops, pausing, skipping, inspection and exit. A disconnected test catalog exercises recovery from an unreachable destination. Touch-emulated browsing, reduced-motion settings, stale loads, retry, empty data and a forced WebGL fallback are covered.

## Visual review

Compared the actual running galaxy against the supplied second reference. The first pass established a full-viewport field with warm and cool regions, white-hot cores and floating titles. Selected neighbors were too similar in size to the focal object. The second pass separated their size limits, deepened limb shading and dimmed unrelated objects. Narrow-screen captures exposed labels close to bright neighboring cores. The final pass checks alternative label positions against projected cores, recalculates text bounds on resize and allows six visible labels on narrow screens. Route captures also prompted culling unrelated labels during journeys and instant paths.

[Desktop overview](screenshots/desktop.png) · [Selected object](screenshots/selection.png) · [Instant Path](screenshots/path.png) · [Mobile overview](screenshots/mobile.png) · [Mobile selection](screenshots/mobile-selection.png)

Desktop captures are 1440 × 900. Mobile captures are 390 × 844. The capture script uses reduced motion to produce settled views. The browser suite also exercises animated focus under the default motion preference.

## Findings and limits

A search test initially exposed an ambiguous shared title word being promoted as an exact artist match. Restricting the representative-item bonus to creator entries corrected the ranking. All final checks passed.

The trail and selection persist per medium for the current session. The fixtures are fictional. Physical GPU and handset performance, physical IME behavior, production catalog rights, and the 2k–20k frame-time matrix remain unverified.

---

# Foundation verification

Verified in the local Linux checkout with Node 22.23.1, npm 10.9.8 and Python 3.14.10. The Python project declares 3.11 as its minimum. The browser suite used Playwright Chromium headless shell with software WebGL. These checks establish behavior on this environment. They provide no hardware rendering benchmarks.

## Commands and outcomes

| Command | Outcome |
| --- | --- |
| `git status --short --branch`, `git log -1 --oneline`, `rg --files --hidden`, `git var GIT_AUTHOR_IDENT` | Found an initialized repository with no commits or source files and a configured author. |
| `python3 -m venv .venv` | Created the ignored standard-library pipeline environment. |
| `npm install --fetch-retries=1 --cache /tmp/media-galaxy-npm` | Installed dependencies. Initial audit identified three development dependency advisories. |
| `npm audit --json --cache /tmp/media-galaxy-npm` | Identified Vitest, its mocker and worker pool. Updated Vitest to a patched version. |
| `npm install --legacy-peer-deps --cache /tmp/media-galaxy-npm` | Reconciled the updated manifest after npm's direct update failed. Reported zero known vulnerabilities. |
| `npm ci --offline --cache /tmp/media-galaxy-npm` | Verified clean installation from the lockfile without legacy peer resolution. npm emitted an ESLint 9 deprecation notice. |
| `python3 data/scripts/artwork.py` | Generated the original starfield and ringed-planet illustration. |
| `npm run data:generate` and `npm run data:check` | Generated both compact catalogs and verified byte-for-byte reproduction. Each contains 126 items and 630 directed edges. |
| `.venv/bin/python -m unittest discover -s data/scripts` | Two tests passed, covering deterministic generation and agreement of weights and neighbor rankings with the feature distances. |
| `npm run lint` and `npm test` | ESLint passed. All 14 Vitest cases passed. |
| `npm run build` | TypeScript checking and the Vite production build passed. Renderer and Three.js code load separately from the initial UI. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers npx playwright install chromium --only-shell` | Downloaded the Chromium test browser. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers npm run test:e2e` | All five browser tests passed against the production build. Coverage includes WebGL picking and traversal, switching catalogs, keyboard search, error recovery, empty data, stale loads, narrow layout, reduced-motion settings and fallback navigation. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/media-galaxy-browsers node /tmp/media-galaxy-review.mjs` | Temporary local review script captured the initial atlas at 1440 × 900 and 390 × 844. Inspected both sizes, corrected sprite alpha and narrow-screen label overlap, then inspected fresh screenshots. |

## Recovered failures

- The sandbox blocked registry and Chromium CDN lookups. Approved downloads succeeded. The sandbox also blocked esbuild's clean-install subprocess and the browser test server. Both completed with scoped execution approval.
- npm's first direct Vitest update failed in its dependency resolver with an edgesOut error. Updating the manifest, regenerating the lockfile and testing a normal clean install resolved it.
- TypeScript initially rejected an untyped canvas receiver in the fallback test. Adding its receiver type fixed the build.
- Playwright initially rejected a JSON fixture import before discovering tests. Adding the JSON module import attribute fixed discovery.
- The early build warned about the renderer chunk size. The final build separates the cacheable Three.js library from renderer code and completes without a chunk-size warning.
- The offline cache initially lacked the source formatter. A one-off Prettier download formatted the sources and tests without changing runtime dependencies.

## Pending verification

The 2k, 5k, 10k and 20k performance matrix, physical GPU and touch-device testing, and real catalog rights review belong to later milestones. [The plan](PLAN.md) lists their acceptance criteria.

## Lighting and close orbit verification

At 1240 × 800, compared masked local-file overview, central cluster, connected selection, closest orbit, reset, and public overview captures. Reviewed the public view at 390 × 844 as well. The central 620 × 400 crop of the same three-step cluster zoom contained 14,437 near-white pixels before tuning and 2,579 after (all RGB channels at least 220). The outer indexed recordings remained individually visible. The selected core and its connection lines remained visible at the new 2.5-unit orbit floor. Returning to the overview restored the full shell.

The renderer retains one instanced media draw. Middle and outer emission coefficients changed from 0.72/0.065 to 0.38/0.031, with radial falloff exponents moving from 37/7.5 to 49/11.5. Core emission changed from 2.1 to 1.86 and the white mix from 82% to 62%. The sprite diameter multiplier is 0.87, with projected limits of 210/260 CSS pixels for ordinary/selected stars (previously 450/680). A near-plane fade eases crossings and the depth gain ranges from 0.48 to 1.06. Screen blending and the local exponential exposure curve are preserved.

A Chromium SwiftShader overview microbenchmark timed 60 renderer submissions after six warmups, each synchronized with a single-pixel readback. Median/p95 were 18.7/20.8 ms before and 15.4/17.0 ms after, with three overview draw calls in both runs. These are software-renderer samples, not hardware FPS measurements.

### Constellations and input

Verified artist and album overlays in the actual loopback private preview with recording labels masked. Checked the rendered line buffer contained one segment per other group member, returned to zero after clearing selection, and compared every instanced center coordinate before and after. The mobile album browser supported drill-down and touch selection with clearance between the inspector and camera dock. The browser suite exercised selection through punctuation-insensitive search, album filtering, empty-space clearing and an unreachable destination between members of the same constellation.

A separate touch-input check measured an orbit radius of 156 at home, 137.26 after a wheel event and 76.25 after an emulated two-finger spread. The pinch kept the target and did not select a recording. The private and public source catalogs were kept outside the change set.

Final checks passed with TypeScript, production build, ESLint, 34 Vitest cases, 18 Python tests, both deterministic fixture checks and all 15 Playwright cases.

## Offline recommendation study

The private comparison was generated from the deployed adjacency, cached recording metadata, versioned AcousticBrainz outputs and bounded ListenBrainz Labs recording queries. The resulting review lists, collection counts and pair-level measurements are in the ignored private study directory. No listener judgments were entered. [Method, sensitivity measurement and blind evaluation commands](VIBE-TRIAL.md)

TypeScript checking and the Vite production build, ESLint, 34 Vitest cases, deterministic synthetic fixture verification and all 15 Chromium Playwright tests passed. Browser coverage includes public archive traversal, weighted journeys, mobile discovery and rejection of private-file HTTP requests. All 30 Python tests passed, including source parsing, missing evidence, directional provenance, candidate diversity, abstention, rank order, offline study regeneration and persistent blind feedback. The production bundle was checked for private recording IDs and review artifacts. The catalog JSON and rendering code remained byte-identical to the pre-trial revision.

### Catalog Manager and expansion checks

A disposable, initially empty library exercised the loopback service through Chromium. The transaction imported a repeated row, resumed a frozen request after a page reload, validated and accepted an invented response, and exported its graph. Removing an edge survived rebuilding and reloading. Undo restored it. A separate user-authored objective survived another rebuild. The permanent Python tests also cover a later AI generation that drops a previously removed pair. Private visual captures live under the ignored curation directory.

An invented catalog grew from 1,300 to 2,000 recordings through an import containing 700 new rows and 150 existing rows. Incremental preparation preserved the accepted lists for all 1,300 earlier seeds. The expanded fixture produced 10,000 directed edges. Two layout builds in the same worker produced identical graph bytes. The first export took 21.98 seconds and the second took 5.15 seconds with Python 3.14 and one OpenBLAS thread.

A separate Chromium 159.0.8154.6 renderer test used the application's Three.js scene with 2,000 invented stars and five directed destinations per star, in overview. Each sample rotated the scene, drew it and synchronized with one pixel readback. The table gives draw-and-readback time over 60 samples after six warmups, on Linux with ANGLE Vulkan SwiftShader. The smaller viewport used touch and mobile emulation on the same machine.

| Viewport | Median | 95th percentile |
| --- | ---: | ---: |
| 1440 × 900 | 27.0 ms | 29.5 ms |
| 390 × 844 | 21.4 ms | 23.7 ms |

The measurements cover software-rendered overview frames. Physical handset performance, sustained interaction frame rates and authenticated Apple playlist calls remain unmeasured. Provider fixtures exercise paginated lookup and unavailable entries.

The final run passed 63 Python tests, 36 Vitest tests and 20 Playwright tests, plus lint, the TypeScript and production build, and the tracked fixture check. All private curation receipts replayed successfully. The rebuilt graph retained every original directed recommendation with its original weight, ranks, explanations and receipt references. Two independent private graph builds were byte-identical. Both legacy graph files matched their recorded checksums.
