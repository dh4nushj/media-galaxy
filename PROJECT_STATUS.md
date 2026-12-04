# Media Galaxy handoff

Updated 2026-12-03. The cinema layout landed in `ca6a15b`, following `902d693`. Invisible search landed in `7edde9a`. Private movie curation was completed in `7c85f83`. Older pending-batch entries in [the progress log](docs/PROGRESS.md) are historical.

## Expanded production catalogs, 2026-12-04

The default static atlas loads 1,307 recordings with 5,993 directed recommendations and 4,000 film and TV works with 12,002 directed connections. All positions, group assignments, stellar sizes, edge weights, ranks and original explanations were preserved. Cinema includes 8,884 editorial judgments and aggregate MovieTweetings evidence. The managed library and its private receipts remain outside this release.

MusicBrainz supplies 1,304 recording credits and 1,202 independently supported album names. Three stars use numbered labels and 105 album fields are empty. The export contains public recording IDs and excludes account fields, playlists, import identifiers and curation receipts. Cinema references Commons file pages for poster credits. See the README and bundled notices for noncommercial tag licensing and other attribution.

The static build and managed atlas showed the same search results and recommendation previews for *One More Time* → *Around the World* and *Mulholland Drive* → *Persona*. All four 1440 × 900 reduced-motion WebGL canvas captures matched byte for byte. The production graphs passed runtime validation and comparison with every directed edge and saved position in the managed graphs. Both original private file hashes matched. Public screenshots appear in the README.

## Original demo release decision

The audited release tree is ready for a personal, noncommercial static deployment. The feature baseline is `1c11411`. Publish a fresh snapshot of the release commit. The local development repository's ancestry contains a catalog-specific poster lookup list and a personal commit-author email. The original history remains local. Deployment awaits owner approval.

**Privacy.** The review covered tracked paths, all 59 pre-release commits reachable from local refs, their reachable blobs, and the 32 files in the final distribution. Checks included known private music and film identifiers, private explanation text, credential signatures, exact values from the ignored environment file, and comparison against local import and curation artifacts. The local poster lookup list introduced in `e0c6f45` identified 12 works in the expanded movie catalog. Its contents and both local readers now use ignored private storage. The release tree and build scans found no matching private record identifiers, imported playlists, request/response exports or credentials. Schema definitions, invented test data and aggregate historical counts remain in source. The two existing untracked root screenshots are outside the snapshot.

The image review covered 92 distinct historical screenshot blobs. Five matched copies in an ignored capture directory. Their originating capture scripts and revisions identify three as synthetic fixture views and two as public cinema views. Public screenshots show the project's UI and distributable catalog data. Raw private graph hashes matched the curation checkpoint after testing. All four distribution catalogs passed runtime validation and matched the feature baseline byte for byte.

**Rights.** MagnaTagATune permits noncommercial sharing of the adapted music data under CC BY-NC-SA 3.0 with attribution, license and modification notices. The public music atlas contains no recordings or album art. Commercial use needs separate permission or a release that serves the existing synthetic music graph and omits the adapted catalog and its depictions. Cinema uses Wikidata CC0 facts, separately referenced running times and original AI-assisted editorial material. The 1921 *The Kid* scan had a US public-domain notice. Its global distribution rights were unverified, so the release links to Commons and ships the text panel without the scan. Astronomy artwork is procedural. Bundled dependency and font notices matched their installed licenses byte for byte. [Music source](https://tagatune.org/details.html) · [Music license](https://creativecommons.org/licenses/by-nc-sa/3.0/) · [Wikidata terms](https://www.wikidata.org/wiki/Wikidata:Licensing) · [Poster source](https://commons.wikimedia.org/wiki/File:CC_The_Kid_1921.jpg)

**Verification.** A clean tree without private data or environment files completed `npm ci`, TypeScript and the Vite production build. Its output matched the working-tree build. Chromium exercised the release directory on a plain file server with external requests blocked, including a direct cinema link, reload, both catalogs, the Balanced default and entering and exiting Cinematic Ambient Mode. The local manager endpoint, private graph, environment file and retired poster path returned 404. Lint, 52 frontend tests, 72 Python tests, all 52 Playwright cases in one run, deterministic fixture checks and the offline 61-program cinema check passed. Browser coverage includes history navigation, error/retry, WebGL fallback, desktop and touch layouts, and preset persistence.

**Performance.** The release keeps the renderer from `1c11411` and the Balanced default. In the recorded SwiftShader runs, desktop Balanced orbit p95 was 83.3 ms for music and 83.4 ms for movies. Desktop Cinematic music reached 116.7 ms p95. The benchmark table below includes the baseline, portrait results and sampling protocol. Physical mobile GPU timing, device keyboards and device-specific fullscreen behavior remain unmeasured.

### GitHub and Vercel handoff

After approval, create an empty **private repository in the owner's personal GitHub account**. Leave GitHub's initial README, license and gitignore options unchecked. From the Media Galaxy repository, set `release_revision` to the audited release commit from the handoff. Use an empty sibling directory and the owner's GitHub-provided noreply address from GitHub Settings → Emails. These commands create a new root commit without transferring historical objects or untracked files.

```sh
release_revision=REPLACE_WITH_AUDITED_COMMIT
release_dir=$(mktemp -d ../media-galaxy-release.XXXXXXXX)
git archive "$release_revision" | tar -x -C "$release_dir"
cd "$release_dir"
git init -b main
git config user.name 'YOUR_GITHUB_USERNAME'
git config user.email 'YOUR_GITHUB_NOREPLY_ADDRESS'
git add -- .
git diff --cached --stat
git commit -m "Release Media Galaxy static atlas"
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/YOUR_EMPTY_REPO.git
git push -u origin main
```

In Vercel, select the owner's **Hobby** team, connect that same GitHub account and choose **Add New → Project**. Grant repository access to the release repository, import it, use `main` as the production branch and select these settings:

| Setting | Value |
| --- | --- |
| Framework / root | Vite / repository root (`.`) |
| Node.js | 22.x |
| Install / build | `npm ci` / `npm run build` |
| Output directory | `dist` |
| Environment variables | None |

Choose **Deploy**. On the assigned HTTPS domain, open `/?mode=movies&id=film-Q374172`, refresh, switch to Music and test Back. Both query URLs resolve at the same root, so Vite's preset serves the static output without a custom rewrite or Vercel configuration file.

Hobby is intended for personal, noncommercial use. Current relevant included allowances are 100 GB fast data transfer, 10 GB fast origin transfer and one million CDN requests per month. Exceeding limits can pause service. For a private GitHub repository, link the Hobby owner's GitHub identity to Vercel and use that identity for commits. Confirm the live allowances and account eligibility at deployment. [Hobby plan and limits](https://vercel.com/docs/plans/hobby) · [Terms](https://vercel.com/legal/terms) · [Git author requirements](https://vercel.com/docs/deployments/troubleshoot-project-collaboration) · [Project import](https://vercel.com/docs/projects/managing-projects) · [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

## Catalog checkpoint

Counts come from the current JSON files, summing each node's outgoing edges once. The two private graphs report completed curation for every node. Explicit abstentions are valid outcomes.

| Atlas | Nodes | Directed edges |
| --- | ---: | ---: |
| Managed private music | 1,307 | 5,993 |
| Managed private movies and TV | 4,000 | 12,002 |
| Public music (MagnaTagATune) | 844 | 1,592 |
| Public curated cinema | 488 | 2,140 |
| Synthetic music / movies, each | 126 | 630 |

The prior movie audit verified 60 receipts covering all 3,512 imports and retained the original editorial and community evidence. For future additions use the [manual music workflow](docs/AI-CURATOR.md) and [local movie guide](data/cinema/LOCAL-MOVIES.md). UI work needs no catalog rebuild.

## Implemented and in progress

- Public Vite builds load one medium at a time. The private Catalog Manager runs on loopback. Managed music supports opt-in Apple Music preview and local trail and Journey exports. Both media support recommendation inspection, directed navigation, a discovery trail and keyboard-accessible browsing.
- Cinema now expands original genre neighborhoods and their interiors in three dimensions before collision relaxation. The display transform preserves stored positions and graph edges. Medium and large stars have extra diameter, with the established stellar shader. Initial framing follows the 87th-percentile radius and viewport aspect. Close inspection retains its independent distance.
- Invisible search navigates to the leading match, exposes a transient title and candidate count for ambiguity, and supports arrow keys or touch chevrons. Enter or tapping the title confirms the current choice. Raw title and title-plus-credit matching preserve short and symbolic names. Shared prefixes, year qualifiers, typo fallback and native text editing remain available.
- The first 3D view makes a 1.95-second approach from 1.22× home distance. Focus flights take 280–1,000 ms according to travel distance. Manual controls interrupt the flight and pause Journey. Recommendations grow along directed segments with short staggered starts and a 190 ms outgoing fade. Selection adds one 510 ms halo. Reduced motion settles these effects immediately.
- Two seeded sky shells provide background parallax. A localized shader renders the black hole's shadow and two lensed images of turbulent orbiting gas. The eclipse toggle persists locally. Minimal refreshes only the visible landmark region at rest. Animated presets periodically refresh the wider sky. Hidden pages suspend rendering and reduced motion freezes the flow.

## Verification and tools

### Cinematic environment

The sky renderer and original procedural artwork landed in `d34416d`. Atlas information now includes **Sky and ambient mode**. Environment settings and the reversible camera tour landed in `7b327ce`.

| Preset | Sky |
| --- | --- |
| Minimal | 1,800 static background points. The black hole follows its own saved preference. |
| Balanced (default) | Independent stellar twinkle, 32 seeded constellation patterns with separate slow fades, and a pooled meteor with a tapered luminous trail. After the first event, intervals range from 23 to 60 seconds. |
| Cinematic | Balanced plus eight tilted spiral galaxies, eight irregular nebula patches in blue, violet and amber, and sparse drifting dust. Spiral arms rotate slowly in the disk plane. |

The constellation endpoints share the distant-star draw, while their lines occupy a separate background batch. The nebulae and spirals share one instanced draw and one bundled texture atlas. The offline artwork generator combines warped noise, emission sheets, dust lanes, logarithmic arms and central bulges. The first visual review exposed a grid artifact at sprite boundaries. Rounding the interpolated tile index removed it, and a tighter arm winding made inclined disks easier to identify. Portrait and large catalogs use 3,200 background points in the animated presets, versus 4,800 at full detail, plus constellation endpoints. Portrait dust is capped at 190 points versus 360 on desktop.

Ambient Mode follows the selected quality and landmark preference. It pauses Journey progression, hides labels and route lines, and gradually orbits toward an overview. The tour uses the existing overview star emphasis and restores the selection weights on exit. The native modal keeps keyboard focus on the exit. Escape, a tap, a drag or the wheel returns to the saved view. Reduced motion holds the camera and sky still. Hidden pages suspend rendering. During exploration, picking still tests the media graph and the existing black-hole portal.

[Public visual review](docs/screenshots/environment/) includes both media, all three presets, a side view, selections, desktop and portrait Ambient Mode, and native-resolution detail crops. The meteor capture samples an active event. The ambient captures sample a later point on the camera tour. Matching private views live only in ignored `data/private/environment/final/`.

**Combined renderer measurements.** Chromium 159.0.8154.6, ANGLE/Vulkan SwiftShader, DPR 1, actual 1,307-recording and 4,000-title private graphs. Baseline is `766989f`. Each fresh page used the same initial pose, normal motion and enabled black hole. After 1.1 seconds of settling and six warm-up frames, 48 frame intervals were sampled with a 0.009-radian orbit step reversing every 14 frames. Animated-preset runs scheduled the first meteor at two seconds so the orbit measurement included its active geometry. Music used backing ratio 1; large movies reached 0.65 during orbit. Idle frequency counts actual WebGL submissions over three seconds after another 1.1 seconds of recovery.

Each cell gives **median ms / p95 ms / idle redraws per second**. One run per configuration.

| Private graph and viewport | Original | Minimal | Balanced | Cinematic |
| --- | ---: | ---: | ---: | ---: |
| Music (1,307), 1440 × 900 | 66.7 / 100.0 / 23.0 | 66.6 / 83.3 / 24.2 | 50.1 / 83.3 / 20.9 | 83.3 / 116.7 / 20.0 |
| Music (1,307), 390 × 844 | 33.3 / 33.4 / 30.3 | 33.3 / 33.4 / 30.0 | 33.3 / 50.0 / 29.7 | 33.3 / 50.0 / 29.3 |
| Movies (4,000), 1440 × 900 | 66.6 / 66.7 / 15.1 | 66.7 / 83.3 / 13.6 | 66.7 / 83.4 / 12.4 | 66.7 / 83.4 / 12.9 |
| Movies (4,000), 390 × 844 | 66.6 / 66.8 / 16.5 | 50.0 / 66.7 / 16.0 | 66.6 / 66.8 / 14.7 | 66.6 / 83.2 / 15.0 |

With the landmark visible, most idle draws refresh only its scissor rectangle. The animated sky also receives a full redraw approximately every 380 ms on desktop or 550 ms in portrait, with faster updates during a meteor. With the landmark disabled, Minimal can stop drawing at rest. A lower idle submission rate with the landmark enabled can reflect slower rendering.

Three.js reported **3 / 1 / 3** geometries, textures and settled draw calls for both original and Minimal, **5 / 1 / 4** for Balanced after a meteor, and **7 / 2 / 6** for Cinematic after a meteor. Program counts were 3, 5 and 7 for the three presets. An active streak adds one draw. Resource counts returned to Minimal levels after leaving Cinematic. The desktop music Cinematic p95 rose to 116.7 ms from 100.0 ms. Software-renderer samples vary by a display interval or more; physical mobile GPU timing and GPU memory in bytes remain unmeasured. Run `PLAYWRIGHT_BROWSERS_PATH=/tmp/mg-playwright node scripts/benchmark-environment.mjs` locally. Pass the absolute path of a baseline checkout with dependencies available to measure the older renderer.

The saved orbit runs cover all 16 configurations. The meteor was visible in 15–25 of the 48 sampled intervals in each animated run. These timings cover ordinary exploration with Ambient Mode off. The desktop and portrait tour captures and restoration checks exercise Ambient Mode separately.

Both private catalog SHA-256 digests matched their curation checkpoints. All four built public graphs passed the runtime validator and matched both the public inputs and the pre-environment revision byte for byte. Counts are in the catalog checkpoint above.

Lint, TypeScript, the production build, 52 Vitest tests, 72 Python tests and deterministic fixture checks passed. All 52 distinct Playwright cases passed across runs. The final 17-case run covered all four environment tests, public links, motion, private loading and the real music archive. The resource test now selects the same star before both Minimal measurements so its comparison includes the recommendation geometry in both counts. The visual review covers 17 public environment images and 13 refreshed production screenshots.

### Public links and final usability pass

Public song and film selections use `?mode=music&id=…` or `?mode=movies&id=…` on the current static page. The panel can copy the displayed title’s link, including a recommendation preview. When clipboard access fails, it offers a selectable URL. Browser Back and Forward restore the selected medium and star. An unavailable link opens the overview with a dismissible message. Managed and local-file selections stay out of share actions and browser history. Navigation landed in `035fbf8`.

Discovery and fullscreen landed in `fe75a55`. The shuffle button favors titles with outgoing recommendations and avoids recent visits. Clicking or tapping the black hole’s center takes the same camera flight. A directly hit foreground star retains priority. The dock action works in the 2D fallback and with the landmark disabled. Supported browsers expose enter and exit fullscreen controls. Narrow screens group secondary controls under More map tools.

The first-visit guide accepts local dismissal. Open the atlas information under the wordmark to revisit the instructions or expand the color legend, which reads names and swatches from the active graph. Public examples include the [touch controls](docs/screenshots/mobile-map-tools.png), [cinema legend](docs/screenshots/cinema-legend.png) and [fullscreen discovery](docs/screenshots/fullscreen-discovery.png).

Verification passed lint, TypeScript and production build, 52 frontend unit tests, 48 Playwright tests, 72 Python tests and deterministic fixture checks. Chromium exercised both real public catalogs, URL reload and history, unavailable links, native fullscreen and external exit, touch discovery, guide persistence, legend switching, portal picking and reduced motion. A separate read-only loopback check opened the actual managed graphs on desktop (1440 × 900) and emulated touch (320 × 667). For each medium it checked three discoveries against the graph, compared every legend label, and verified that selections kept the private page URL stable and the copy action absent. Its captures and script live under ignored `data/private/usability/`. Both managed graph hashes matched the curation checkpoint and built public JSON matched its source byte for byte.

### Atlas interface polish

The interface polish landed in `266e370` on the accretion baseline `07dad4a`. The Media Galaxy wordmark and atlas credits share a compact header. Bundled Inter labels the controls, serif headings identify selections, and monospaced counts distinguish trail stops, pages and search candidates. Music and film panels put the title and credits first, followed by medium-specific metadata, actions and recommendation evidence. The portrait panel scrolls beneath its fixed close control and leaves the map dock within reach.

Overview labels allow more clearance around bright cores and give the selected or previewed title priority. Dock tools show names on hover and keyboard focus. Search candidates appear transiently. Browse Objects shows the selected entry, Find a Path identifies the origin, and the discovery trail marks the current stop alongside its creator. Journey retains the ordered route and playback controls.

The saved review covers 50 views across 1440 × 900, 390 × 844, 320 × 667 and 430 × 932. All recorded zero horizontal page overflow. Managed-catalog images and review data remain under ignored `data/private/ui-polish/`. The production capture script refreshed the public screenshots. Private music and movie SHA-256 values matched their curation checkpoints, and the built public data directory matched its inputs byte for byte.

Keyboard verification caught a race when immediately reopening atlas credits. Dismissal now updates React state in the activating event and returns focus to the opener. Regression coverage exercises typing inside the dialog, Space, immediate reopening, Escape and focus return. A second test scrolls the 320-pixel selection panel and checks the close control and dock geometry.

The saved benchmark and its final replay used Chromium 159.0.8154.6, ANGLE/Vulkan SwiftShader, the 4,000-title private movie graph, reduced motion and DPR 1. After six warm-up frames, 48 orbit samples moved 0.009 radians per frame and reversed every 14 frames. Adaptive backing ratio was 0.65. Browse timing spans opening the directory through two animation-frame callbacks, with three warm-ups and 12 measured openings. Each cell reports median / p95 milliseconds from one run per revision.

| Viewport | Orbit before | Orbit after | Browse before | Browse after |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 900 | 66.6 / 83.3 | 50.1 / 66.7 | 33.3 / 33.6 | 33.4 / 33.6 |
| 390 × 844 | 50.1 / 66.7 | 50.0 / 66.7 | 33.2 / 33.4 | 33.4 / 41.9 |

The portrait Browse tail was slower in this sample. Physical mobile GPU timing and a device keyboard remain unmeasured. Final verification passed lint, TypeScript and production build, 51 Vitest tests, 41 Playwright tests, 72 Python tests and the deterministic fixture check.

### Accretion disk refinement

The visual baseline is `99c6aab`. A single sky patch samples a 768 × 256 single-channel table of inverse radius along bent light paths. It is generated locally when the effect is first enabled. The two disk-plane crossings sample the same procedurally advected material. Angular speed varies as radius to the power of −3/2. A softer secondary image, asymmetric emission and a faint layer of hot gas separate the dark shadow from the accretion flow. Only seeded background points behind the landmark receive the weak star-field displacement. The lookup approach follows the principle of precomputing light paths for constant-time shading. [Bruneton, 2020](https://ebruneton.github.io/black_hole_shader/index.html)

Reviewed both private catalogs and the portrait movie view. The first iteration crowded the portrait edge and gave the secondary arc too much weight. Final placement leaves room around the disk, with a brighter approaching limb and a fainter return image. In the 1440 × 900 movie overview the on/off difference above 1% spans 266 × 114 pixels, up from 106 × 32. The unobstructed inspection view measures RGB (0, 0, 0) at shadow center. See the ignored `data/private/accretion/overview-comparison.jpg`, `angles.jpg`, `final/detail.png` and `flow.webm` (12 continuous seconds, 1280 × 800).

Camera motion uses normal scene rendering. At rest the renderer retains the framebuffer and refreshes the projected sky region using a scissor rectangle, targeting 30 updates/s. The toggle, reduced motion and page visibility gate idle animation. The model approximates a distant observer and a thin disk around a nonrotating mass. It omits spin, higher-order disk images and full radiative transfer.

Measured the final revision with the real 4,000-title movie graph, Chromium 159.0.8154.6, ANGLE/Vulkan SwiftShader and DPR 1. Each viewport ran off/on/on/off with six warm-up and 48 measured orbital frames per run, stepping 0.009 radians and reversing every 14 steps. The landmark stayed visible for all enabled samples. The adaptive backing ratio was 0.65. The ranges below are the p95s from the two runs in each state.

| Viewport | Orbit median off / on | Orbit p95 off / on | Settled redraws/s off / on |
| --- | ---: | ---: | ---: |
| Desktop 1440 × 900 | 50.0 / 50.1 ms | 66.6–66.7 / 66.7–83.3 ms | 0 / 16.1 |
| Portrait 390 × 844 | 50.0 / 50.0 ms | 50.1–83.3 / 66.7 ms | 0 / 18.4 |

Idle counts used a three-second interval after resolution recovery. Orbital median time was similar, while desktop tail latency increased in one enabled run. Turning off the landmark eliminates its idle redraws. Physical mobile GPU performance remains unmeasured. Local reproduction uses `PLAYWRIGHT_BROWSERS_PATH=/tmp/mg-playwright node data/private/accretion/bench.mjs bench`.

Both private catalog checksums matched the curation checkpoint. With the effect disabled, the final private movie overview matched the archived baseline pixel for pixel. Verification includes lint, TypeScript/production build, 51 frontend unit tests, 39 browser tests, 72 Python tests and the deterministic fixture check. New regressions cover captured and escaping light paths, changing disk pixels and preservation of every pixel outside the idle redraw rectangle.

### Cinematic pass

Baseline is `7edde9a`. Entrance, travel, parallax and connection motion landed in `2e5deaa`. Both real private graphs retained their SHA-256 checksums, and the public distribution catalogs matched their inputs byte for byte. The stellar shaders, size distribution, genre colors and stored positions are unchanged. The moving selection outline is a separate HTML element.

The private review compared both mediums, overview, closer views, active selection, connection reveal, side angles and portrait framing. The first landmark placement was lost in bright music stars. Moving it into darker sky and concentrating the bend near the shadow made the primary arc easier to read. In the final 1440 × 900 movie overview, toggling the landmark changed a 106 × 32 pixel region above a 1% difference threshold. Private captures and scripts live only in `data/private/cinematic/`. See `comparison.jpg`, `connections.jpg`, `angle-comparison.jpg`, the 19-second `arrival.webm` and the enlarged `disk.webm`.

The benchmark used the actual 4,000-title movie graph, Chromium 159.0.8154.6, ANGLE/Vulkan SwiftShader, DPR 1, six warm-up and 48 sampled orbital frames at 0.009 radians per step. Adaptive backing resolution reached 0.65. Values are median / p95 frame intervals in milliseconds.

| View | Approved baseline | Cinematic, disk on | Animated disk off / on (separate orbit) |
| --- | ---: | ---: | --- |
| Desktop 1440 × 900 | 66.6 / 66.8 | 66.6 / 66.8 | 66.6 / 66.7 in both runs |
| Portrait 390 × 844 | 50.1 / 66.7 | 66.6 / 83.3 | 66.6 / 66.7 in both runs |

The baseline comparison used reduced motion and a one-way orbit. The separate normal-motion comparison reversed direction every 14 steps to keep the disk in view for all 48 sampled frames. Both enabled and disabled runs rendered the same camera path. The initial portrait comparison was slower. A reverse-order portrait repeat after the browser suite measured 66.6 / 66.7 ms for both revisions. The isolated toggle comparison detected no frame-interval difference to 0.1 ms. This short software-renderer protocol does not resolve small GPU costs or establish physical device performance.

The cinematic checkpoint passed 50 frontend unit tests, 38 desktop/touch Playwright tests, 72 Python tests, lint, TypeScript/production build and deterministic fixtures. Browser regressions cover interrupted entrance and focus flights, medium switching, reduced motion, and persisted landmark dismissal. Connection geometry tests check direction, intermediate growth, outgoing fades and instant settlement.

### Previous layout and search checkpoint

The actual 4,000-title renderer was captured against baseline `902d693`, the inherited experiment, a framing revision and the final layout. Compare default overview, 0.56× camera distance, focus on the same title, a quarter-turn side view, and portrait overview under identical inputs. The inherited framing crowded the edges. The final framing shows more of the cloud and the largest stars stay visible as colored landmarks at overview distance, while medium zoom and close focus show more dark space between bright cores. Median nearest-neighbor distance grew from 5.93 to 18.33 world units. The radius containing 90% of centers grew from 113.42 to 346.14. Some stars still overlap along the line of sight. The before/after private music overview had zero differing pixels. The five paired views are in the ignored local contact sheet `data/private/refinement/comparison.jpg`, with full-resolution originals in the sibling `before/` and `after/` directories. To repeat locally, run `PLAYWRIGHT_BROWSERS_PATH=/tmp/mg-playwright node data/private/refinement/review.mjs candidate`. Both private graph files retain their original hashes. The two root-level untracked screenshots predate this work.

**Private movie orbit benchmark** used Chromium 159.0.8154.6, ANGLE/Vulkan SwiftShader, DPR 1, 4,000 nodes, six warm-up frames and 48 measured frames per view. Each sample applied a 0.009-radian orbit step. Desktop sampled the rotated view and portrait sampled the initial view. Adaptive backing resolution reached 0.65 in all four runs.

| Viewport | Baseline median / p95 | Revised median / p95 |
| --- | ---: | ---: |
| Desktop 1440 × 900 | 66.6 / 66.7 ms | 66.6 / 83.3 ms |
| Portrait 390 × 844 | 66.6 / 66.7 ms | 66.6 / 66.8 ms |

One run per configuration showed similar median frame times and a slower desktop tail. Physical mobile graphics and a real on-screen keyboard remain unmeasured.

Lint, TypeScript and the production build passed. The final run passed 49 Vitest tests, 34 Playwright tests, 72 Python tests and the synthetic fixture check. Built catalog files matched the public inputs byte for byte.

All seven requested searches passed in the actual managed catalogs through Chromium's touch UI, including cycle and confirm for both ambiguous movie queries. Automated regression coverage uses invented records for duplicate titles, short exact names, title-plus-credit, shared prefixes and desktop/touch cycling. The production capture script also exercised the 488-title public cinema.

The exposed design skills include `sites:sites` for site work, `imagegen` for raster assets and `visualize:visualize` for interaction studies. This session lists no dedicated frontend-design or browser-testing skill. The repository supplies Playwright desktop/touch tests, `scripts/capture.mjs` for public views and `scripts/benchmark-movies.mjs` for seeded performance runs. Build first, then run `npm run test:e2e`. This machine has a Chromium 159 headless shell cached under `/tmp/mg-playwright`, usable with `PLAYWRIGHT_BROWSERS_PATH=/tmp/mg-playwright`. See [AGENTS.md](AGENTS.md) for the full commands.
