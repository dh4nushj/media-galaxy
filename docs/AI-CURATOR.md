# Offline recording curator

The private galaxy reads a local graph built from frozen recording-level judgments. The original prototype, listening studies and their receipts have separate directories. All commands below run from the repository root with the Python environment in the contributor guide.

## Private galaxy

```sh
.venv/bin/python data/scripts/catalog_curator.py status
.venv/bin/python data/scripts/catalog_curator.py verify
.venv/bin/python data/scripts/catalog_curator.py build
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Visit `http://127.0.0.1:5173/?catalog=private` and select `data/private/apple/curated.json`. The browser reads the chosen file using the File API. The private directory is outside the production bundle and denied by the dev server. Legacy atlases remain available through the same picker.

**Completed** counts a recording with a validated result for both objectives. A category can contain ranked picks or an explicit abstention. The progress summary reports coverage for each objective, fully abstained seeds, category abstentions, validated picks, ambiguous identities and batch states. Partial graphs display their processed count next to the catalog size. Every recording remains in the directory. Expand a recommended title in the selected-song panel for its explanation and **Visit recording** action.

### Add or curate recordings

1. For an existing library, place an Apple-format CSV containing the additions or the cumulative export at `data/imports/additions.csv`. The following command uses the original importer's identity rules and merges into a separate, private curation catalog. The original library, raw export and listening-study inputs stay recoverable.

   ```sh
   .venv/bin/python data/scripts/catalog_curator.py add data/imports/additions.csv
   ```

2. Export the next batch. Set the model field to the actual model and interface that will produce the answer. The CLI prints a private request path containing the batch ID. Default batches contain up to 24 seeds. The full eligible roster is shared across the batch, ordered by artist, album and title. Every card includes a collision-checked recording handle. The same title can identify different versions.

   ```sh
   .venv/bin/python data/scripts/catalog_curator.py next --size 24 --model 'MODEL AND INTERFACE'
   ```

3. Read `data/private/apple/curation/BATCH_ID/request.json` in the authorized session or local model. This file contains the generation instructions, requested seeds, and catalog cards. This CLI makes zero inference requests. A separate provider would receive the private recording roster if you explicitly shared the request with it.

4. Save the generated UTF-8 JSON as `data/private/apple/curation/response.json`. The exact set of seed handles must match the request. For each seed, supply both categories. Array order determines one-based rank. The same destination can have a distinct explanation under each objective. Use the full offered handle and judge the specific recording version. For example, an invented one-seed answer is

   ```json
   {
     "00000001": {
       "atmosphere": [["00000002", "The muted strumming leaves the same spaces around the quiet refrain."]],
       "discovery": "I do not know a convincing transition among these versions."
     }
   }
   ```

5. Import, then repeat **next** for remaining recordings. Rebuild to publish the current checkpoint to the local file picker. Reload the page and select the new file.

   ```sh
   .venv/bin/python data/scripts/catalog_curator.py import BATCH_ID data/private/apple/curation/response.json
   .venv/bin/python data/scripts/catalog_curator.py verify
   .venv/bin/python data/scripts/catalog_curator.py build
   ```

**Resume** by running `status`, then the same `next` command. A pending or failed batch returns its frozen request. A corrected response must still cover the entire batch. Replaying an accepted response is idempotent. Accepted batches survive interruptions independently. The CLI takes a process lock, writes immutable receipts and replaces the progress manifest atomically. If a worker exits between the receipt and manifest writes, the next invocation reconciles the saved receipt. Inspect `data/private/apple/curation/manifest.json` for active seed IDs, batch IDs, failures and counts. Back up the ignored private directory locally to retain it across checkouts or machines.

**Refresh** selected outgoing lists by putting their full recording IDs in a private JSON array. Use a distinct revision to keep an independent generation of the same request. Importing the new batch changes the active choices for those seeds. Earlier accepted receipts remain verifiable.

```sh
.venv/bin/python data/scripts/catalog_curator.py next --model 'MODEL AND INTERFACE' \
  --seeds data/private/apple/curation/refresh-ids.json --revision 'second pass'
```

Additions preserve active lists when the seed and its destinations retain their exact identity. Changed or newly ambiguous endpoints invalidate the affected lists. `next` selects eligible, unfinished seeds. Ambiguous IDs remain searchable and are counted separately until the source metadata can disambiguate them. Incoming recommendations for a new song can be curated by explicitly refreshing relevant older seeds.

### Provenance, geometry and routes

The importer constructs provenance from the frozen request and declared model. The provider supplies destinations and explanations. It rejects unknown or ambiguous handles, self-links, duplicate choices in a category, malformed answers and common unsupported claims about votes, audio or confidence. Prose checks cannot establish that a musical judgment is true. `verify` replays every accepted response with the catalog snapshot used for that generation. Prototype receipts can be adopted once with `catalog_curator.py adopt RUN_ID [RUN_ID ...]` against the matching catalog revision.

In the interactive curation pass, Codex selected ordered destinations for individual recordings using the artist/album roster, overlapping musical groups and recording-specific notes. The private worksheets and their deterministic transcription preserve the ordered model decisions. Most explanations combine a model-written cue for the seed with one for its explicitly selected destination. Some transitions have individually written explanations. The exported JSON contract also accepts direct prose from any authorized curator. The request digest identifies the frozen catalog and instructions. Interactive session context also informed the judgments.

The exported graph retains one directed edge per destination. Each edge retains its objective-specific explanations, ranks, model and receipt ID. Where multiple prototype runs cover a seed, original rank and then batch ID order the merged list. Source receipts retain the original ranks. Traversal uses the best category rank on the edge with positive cost `log(1 + rank)`. A recommendation in one direction creates no return route.

For placement only, each weak component uses the strongest rank weight available between each pair. Large components use a seeded 3D UMAP embedding of three-step graph diffusion profiles. Small ones use the existing hierarchical layout. The exporter balances axes, packs components separately, and places isolated recordings near a connected recording with the same album and artist credit, then the same artist credit where available. Other isolated recordings occupy open space at varying depths. With no links it uses the alphabetical 3D index. Louvain communities determine neighborhood colors. The most represented artist credit supplies a neighborhood label. Neither a star's position nor its color creates a navigable link. Rebuilding recomputes positions, so stars may move as new judgments arrive.

## Prototype and prior studies

## From catalog to playlist

1. Load the local importer's recording IDs, ISRCs, Apple IDs, title, credit and album. Exclude ambiguous identities sharing a provider identifier or an identical credit/title/album tuple. The prompt uses eight hexadecimal characters from each stable ID, checked for uniqueness across the entire library. A collision stops preparation. The importer expands exact handles to full library IDs.
2. Prepare either a shared catalog roster or a shortlist for each seed. Direct mode orders eligible IDs by a stable hash and takes one recording per artist up to the requested size. Every seed can consider this shared roster except itself. This bounded view makes cross-genre choices possible, but an artist's best-fitting recording may be missing.
3. Shortlist mode searches the full eligible catalog locally. It uses Jaccard overlap of cached MusicBrainz recording tags. For untagged recordings it can borrow tags from other matched recordings by the same exact credited artist as a retrieval hint. Up to two thirds of the slots use shared tags. The remaining slots explore other credits in a seed-dependent hash order. The sampler requires no measured audio or feedback. Sparse metadata can reduce this arm to exploration. The serialized cards omit tags, retrieval order, sessions, playlist names, historical ranks and votes.
4. The model judges specific versions and writes separate ranked lists for atmosphere and discovery. It can abstain from either or both. Its prompt asks about phrasing, arrangement, production, emotional arc, songwriting, influences and the transition a fan might enjoy. Album context helps distinguish versions. The output uses semantic inference as its sole musical evidence source.
5. Import, validate and freeze the raw response together with its normalized records. Read-only comparison against previous studies happens downstream. The review tool masks methods, categories, ranks, explanations and old votes until after listening.

## Run the prototype

From the repository root, use the Python environment in the contributor guide. Preparation and import use the standard library. Comparison reuses the existing ranking and evaluation dependencies.

Create a private `seeds.json` containing a JSON array of full `id` strings from `data/private/apple/library.json`. Select versions by title, credited artist and album locally. Supply the actual model identifier and execution interface. The CLI prints the content-addressed run ID.

```sh
.venv/bin/python data/scripts/ai_curator.py prepare \
  --seeds data/private/apple/ai-curator/seeds.json \
  --mode shortlist --size 36 --model 'MODEL_IDENTIFIER_AND_INTERFACE'
```

The exact prompt is in `data/private/apple/ai-curator/RUN_ID/prompt.txt`. Direct mode accepts the same arguments. Supply that prompt to the chosen, authorized model and save its UTF-8 JSON answer in the private directory. The generator may return a refusal or an incomplete response. Preserve any such raw material privately and import only a complete answer.

```sh
.venv/bin/python data/scripts/ai_curator.py import RUN_ID data/private/apple/ai-curator/response.json
.venv/bin/python data/scripts/ai_curator_review.py prepare DIRECT_RUN_ID SHORTLIST_RUN_ID
.venv/bin/python data/scripts/ai_curator_review.py rate STUDY_ID
.venv/bin/python data/scripts/ai_curator_review.py summary STUDY_ID
```

The review preparation prints the study ID. An optional `--showcases PATH` names a private seed-ID array whose direct top atmosphere examples will be disclosed and withheld from listening. The rating CLI saves each answer independently and resumes unfinished questions. Enter `s` to revisit a question on a later pass. After listening, open `reviews/STUDY_ID/comparison.md` under the curator directory. The summary breaks down both outcomes for each source and AI objective. Multi-source picks count once per applicable list.

## Import contract and cache

The raw answer is a JSON object keyed by seed handle. Each seed supplies the keys `atmosphere` and `discovery`. A category holds a nonempty abstention reason or an ordered array of one to five four-element choices. Each choice contains the candidate handle, explanation, list of one to four characteristics, and a qualitative limitation. For example, an invented response to a single-seed prompt could be

```json
{
  "00000001": {
    "atmosphere": [
      ["00000002", "The circular refrain keeps the same gentle forward motion.",
       ["circular refrain", "restrained dynamics"], "The second tune is more rhythmically insistent."]
    ],
    "discovery": "I do not know the other available versions well enough."
  }
}
```

Normalized records in `import.json` contain `seedId`, `recordingId`, `category`, a one-based category-local `rank`, `explanation`, `characteristics`, `uncertainty` and `provenance`. Abstentions carry the seed, category, reason and provenance. The importer supplies the AI-inference label, configured model name, prompt version, exact prompt hash, catalog revision and retrieval arm. It rejects unknown or unoffered IDs, self-links, duplicates across both objectives, duplicate JSON keys, malformed explanations and some explicit claims of measurement, listener observation or percentage confidence. Editorial or listening review is still needed to judge the musical claims. The model name records the operator's declaration.

The run ID binds request metadata, catalog revision, pools, prompt bytes and model identifier. Each run preserves one accepted response. Replaying the exact import is idempotent. A conflicting import fails without replacing the receipt, and an invalid import leaves the run available for a corrected response. Save distinct provider/model revisions or clearly identified replicate identifiers in the model configuration for independent runs. Replay verifies existing artifacts. Regenerating text from a model may yield different choices.

## Execution choices and scale

| Interface | Practical use | Cost or limitation |
|---|---|---|
| Interactive Codex | Use bounded private prompts in the authorized session, then import the exact generated text. | Session context can affect judgments. Preserve the prompt, response and trial conditions. |
| Local runner | A separately provisioned local model can return JSON through a loopback interface and use the same importer. A model's knowledge of obscure releases and versions needs evaluation. | Model weights, available memory, context length and CPU/GPU speed determine feasibility. Benchmark one seed before a catalog build. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) |
| Configured external API | A separate offline worker could submit explicitly authorized seed batches with structured output and import accepted responses. Keep keys in the worker environment. The current CLI issues zero model requests. | API billing is separate from ChatGPT. Budget input, output, retries and any reasoning tokens using the selected model's rates. Full-catalog processing can disclose membership cumulatively even when split into shortlists. [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [Billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) · [Pricing](https://developers.openai.com/api/docs/pricing) |

For a library of size N, a per-seed worker can request both objectives together in N generations. A K-recording shortlist presents roughly N × K candidate cards. Sending the full catalog per seed would present roughly N² cards. A bounded direct roster can be shared across several seeds in one prompt at the expense of coverage and output length. Locally cached retrieval can examine metadata pairs cheaply. Persisted request fingerprints permit retrying only unfinished imports. Estimate tokens with the chosen provider's tokenizer before approving costs.

## Personalization and evaluation

Keep these general judgments as a frozen reference. A future, explicitly personalized run could attach a short, user-approved taste description or locally derived preferences to a separate prompt version and cache key. Distinguish an expressed preference from a curator hypothesis. Keep ratings by question, evaluate on unseen pairs and held-out seeds, and compare with the same general lists. A small single-listener dataset supports descriptive feedback and controlled experiments. Training a complex taste model would require substantially more evidence.

The fresh listening protocol excludes previous pairs in either direction. Historical results are reused only on exact directed matches and only for the question actually asked. A small mixed queue can identify concrete failures. Claims about library-wide quality require broader seed coverage and independent human judgments.
