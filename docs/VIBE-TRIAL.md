# Private recommendation listening trial

The deployed graph is the control. This offline experiment produces two short lists per review seed and a blind listening queue. Its outputs live in the ignored `data/private/apple/vibe-review/` directory. All three lists use recording IDs. Scores have meaning only within their own list.

## Why audit the control?

The deployed acoustic ranker requires a unique recording match and a complete six-dimensional AcousticBrainz vector. It transforms tempo with log₂, then divides differences on tempo, onset rate, danceability, average loudness, dynamic complexity and chord-change rate by the cohort's interquartile ranges. Median centering cancels in pair differences. It takes the root mean square of those six differences, accepts distances up to 0.55, and emits at most five candidates with distinct artist credits. Its stored weight is exp(−distance).

Two recordings can agree on these global measurements despite very different arrangements, instrumental textures and emotional characters. Equal weighting gives correlated dimensions multiple opportunities to affect a result. The cutoff and exponential lack validation against listener judgments. Unmeasured recordings cannot enter that candidate pool. Existing tag metadata does not influence this calculation. The trial reads the saved outgoing adjacency so its control includes these coverage gaps and the original ranks and distances.

## Evidence and usage rights

| Source | What the trial can use | Access and rights |
| --- | --- | --- |
| AcousticBrainz | Low-level measurements and nine machine-predicted class values, recording MBID and submission offset 0. Repeated submissions or other versions may disagree. | Public bulk reads, no key. Submissions stopped in 2022. Data are CC0. Respect rate-limit headers. [Project and license](https://acousticbrainz.org/) · [Bulk API](https://acousticbrainz.readthedocs.io/api.html) |
| MusicBrainz | Recording identity, artist credits, first release year and positive-count recording tags. The study reuses the importer's conservative identity checks. | Public reads, identifying user agent, average one request/s. Core metadata CC0. Supplementary folksonomy tags CC BY-NC-SA 3.0. [Licenses](https://musicbrainz.org/doc/About/Data_License) · [Rate limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting) |
| ListenBrainz Labs | Directed recording candidates and native session scores from the named session-based algorithm. A listening session can express context, artist popularity or album sequencing. | Public JSON read tested without a token. The client conservatively uses the main API's rate guidance. MetaBrainz licenses the public listens dumps CC0. Independent redistribution rights for this Labs output were not established. Results stay in the local research cache. [Dataset hoster](https://labs.api.listenbrainz.org/similar-recordings) · [API guidance](https://listenbrainz.readthedocs.io/en/latest/users/api/index.html) · [Dump licenses](https://metabrainz.org/datasets/postgres-dumps) |
| MagnaTagATune | Favorable votes and total comparisons for uniquely crosswalked pairs already present as observed edges. | Pinned noncommercial CC BY-NC-SA 3.0 archive. A missing comparison contributes no evidence. [Publisher](https://tagatune.org/details.html) · [Archive and matching workflow](MUSIC-DATA.md) |
| Last.fm | Documented track-level similar-track candidates, potentially useful in a separately approved study. | Registered read key required, discretionary rate limits and storage/publication conditions. No project key or written approval. No Last.fm requests or results in this trial. [Method](https://www.last.fm/api/show/track.getSimilar) · [Terms](https://www.last.fm/api/tos) |

## Sampling and ranking

Choose seed IDs before looking at the challenger. The optional private manifest lists diagnostic recordings. Supplement these with up to six seeds from different credited artists, greedily covering underrepresented combinations of catalog genre group, known decade and loudness tertile. Prefer unseen values, then infrequent values, then stable ID. Loudness is a proxy for level, with limited value as an energy measure. This small, availability-biased sample supports diagnosis. Estimating performance across the library requires independent seeds.

For each seed, consider all uniquely matched local recordings with identified credits. Skip duplicate recording identities and overlapping seed credits. Keep at most one result per credited target artist and rank at most three per purpose. Stable internal ID resolves ties. Titles, artist names, playlist membership, 3D positions and popularity do not enter scoring.

| Component | Calculation |
| --- | --- |
| Mood | Named class outputs for relaxed, aggressive, sad, happy and party. |
| Texture | Named outputs for acoustic, electronic, dark timbre and instrumental. These are classifiers trained on external data. Their confidence can be high on a wrong prediction. |
| Low-level acoustics | 1 / (1 + RMS of IQR-scaled differences). At least 20 finite observations per usable scale and three shared nonconstant dimensions. |
| Style | Jaccard overlap of approved musical recording tags, weighted by min(4, 1 + log((N+1)/(document frequency+1))). N is the number of eligible recordings. Missing tags yield no component. |
| Era | exp(−absolute year difference / 25) when both first-release years are known. |
| Listener evidence | For a returned directed session candidate use log(1+raw score) / log(1+largest returned score for that seed), including out-of-library targets in the denominator. Observed votes contribute favorable/total when present. When both exist use the larger value and retain both raw sources. Missing source pairs remain unknown. |

**Close vibe.** Within each classifier family, require matching per-head model revisions and at least two dimensions where either recording departs from 0.5 by at least 0.18. Family agreement is one minus RMS class-output difference. Require agreement ≥0.68 in both families, no retained axis difference >0.65, and at least one corroborator (low-level agreement ≥0.60, style ≥0.20, or a positive direct listener candidate). Combine available mood, texture, low-level, style, era and listener components with relative weights 0.34, 0.34, 0.17, 0.12, 0.03 and 0.06, respectively. Divide by the sum of weights actually present. Withhold utilities below 0.74. An available measured disagreement can lower the utility. An absent component has no weight. Classifier families and low-level features come from the same audio-analysis source and can share errors.

**Musical neighbor.** Require a positive directed listener-derived candidate and either style or low-level agreement ≥0.50. Rerank available listener, style and low-level components using weights 0.55, 0.25 and 0.20. Session pairs retain the source score and reference direction. Direct votes retain both counts. Each returned recommendation is model-inferred, even when it cites a genuine observed vote. Evidence for a separate discovery-bridge objective remains insufficient.

Thresholds and weights are trial hypotheses. They were fixed before reading the private ranking output. An empty list is a valid outcome. The study neither inserts graph edges nor uses constellation membership or proximity for candidate generation.

## Reproduce and review

Use the existing Python environment and the private import, enrichment and hybrid graph. Optionally create `data/private/apple/vibe-review/requested.json` containing a JSON array of unique internal recording IDs from that import. Keep the manifest local. Without it the sampler uses its six stratified cases.

```sh
.venv/bin/python data/scripts/vibe_sources.py
.venv/bin/python data/scripts/vibe_study.py
.venv/bin/python data/scripts/vibe_feedback.py rate
.venv/bin/python data/scripts/vibe_feedback.py summary
```

The first command defaults to cached-only reads. With consent to send unresolved review ISRCs to MusicBrainz and matched recording MBIDs to AcousticBrainz, set `MUSICBRAINZ_CONTACT` to an approved maintainer contact and run `.venv/bin/python data/scripts/vibe_sources.py --online --limit 32`. Opt into sending matched review MBIDs to ListenBrainz Labs with `--listeners`. Calls are sequential, at least 2.5 seconds apart, with bounded transient retries, a response-size limit and a budget of successful new responses. Run again to resume. The cache preserves request URLs, responses and retrieval times. The algorithm identifier is pinned in `vibe_sources.py`. The private snapshot includes response hashes and hashes of its three input files. Exact replay requires those cached source revisions. Re-querying a live service can change the study.

Start with the blind queue before opening the named lists. Listen to comparable passages independently, decide whether each candidate fits the seed's atmosphere, and skip unfamiliar or ambiguous pairs. The queue mixes the union of the baseline and close-vibe top three, hides origin and rank, and asks about a shared pair once. SQLite persists responses locally, keyed by directed pair and study. Summary reports per-list offered, judged and fits counts, plus a within-seed difference only for completely rated seeds covered by both systems. Four or five baseline neighbors are visible in the diagnostic report but excluded from top-three listening evaluation. Broader musical neighbors are a separate listening question. Feedback is evaluation only.

Read `comparison.md` for each seed's baseline, close candidates, musical neighbors, strongest differing classifier axes, and reasons for baseline abstentions. `comparison.json` adds per-component values, raw source evidence, coverage, diversity and stability. For acoustic baseline pairs it also includes the six signed IQR differences when the original enrichment reproduces the saved distance. Support counts use the returned pair count for that mode as denominator. The acoustic and style support counts use the close-mode corroboration thresholds for both lists, allowing a consistent comparison. Stability reports mean top-three set Jaccard and unchanged top choices after increasing mood weight by 20% and reducing texture weight by 20%, excluding seeds empty in both runs. These measurements describe ranking behavior. Only the listening review measures perceived fit.

The experiment has no export command for the live graph. Review common-seed fit rates alongside abstention, individual failures and a fresh held-out sample before considering promotion. Repeated tuning against the diagnostic seed would invalidate it as a quality test.

## Analyze a completed blind review

Run `.venv/bin/python data/scripts/vibe_evaluate.py` from the repository root. The evaluator opens SQLite read-only, checks integrity, verifies input hashes and replays the original ranked lists. It requires one binary judgment per directed pair in the frozen blind queue. It writes a private `listening-results.md` beside the database. A row shared by different methods contributes once per method. Only the original baseline and close lists were queued, so the broader neighbor list is evaluable only on exact directed overlaps.

The post-review challenger reranks the eligible catalog using the original close thresholds and weights, with one additional requirement. Each pair must have listener evidence or reach the existing style corroboration threshold. This prevents low-level measurements and predictions derived from the same audio analysis from supplying all the evidence. Absence of cross-source support leads to abstention. Ratings do not enter pair scoring. This rule was selected after looking at the review, so measured results on overlapping pairs are exploratory. Assess new pairs and disjoint seeds before any graph rollout.

## Second blind review

From the repository root, start or resume the independent queue with:

```sh
.venv/bin/python data/scripts/vibe_feedback.py rate --second
```

Answer the same atmosphere-fit question first. The optional yes/no discovery question appears for every rated pair, regardless of its source. Enter skips that question. Quitting preserves completed primary judgments. Both outcomes are private and keyed separately. The original command without `--second` still opens the first review.

After listening, run:

```sh
.venv/bin/python data/scripts/vibe_second.py report
```

The report uses original top-three ranks, separates fit from discovery, and shows source coverage, queue inclusion, abstentions by subtraction, overlaps and reviewed denominators. It reports within-seed differences where both lists have complete judgments, as well as separate fresh and repeat seed strata where present. Missing votes contribute to neither approvals nor rejections. Source availability and the small, single-listener sample limit generalization.

**Preparation.** The second manifest and SQLite database live in ignored `data/private/apple/vibe-review-2/`. Preparation takes the first trial's frozen profiles, checks its snapshot, graph and queue, and excludes previous pairs in either direction. First-trial judgments never enter scoring or sampling. The sampler picks up to ten fresh, distinct-artist seeds using the existing genre/decade/loudness stratification. Mood varies with the recordings and has no sampling quota. On first preparation only, `vibe_second.py prepare --online` with an approved `MUSICBRAINZ_CONTACT` can query the existing Labs algorithm for those seed MBIDs. The default is cache-only. Sparse listener coverage can trigger a separately labeled repeat-seed stratum.

All four existing strategies run over the same candidate catalog. Keep original top-three picks and their raw evidence. Allocate up to 48 unique pairs by serving the least-represented available strategy first, preferring higher original ranks, less-represented seeds and target artists, then a stable hash. Identical directed picks receive all their model attributions. A reverse-direction pick cannot borrow its counterpart's rating. A separate hash orders the blind presentations. Partial queue sampling can affect pooled rates, so consult offered and queued counts together.

The private content-hashed manifest pins the lists, ranks, scores, recording IDs, references to the original snapshot, model code hashes and new response receipts. Re-running `.venv/bin/python data/scripts/vibe_second.py prepare` opens the existing manifest. Preparing, inspecting coverage and reporting never start the listening session.
