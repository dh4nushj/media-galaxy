# Media Galaxy contributor guide

Media Galaxy is a static 3D discovery atlas. Keep the fixture small until data rights and performance have been verified.

## Architecture

- `src/graph` owns the versioned JSON contract, runtime validation, repository loader and pure graph queries. Adjacency is directed and sorted by decreasing similarity.
- `src/render` owns Three.js resources, picking and the camera. It accepts validated data and reports node IDs. Keep React, network requests and application state out of this directory.
- `src/ui` owns HTML controls, selection and accessible alternatives to canvas picking. Lazy load each medium independently. Ignore stale loads when switching.
- `data/scripts` is the offline Python 3.11+ pipeline. Commit reproducible public fixture files. Keep raw inputs, credentials and local environments out of Git.
- Use no third-party runtime services, externally hosted fonts or credentials in the browser. Check redistribution and attribution before importing data or art.

## Commands

Use Node 22.12+ and npm. Run `npm ci`, then `npm run dev`. Run `python3 -m venv .venv` for an isolated pipeline environment. Synthetic fixture generation uses only the standard library. For all Python tests and real music builds, use Python 3.14 and install the tested dependencies with `.venv/bin/python -m pip install -r data/requirements-layout.txt`. See docs/MUSIC-DATA.md for input hashes, cache behavior and dataset licensing. Run `npm run data:generate` to rebuild and `npm run data:check` to verify tracked output. Run `.venv/bin/python -m unittest discover -s data/scripts` for offline similarity and determinism tests.

Run `npm run lint`, `npm run build`, `npm test` and `npm run test:e2e` before handoff. Install Chromium with `npx playwright install chromium` for browser tests. Set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to use an installed Chromium. Serve the built dist directory with `npm run preview`.

## Quality bar

Validate unknown data at the loader boundary. Reject invalid IDs, positions, edges and weights. Model renderer cleanup explicitly. Respect reduced motion and keep selection reachable by keyboard even without WebGL. Test deterministic behavior using fixtures. Report benchmarks with browser, GPU, viewport, dataset size and sampling protocol. Keep planned work distinct from measured results. See docs/PLAN.md for milestones.

## Immersive interaction conventions

Open on the galaxy with no selection. Keep type-to-search passive and local. Use the HTML directory for touch discovery. Route visualization must use ordered, directed edges returned by the graph algorithm. Keep labels and node rendering bounded, honor reduced motion, and visually review desktop and mobile captures after shader or camera changes. After building, run `node scripts/capture.mjs` to regenerate the screenshots.

Private imports and derived files live only in ignored `data/imports/` and `data/private/`. Test with invented metadata. Keep private membership, screenshots, raw responses, playlist names and record-level examples out of Git and public/. Review explicit staged paths before committing changes to this workflow.
