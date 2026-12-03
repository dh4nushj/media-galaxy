# Media Galaxy progress

## Local movie curation complete · 2026-12-02

All 4,000 movies have been reviewed. The 60 local receipts cover all 3,512 imports. Batches 38–60 account for the final 1,172 reviews and 1,938 judgments. Across the imported titles, 3,115 received recommendations and 397 have recorded abstentions in both categories. There are no pending batches.

The rebuilt graph contains 8,884 editorial judgments and 12,002 distinct directed links. The import review contributed 3,340 atmosphere and 3,104 discovery judgments, adding 6,417 distinct links. All 2,140 original curated links and all 3,445 community links retain their baseline evidence. There are 391 isolated titles, down from 2,939. The largest weakly connected component contains 3,589 titles and the largest strongly connected component contains 1,480. These figures describe coverage and reachability. Recommendation quality has not undergone an independent evaluation.

Two builds produced SHA-256 `ce8fb00a2fa4f992a4b7000a4f22a8f189068e58adc7096455041ea4e44e568e`. The audit checked all movie positions against the baseline, verified directed destinations and replayed the accepted receipts. The private music graph retained its established hash, 1,307 recordings and 5,993 links. A 1280 × 800 reduced-motion Chromium comparison against `43b69c9` produced identical music overview canvas pixels.

Verification passed for 72 Python tests, 45 frontend tests, 30 Playwright tests, lint, TypeScript, the production build and deterministic public fixtures. Separate desktop and mobile checks loaded the private 4,000-title galaxy, previewed a community recommendation and explored its destination's editorial recommendations. Private receipts and the graph remain in the ignored local movie directory. The final audit is in `data/private/movies/editorial/progress.json`.

## Curated Movie Universe · complete

The Movies switch loads 488 public works. All 61 recommendation receipts were recovered and verified. All 488 titles have three atmosphere and two discovery judgments. The 2,140 distinct directed links form one strongly connected component. There are no pending batches. The optional title remembered as “you can see everything” awaits identification by the user.

The catalog and receipts were checkpointed in `d95bac8`. Individual film genre credits and the final two film runtimes were checkpointed in `1179959`. Source notes and the deterministic check command are in the [cinema checkpoint](../data/cinema/README.md).

Verification passed for 42 frontend unit tests, 25 browser tests, 66 Python tests, lint, TypeScript, production build and deterministic fixture and cinema checks. The private music graph matched its established SHA-256 and its 1,307-star overview canvas was pixel-identical to `2b75339` at 1280 × 800 with reduced motion under Chromium 159 and SwiftShader. Saved public movie captures show the [overview](screenshots/cinema.png), [recommendation preview](screenshots/cinema-preview.png) and [mobile details](screenshots/cinema-mobile.png).

## Apple URL import follow-up

Album and song share URLs now support credential-free extraction through iTunes ID lookup and independently matched MusicBrainz recording metadata. Public playlist membership requires the official authenticated API. CSV, playlist text and manual entry remain available. A read-only Indian storefront smoke test returned 22 album songs, of which 10 had an eligible independent match, and verified a one-song import. Verification passed with 66 Python tests, 36 frontend tests, 21 Playwright tests, lint, production build and fixture checks. Live authenticated playlist verification requires a developer token. The stable usage instructions are in the [Catalog Manager guide](../README.md#local-catalog-manager).

## Catalog Manager handoff · 2026-11-28

**Current phase** — Complete. All seven requested phases have implementation and verification checkpoints. No code change or curation batch is pending.

| Phase | Saved result | Commit or checkpoint |
| --- | --- | --- |
| Catalog Manager | One-command loopback manager with preview, deduplication, explicit confirmation and graph reload. | `4ce703a` |
| Apple import | Storefront playlist and song links, pagination, availability checks, independent CSV or playlist-text matching, and manual entry. | `86b17a0`, `b2a7b72` |
| Incremental curation | Full-roster prompt and JSON export, resumable batches, response validation, atomic receipt import and optional seed refresh. | `e4c9f73`, `4ce703a` |
| Semantic recovery | 98 of 129 isolates connected. The current graph has 1,298 recordings and 5,946 directed recommendations, including all 5,829 original edges. All 21 accepted receipts replayed. | Ignored `data/private/apple/curation/rescue/verification.json` and `curation/manifest.json` under the private Apple library |
| Remaining isolates | 31 reviewed abstentions. Five placements use matching artist or album credits and 26 use open space. The inspector explains the placement. | `4ce703a`, `bf678f6` |
| Personal editing | Directed additions, removal across refreshes, restoration, per-source undo and separate user provenance. | `4ce703a`, `a515938` |
| Scale and isolation | Invented imports expanded 1,300 to 2,000 recordings, preserved existing recommendations and produced repeatable graph bytes. Desktop and mobile-emulation captures verified the real private UI. | `b4b3d83` |

**Verification already completed.** 63 Python tests, 36 Vitest tests, 20 Playwright tests, lint, TypeScript, production build and fixture checks passed. The private graph SHA-256 matches its saved recovery report. The original acoustic and observed graphs matched their checksums. See the [verification record](VERIFICATION.md#catalog-manager-and-expansion-checks).

**Known limits.** Live authenticated Apple playlist verification needs a MusicKit developer token. Offline fixtures cover the documented endpoint. Spotify URL lookup is excluded from the AI workflow under Spotify's platform policy. Physical handset and hardware-GPU timings remain unmeasured.

**Next step.** The next operation requires the user's chosen playlist or export. Run `npm run catalog`, open **Catalog Manager → Add recordings**, preview the import and confirm the new rows. Use **Curate library → Next uncurated recordings** for those additions. The 31 remaining isolates have recorded reasons and are already reviewed. [Import, curation and editing instructions](../README.md#local-catalog-manager)

## Earlier checkpoints

1. Reviewed source semantics and rights in MUSIC-DATA.md. Last.fm key and public-page approval are unavailable. Selected the noncommercial, share-alike MagnaTagATune archive. Confirmed all three metadata URLs and downloaded them only under ignored data/raw. No large crawl. Next stage: validate checksums, aggregate comparison evidence and measure source coverage before selecting a pilot.

2. Implemented the sequential, checksummed archive downloader and deterministic normalizer. Verified 31,382 excerpt rows, 6,678 recording identities, 533 comparison rows and 844 recordings with positive pair evidence. One unresolved/self triplet was omitted. Six Python tests passed. The per-table atomic cache resumes interrupted downloads at file boundaries. Rebuild the intermediate checkpoint with `.venv/bin/python data/scripts/music_archive.py`. Next: select a bounded connected-first pilot, compare two layouts and package the chosen positions.

3. Built and measured a 300-recording pilot from verified cached tables. It contains 680 arcs in 40 connected components. Hierarchical Louvain layout was more volumetric and preserved more observed neighbors than diffusion-UMAP. Both repeated exactly after coordinate rounding. Full statistics are in docs/music-pilot.json. The entire source supports only 844 distinct recordings with positive evidence, so 2,000 is unreachable from this archive. At this checkpoint the 300-recording build was the default. For a pilot rebuild on the current branch use the separate output paths in MUSIC-DATA.md. Next: load public/data/music-real.json by default, retain ?catalog=synthetic, inspect both layouts, and verify browser traversal before bounded expansion.

4. Integrated the pilot as the default Music atlas, with a public attribution link, source-specific evidence validation and unknown metadata represented explicitly. Open `?catalog=synthetic` for the original music fixture. Movies continue to use their original fixture. Both layouts were rendered at the same camera and inspected in Chromium with software WebGL. The hierarchical layout separated small groups across the viewport; diffusion-UMAP concentrated bright, overlapping groups near the center. The integration checks use Rapoon’s “Southbound”, its 22/25 observed connection to “Umi no kami ni kansha”, and the two-link route to “Maaz zami”. TypeScript, build, lint, 29 Vitest cases, eight Python cases and deterministic fixture checks passed. The first browser run caught an absolute-URL expectation in the new test; production serves a relative credits URL for subdirectory hosting.
   All nine existing browser cases passed, and the corrected real-data browser case passed on rerun. Next command for bounded expansion: `.venv/bin/python data/scripts/build_music.py --limit 2500 --report docs/music-release.json`.

5. Expanded to all 844 supported recordings, measured both embeddings again, verified the normalized checkpoint and independently reproduced the release JSON byte for byte. The selected layout retains 99.74% of actual neighbors at ten. The release weighs 113,857 bytes gzip and contains 1,592 arcs in 226 components. Inspected the release via Chromium software WebGL, adjusted real comparison-activity scaling and checked the rendered result. Final checks passed: TypeScript, ESLint, production build, both deterministic fixture checks, 29 Vitest cases, 12 Python tests and 12 Playwright tests. The source covers fewer than 2,000 tracks with observed comparisons. Last.fm still requires credentials and appropriate publication rights; no Last.fm records were collected. Rebuild the current release with `.venv/bin/python data/scripts/build_music.py`. Explore it with `npm run dev` and type `southbound`. Further expansion requires independently verifying another comparison source before fetching anything.

6. Private Apple CSV import checkpoint. The importer reads BOM/quoted UTF-8 exports, validates recording fields, retains edition qualifiers, reports conflicts and keeps originals and source row mappings in ignored local storage. The invented import test passed. Resume with `.venv/bin/python data/scripts/apple_import.py`. Private counts and source values belong only in the local report. Next stage is conservative identity matching and evidence-backed graph construction.

7. Added conservative MusicBrainz candidate matching and cached AcousticBrainz descriptor extraction. The private graph builder measures observed and hybrid graphs independently and withholds recommendations without sufficient feature support. Invented CSV, identity, acoustic ranking, directionality and layout tests pass. To resume from cached responses, run `.venv/bin/python data/scripts/apple_enrich.py` then `.venv/bin/python data/scripts/apple_graph.py`. Next stage is local file loading and production/privacy regression checks.

8. Completed loopback-only private file preview and verified the actual catalog in software WebGL. Compared hierarchical and diffusion-UMAP geometry on the supported subgraph, including bounded axis balancing. Disconnected entries have separate alphabetical placement. Rebuilding both catalogs from the same private inputs and cached responses reproduced their bytes. The distribution audit found no personal recording IDs or CSVs and confirmed the public catalog checksum. Final checks passed: TypeScript, ESLint, production build, deterministic public fixtures, 18 Python tests, 30 Vitest cases and 15 Playwright cases. Record-level evidence and aggregate collection metrics remain in ignored local storage. Repeated MusicBrainz 503 responses deferred a portion of the lookups. To resume later, set an approved MUSICBRAINZ_CONTACT, run `.venv/bin/python data/scripts/apple_enrich.py --online`, then `.venv/bin/python data/scripts/apple_graph.py`. Current catalogs are already usable at the local development URL with `?catalog=private`. Public cohort expansion and independent recommendation evaluation are pending.

9. Implemented separate, cache-first recommendation evidence collection and an offline pair ranker. It uses versioned audio predictions, verified recording metadata, and optional directed session candidates or comparison votes. This stage writes only to the private study directory. Resume with `.venv/bin/python data/scripts/vibe_sources.py` to reconstruct the snapshot from cached responses. The deployed graph remains the comparison control.

10. Completed the private before/after audit, signal support and diversity counts, weight perturbation and local blind listening queue. The private comparison includes abstentions and classifier contradictions. The first trial does not justify graph promotion. Human listening judgments and validation on new seeds remain open. To resume, run `.venv/bin/python data/scripts/vibe_feedback.py rate` before reading the named report, then run the same script with `summary`. [Trial methodology and commands](VIBE-TRIAL.md)

11. Added read-only validation and analysis of completed blind reviews. Reproduce the private, per-seed results with `.venv/bin/python data/scripts/vibe_evaluate.py`. The post-review close matcher requires corroboration beyond a single audio-analysis source. Its results are exploratory. Evaluate on fresh seeds with blinded judgments before considering deployment.

## Local movie catalog and community recommendations

The local sync and source checkpoints landed in `e0c6f45`. The local movie manager, distinct community evidence, and remake search landed in `5e6b9d7`. The shared label budget, expanded movie overview, and benchmark landed in `4a3ca46`. The original public film release remains the base. Local membership, snapshots, timestamps, checksums, screenshots and benchmark logs live under ignored `data/private/movies/`. To continue with new releases, open **Movies → Movie catalog**, refresh the index, and preview recent releases. The scheduled command and provider decisions are in the [local movie guide](../data/cinema/LOCAL-MOVIES.md).

The 4,000-title build passed a forced byte-identical rebuild and an incremental sync with zero additions. Archived checks cover 69 Python tests, 44 Vitest tests, desktop and touch browser flows, public/private isolation, TypeScript, ESLint, production build and deterministic fixtures. Real local browser checks exercised a remake, community preview, Explore, and a rights-reviewed poster. The deployed build contains the 488-title movie release.

The renderer benchmark uses a seeded 3D cloud, six warm-up frames and 48 measured orbital frames per size. Chromium 159 on ANGLE/SwiftShader, DPR 1, gave the following frame intervals. Mobile figures use touch emulation. Initial construction includes CPU collision relaxation and renderer creation.

| Nodes | Desktop 1440×900 median / p95 | Mobile 390×844 median / p95 | Construction desktop / mobile |
| ---: | ---: | ---: | ---: |
| 1,000 | 16.7 / 33.3 ms | 16.7 / 16.7 ms | 46 / 48 ms |
| 3,000 | 49.9 / 50.1 ms | 33.4 / 50.0 ms | 163 / 176 ms |
| 5,000 | 66.7 / 66.8 ms | 66.7 / 66.7 ms | 536 / 539 ms |

Reproduce with `node scripts/benchmark-movies.mjs` using an installed Playwright Chromium. Large movie orbits can reduce the WebGL backing resolution when frames slow down. It returns to full resolution after movement stops. The software renderer reaches about 15 frames per second at 5,000 objects. Physical mobile GPU performance remains unmeasured.

## Incremental editorial review of local films

The acceptance and rebuild code landed in `3f7de20`. At recovery, 15 receipts covered 746 imported titles. Three additional receipts bring the count to 888 reviewed imports, with 2,624 still pending. The 18-receipt build has 7,279 directed links and 2,288 isolated titles. The original 488-title release, its recommendations, all community evidence and all node positions survived the comparison against the frozen baseline.

On December 1 the receipts recovered one further batch (956 previously reviewed imports). Through batch 27 there are 1,568 reviewed imports, including 246 two-category abstentions. The frozen catalog has 1,944 pending imports, 8,516 directed links and 1,790 isolates. One private correction receipt revises three explanations after checking the identity of an adaptation. Its original judgments remain in the accepted receipts. Run the local audit for the latest totals following further batches.

Accepted judgments and per-film abstentions are under the ignored `data/private/movies/editorial/accepted/` directory. The next reviewer should run `python3 data/private/movies/editorial/record.py pending` for the live worklist. It subtracts accepted sources even if the graph rebuild was interrupted. Continue with the first outstanding identity, use the full frozen index for destinations, and validate each new draft with the same recording helper. Rebuild with `.venv/bin/python data/scripts/movie_sync.py movie-build <<< '{}'`. Refresh the local measurements with `.venv/bin/python data/private/movies/editorial/audit.py`. Both operations work offline.

## Music previews

In the managed private music galaxy, select a recording or inspect a recommendation and choose **Preview on Apple Music**. Apple receives the catalog ID or, for a recording lacking one, the title and artist. The server checks the recording and release before showing Apple's player. Change the storefront if necessary. Apple supplies playback controls, availability, branding and the link. Closing the preview, changing songs or leaving the inspector removes the player. This lookup writes neither audio nor store metadata. The 1,307 local rows have a single Apple identifier each. Playable coverage depends on the storefront and has not been bulk tested.

Apple documents explicit player interaction and 30-second clips for signed-out listeners. Signed-in playback follows the listener's Apple account. Hover playback is disabled. Direct use of raw store previews has additional promotional and badge requirements. [Apple player documentation](https://artists.apple.com/support/1117-apple-music-marketing-tools) · [Store API terms](https://performance-partners.apple.com/search-api)

## Exporting discovered music

Open **Discovery trail → Export** for your recorded visits or **Export** in the route bar for the full planned journey. Choose CSV, plain text or copy. Repeated visits retain their place in the list. Managed-library CSV includes available ISRCs. A file-only or demo atlas may lack them. Exporting a journey pauses its progression. All exports are produced on the device.

Direct library playlist creation on Apple requires MusicKit credentials, a music user token and subscriber access. Spotify requires an authorized app with playlist-write scope and Premium for the development app owner. Media Galaxy offers credential-free file export under these constraints. [Apple user-library access](https://developer.apple.com/videos/play/wwdc2022/10148/) · [Spotify quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes) · [Spotify playlist permissions](https://developer.spotify.com/documentation/web-api/reference/create-playlist)
