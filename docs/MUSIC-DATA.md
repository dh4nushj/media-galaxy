# Music source review

## Last.fm

The preferred method accepts an artist/title pair or track MBID and returns similar tracks based on listening data. It needs a registered application key. These read calls need no signed user session. The documented track example contains a match of 10.95, so consumers cannot assume every response is already in the unit interval. Preserve the raw directed value and check its range before calculating routing costs. Track info includes listener and play counts, and top tags describe a track. Live response reliability and coverage require a credentialed probe. [Similar tracks](https://www.last.fm/api/show/track.getSimilar) · [Track info](https://www.last.fm/api/show/track.getInfo) · [Top tags](https://www.last.fm/api/show/track.getTopTags)

Sections 2.7 and 4 condition distribution on attribution, catalog links, licensing notices and written approval for public pages. Section 4.3 limits aggregate storage/use to 100 MB absent consent and requires HTTP-header-aware caching. Rate limits are discretionary. Commercial use needs separate terms. A key alone is insufficient evidence for publishing a static download. No project approval or configured key was found. No live crawl or Last.fm data publication was performed. [API terms](https://www.last.fm/api/tos)

## MusicBrainz

Core identifiers, recording titles and artist credits are CC0. Supplementary community data including tags have separate noncommercial share-alike terms. Public metadata reads generally need no authentication, require an identifying User-Agent and are limited to one call per second. A recording relationship is not a Last.fm similarity observation. MusicBrainz enrichment is unnecessary for the selected archive. [Data license](https://musicbrainz.org/doc/About/Data_License) · [API](https://musicbrainz.org/doc/MusicBrainz_API) · [Rate limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)

## Distributable alternative for this noncommercial pilot

MagnaTagATune provides real track metadata, clip tags and listener comparison votes. Its publisher licenses the data under CC BY-NC-SA 3.0 Unported. The City University MIRG hosts the three TSV tables with the authors’ permission. Publish the adapted catalog under that same license, credit the creators, link the license and describe modifications. Commercial distribution requires separate rights. Raw tables stay in the ignored data/raw directory. The app distributes neither audio nor artwork.

Edith Law, Olivier Gillet and collaborators, MagnaTagATune. See Law, West, Mandel, Bay and Downie (ISMIR 2009), “Evaluation of algorithms using games: the case of music annotation.” Comparison votes identify the odd clip out of a triple. A vote directly favors the other pair within that comparison. Pair evidence is symmetric and context-dependent. [Authorized archive](https://mirg.city.ac.uk/codeapps/the-magnatagatune-dataset) · [Publisher’s license](https://tagatune.org/details.html) · [License](https://creativecommons.org/licenses/by-nc-sa/3.0/) · [Comparison protocol](https://openaccess.city.ac.uk/id/eprint/5916/5/Daniel-Wolff-PhD-Thesis-Spot-The-Odd-Song-Out-updated.pdf)

## Reproduce the static catalog

The verified Linux environment used CPython 3.14.10. The app can serve the checked-in JSON without Python. From the repository root:

```sh
python3.14 -m venv .venv
.venv/bin/python -m pip install -r data/requirements-layout.txt
.venv/bin/python data/scripts/music_archive.py
.venv/bin/python data/scripts/build_music.py --limit 300 --output /tmp/music-pilot.json --report /tmp/music-pilot-metrics.json
.venv/bin/python data/scripts/build_music.py
.venv/bin/python -m unittest discover -s data/scripts
npm run data:check
```

The final build defaults to a 2,500-recording cap and writes `public/data/music-real.json` and `docs/music-release.json`. Cached inputs from the November 23, 2026 retrieval have their pinned SHA-256 digests in the importer and in each catalog’s provenance. An unchanged table requires no HTTP request. Downloads run sequentially with a 60-second request timeout and at most three attempts on transient errors. Each completed table is installed atomically. A changed source digest stops the build for review. The intermediate normalization checkpoint also verifies the importer, input digests and output digest before reuse. Re-run the same command to resume. All network calls are offline build steps.

## Identities, comparisons and metadata

The importer normalizes Unicode with NFKC, collapses whitespace and case-folds artist and title for identity. IDs hash those fields with the decoded source recording URL, falling back to source album and track number. Different excerpt offsets can resolve to the same track. Distinct recording URLs remain distinct, including versions that share an artist and title. There is no speculative merging across alternate performances. 31,382 excerpt rows resolve to 6,678 recording identities. Of 533 comparison triples, one could not map to three distinct recordings.

For each valid triple, a vote naming the odd clip favors the other pair. Sum favorable votes and all votes from triples in which that pair occurred. Retain only pairs with positive support and store both integer totals. Edge weight is their quotient, in (0, 1]. Reciprocal arcs encode the same judgment. Equal weights are ordered by target ID. Dijkstra minimizes the sum of negative log vote shares, which maximizes their product; this is a ranking heuristic for context-dependent judgments. Unit weights legitimately have zero cost. Both selection and routing read adjacency directly.

Tags combine observed excerpt annotations. The display group is the genre family with the most matching annotations across clips, using a fixed vocabulary and declaration order for ties. Six recordings lack tags and 54 lack a recognized genre. There are no release years, play counts or listener counts in the tables. The JSON stores null year and popularity; visual importance cubes each recording’s favorable vote sum divided by the maximum in the loaded catalog. This keeps mid-support nodes small in the existing glow curve. Tag membership and geometric proximity never add edges.

## Pilot selection and placement

The pilot selects the largest connected components first, breaking ties by ID, then uses a deterministic breadth-first prefix if the cap cuts through a component. This favors traversability and biases the pilot towards better-compared recordings. The release includes every supported component. Recordings without positive evidence stay out of both builds.

* **Diffusion-UMAP.** Each recording’s feature vector is its three-step distribution under a half-lazy, row-normalized weighted walk. Seeded UMAP projects these vectors to three dimensions.
* **Hierarchical.** Weighted Louvain partitions the comparison graph. A seeded 3D spring layout places communities using their aggregated inter-community edge weights. A local weighted spring layout places recordings inside each community, with radius bounded by the nearest other center. Between disconnected components, relative location carries no comparison evidence.

Both methods use seed 83, center the resulting points, scale all three axes together to radius 84 and round to four decimals. The builder prioritizes a smallest PCA share of at least 15%, then graph-neighbor recall. Recall is the per-recording fraction of its strongest up to ten observed outgoing neighbors among its ten nearest other points in 3D, averaged over recordings with positive degree. PCA shares are normalized eigenvalues of centered XYZ covariance. RMS axis ratio is the square root of the smallest/largest eigenvalue ratio. Timings cover the first layout call in a separate process per method, including lazy imports. Peak RSS covers that process including the second stability run. Build time includes verification, both trials and JSON generation from cached source tables. Measurements below are offline build measurements.

| Catalog | Method | Recall@10 | Principal variance shares | Layout seconds | Peak RSS MiB |
| --- | --- | ---: | --- | ---: | ---: |
| 300 pilot | Hierarchical | 99.67% | 36.35 / 33.54 / 30.10% | 0.21 | 96.88 |
| 300 pilot | Diffusion-UMAP | 98.16% | 42.83 / 37.33 / 19.84% | 12.49 | 384.32 |
| 844 release | Hierarchical | 99.74% | 34.71 / 33.38 / 31.91% | 1.31 | 97.59 |
| 844 release | Diffusion-UMAP | 96.17% | 43.28 / 29.56 / 27.16% | 11.40 | 396.61 |

Both methods repeated with zero maximum coordinate difference on the tested machine. The hierarchical layout won both comparisons. From the same initial camera the pilot’s community layout exposed several distinct groups across the viewport, while UMAP projected several bright groups into the same central area. The largest connected component has only 24 recordings. High recall here reflects a low-degree, fragmented graph.

## Coverage and scale limit

| Measure | Pilot | Entire comparison archive |
| --- | ---: | ---: |
| Recordings | 300 | 844 |
| Observed pairs / directed arcs | 340 / 680 | 796 / 1,592 |
| Components (weak and strong coincide) | 40 | 226 |
| Recordings with a mapped genre | 280 | 790 |
| Directed arcs between different known genre families | 472 | 1,078 |
| Minimum / median / maximum weight | .0526 / .3333 / 1 | .0526 / .3783 / 1 |
| JSON bytes / gzip bytes | 169,257 / 41,039 | 438,587 / 113,857 |
| Cached build seconds | 15.82 | 17.88 |

Release out-degree ranges from one to seven. Counts by degree from one through seven are 256, 492, 44, 45, 3, 3 and 1. In-degree matches out-degree. Of 226 components, 38 have two recordings and 130 have three. Catalog-wide journeys often have no route. Reaching 2,000–3,000 requires another licensed comparison source or authorized Last.fm access and publication rights. All 844 eligible recordings are included. The pilot measurements refer to the pilot artifact at commit `78cb07e`. The current exporter also records the layout seed and recording count in its release provenance. Full component sizes, tag group totals and measurement precision appear in the [pilot report](music-pilot.json) and [release report](music-release.json).

The static contract keeps `version: 1` and adds the `magnatagatune` source discriminator for Music. Its provenance, tags and per-edge integer evidence are required by the real-catalog validator. It verifies vote shares, reciprocal evidence, unique IDs and ordered adjacency at load. The loader also checks the requested source. A failed or mismatched real catalog enters the existing retry state. The original fixture files, including IDs and ordered weights, remain byte-identical to the renderer-refinement commit.

## Private Apple Music workflow

The private atlas runs in local Vite development mode. The public build continues to serve the MagnaTagATune release. Both private graph modes use local JSON files. The browser reads the selected file into memory and discards it on refresh. Original CSV fields, row mappings, ISRCs, Apple IDs, occurrence counts, source filenames and playlist membership are excluded from those graph files. Recording membership itself is sensitive: keep even the reduced graph local.

```sh
.venv/bin/python data/scripts/apple_import.py
.venv/bin/python data/scripts/apple_enrich.py
.venv/bin/python data/scripts/apple_graph.py
npm run dev
```

The middle command replays cached source responses with no network access. To populate or extend the cache, set `MUSICBRAINZ_CONTACT` locally to an approved contact URL or email, then run `.venv/bin/python data/scripts/apple_enrich.py --online`. This sends valid ISRCs to MusicBrainz and matched recording MBIDs to AcousticBrainz. For a recording lacking a valid ISRC, a metadata query sends artist, title and album if all are present. The contact accompanies online requests in the identifying User-Agent. Neither service needs a login. Successful responses, including empty searches, are stored with their URL and retrieval time under the ignored `data/private/apple/responses/` directory. Requests are sequential, spaced by at least 2.5 seconds, and retry transient failures up to twice with backoff. A source that continues returning 503 is deferred. Other sources can finish from the available matches. Resume later with the same command. Optional `--limit N` caps newly cached responses while still replaying existing results.

Open the printed localhost URL with `?catalog=private`, then choose **data/private/apple/hybrid.json** or **observed.json** in that directory. The picker is enabled only on a loopback development origin. The dev server denies HTTP file access to both import and private directories. The ignored `report.json` contains aggregate results and the ignored `enrichment.json` maps private IDs to confidence evidence or unresolved status. Keep these files outside static hosting.

### Recording and metadata decisions

The importer accepts UTF-8 with or without a BOM. It requires the named columns, handles quoted fields and rejects malformed row widths. It keeps the original rows separately and normalizes display strings with NFKC and whitespace folding. An ISRC must match the standard 12-character structure (or the hyphenated display format). This validates syntax, not assignment. Within exact normalized artist, title and album groups it prefers agreeing ISRC evidence, then a compatible Apple catalog ID. Unqualified duplicates with matching full metadata can merge where strong identifiers agree. Conflicting edition strings or ISRCs remain separate. Ambiguous identifier-free rows are kept separately. IDs hash the normalized identity and the selected distinguishing key. New identity evidence or a corrected title can change an ID. This is a recording catalog, and multiple recordings can represent one composition.

MusicBrainz matching requires exact normalized credited artist and title plus the supplied ISRC. A unique matching release title can disambiguate multiple candidates. The metadata-only fallback requires all three text fields and a unique candidate. Tied, truncated and unavailable responses cannot establish identity. The displayed year comes from the earliest release date for the matched recording. Positive MusicBrainz tag votes support genre-family lookup; the first recognized tag in decreasing vote order supplies the color. The report counts all recognized families and leaves missing fields unknown. ISRC allocation years, artist stereotypes and playlist frequency do not supply metadata or popularity. Core MusicBrainz metadata is CC0, while supplementary tags have separate CC BY-NC-SA terms. [Recording search fields](https://musicbrainz.org/doc/MusicBrainz_API/Search/RecordingSearch) · [Licensing](https://musicbrainz.org/doc/About/Data_License) · [Request limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)

### Relationship evidence and evaluation

* **Observed.** Match exact normalized artist, recording title and album against the pinned MagnaTagATune excerpt table. Require one-to-one recording correspondence and retain only original comparison arcs between two matched entries. Each arc carries its source, favorable votes, denominator and vote share. The source's symmetric pairs have independently stored reciprocal arcs. The ignored raw comparison metadata is optional. If it is absent, the report identifies the unavailable crosswalk.
* **Inferred.** Join accepted, uniquely represented MBIDs to AcousticBrainz low-level submission zero. Use log₂ tempo, onset rate, danceability, average loudness, dynamic complexity and chord-change rate. Normalize each dimension using the reference cohort median and interquartile range. Withhold inference for fewer than 20 complete recordings or a degenerate feature dimension. Rank by root-mean-square standardized distance. Keep up to five outgoing candidates within distance 0.55, excluding the source's credited artists and allowing at most one target per credited artist. Each directed arc carries its measured distance, provenance and rank weight `exp(-distance)`. No votes, probabilities or reverse arcs are imputed. Identical recording matches across library entries are excluded from inference. AcousticBrainz describes its feature data as CC0 and closed new submissions in 2022; coverage of later releases is limited. [Source and license](https://acousticbrainz.org/) · [Bulk feature API](https://acousticbrainz.readthedocs.io/api.html) · [Archived downloads](https://acousticbrainz.org/download)
* **Hybrid routes.** Observed evidence takes precedence for a pair present in both layers. Dijkstra operates on the resulting directed arcs. The existing log-cost transform ranks paths by a product of weights. Listener vote shares and acoustic rank weights are different scales. A hybrid path is an exploration heuristic. Thresholds and acoustic features have no listener-relevance calibration.
* **Geometry.** On supported recordings, compare weighted hierarchical placement to three-step diffusion UMAP when the graph is large enough. Layout alone uses an undirected projection with the maximum available arc weight. For each candidate also evaluate bounded partial PCA equalization. Prefer a minimum variance share of 16%, then maximize the sum of directed graph-neighbor recall at five and ten. Isolates are alphabetized by artist, album and title on 3D shelves. In mixed catalogs these occupy the outer volume, with the evidence-backed embedding in the center. Shelf position encodes catalog order. It supplies no recommendation evidence.
* **Reports.** Each mode reports outgoing degree distribution, weak/strong components, largest weak component, reachable fraction of distinct ordered pairs, five-neighbor fraction, weight distribution by source, placement recall, PCA and median nearest-other-component distance. Layout trials also measure repeated coordinate differences. Recall uses only anchors with positive out-degree and their strongest up-to-k directed neighbors. Optional agreement between observed targets and inferred top-five is defined only for anchors with both sources. Without overlapping judgments, recommendation accuracy remains unmeasured.

### Reproducible public expansion

Build any public cohort independently of private membership. Pin a licensed MusicBrainz snapshot and its checksums, an AcousticBrainz feature snapshot and a versioned genre mapping. Join by recording MBID, retain original release dates and source tag provenance, record missingness, then stratify by recorded decade and supported genre. Use a fixed hash of the MBID to order candidates per stratum, apply a documented per-artist cap, and count unique recordings toward a declared target per stratum. Report deficits instead of filling them from the private export. Publish a manifest of the selected public identifiers, weights, rules, snapshot licenses and attribution. Compare inferred rankings against independent listener judgments where available before claiming discovery quality. This expansion procedure still needs a public cohort and an evaluation sample.

## Private recommendation trial

For the separate offline listening study, see the [source rights, candidate evidence, ranking rules and review procedure](VIBE-TRIAL.md). The deployed acoustic adjacency supplies the baseline for this experiment.
