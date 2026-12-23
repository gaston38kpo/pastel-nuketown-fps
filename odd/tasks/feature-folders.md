# Feature-folders project restructure

Refactor the Pastel Ito repository from a flat root + numbered `src/` layout into feature folders with an explicit build manifest, without changing runtime behavior or the self-contained single-file build contract.
Branch: `refactor/feature-folders`. Risk: item 3 (shared bundle/build contract consumed by tests, server and Docker).

## Specs

- S1: Organize the project structurally with feature folders. User: "quiero que organicemos el proyecto, estructuralmente, con la estructura de carpetas por feature".
- S2: Apply both recommendations: (a) establish the boundary first (explicit ordered manifest in `scripts/build.mjs`, classic scripts keeping current global scope semantics, zero behavior change); (b) then move `src/` into `core/`, `shared/`, `features/<x>/`, `entry/`, move dual-runtime shared modules to `src/shared/`, move server to `server/`, tests to `tests/` or colocated, and remove generated `index.html` plus `shots/` and `.playwright-mcp/` from version control. User: "genial vamos con todas tus recomendaciones".
- S3: All existing checks stay green: `npm test` (node --test), `npm run check`, `node scripts/build.mjs --check`; the built `index.html` remains self-contained and behaviorally identical.

## Tasks

- T1 (S3, route inline, commit 8c181b1): explicit ordered manifest `src/manifest.json` read by `scripts/build.mjs`; byte-identical bundle before moves.
- T2 (S1-S3, route inline, commit 8c181b1): move bundle sources to `src/entry/{00-head.html,01-body.html,main.js}`, `src/core/core.js`, `src/features/{world,physics,weapons,actors,fx,game,network,ui,settings}/*.js`; update manifest.
- T3 (S2-S3, route inline, commit 8c181b1): move dual-runtime `mapspec.js`, `bots.js`, `bots.sim.js`, `net-protocol.js` to `src/shared/`; update server import/paths and tests.
- T4 (S2-S3, route inline, commit 8c181b1): move `server.mjs` to `server/server.mjs`; update ROOT_DIR, package.json scripts, clear-stale-server regex, Dockerfile CMD, deploy/provision.sh ExecStart.
- T5 (S2-S3, route inline, commit 8c181b1): move root tests to `tests/`; update read/require/import paths and layout assertions (version-sync, self-contained).
- T6 (S2, route inline, commit 8c181b1): README/CONTRIBUTING layout docs, issue template path, .gitignore for `.playwright-mcp/` and `.atl/`; kept `shots/` (README images) and `index.html` tracked (Dockerfile/tests contract).
- T7 (S3, route inline, commit 8c181b1): `npm run check` green (47 pass, 0 fail), `build.mjs --check` current, normalized bundle comparison vs baseline identical except script labels. Pre-existing failure fixed: self-contained head assertion ignored w3.org xmlns inside the favicon data URI.

## Log

- L1 (user, verbatim): "quiero que organicemos el proyecto, estructuralmente, con la estructura de carpetas por feature, estas de acuerdo o recomendas otro tipo de orden y organizacion? espero tu respuesta a mi pregunta"
- L2 (user, verbatim): "genial vamos con todas tus recomendaciones"
- D1 (decision, approved plan): two steps — first explicit load-order manifest in build (keep classic scripts / single-file output, no bundler), then feature folders + path updates + artifact cleanup. No behavior change.
- E1 (evidence, T7): commit 8c181b1 on refactor/feature-folders; node --test 47 pass / 0 fail; npm run check exit 0; bundle normalized diff vs b9d508c identical (971218 bytes vs 962060 chars baseline+labels).
- E2 (evidence): pre-existing baseline failure in self-contained.test.js (favicon data URI contains http://www.w3.org/2000/svg) reproduced against HEAD before the fix.
