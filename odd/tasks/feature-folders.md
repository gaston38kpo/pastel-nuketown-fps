# Feature-folders project restructure

Refactor the Pastel Ito repository from a flat root + numbered `src/` layout into feature folders with an explicit build manifest, without changing runtime behavior or the self-contained single-file build contract.
Branch: `refactor/feature-folders-split` (chained slices over base `b9d508c`). Risk: item 3 (shared bundle/build contract consumed by tests, server and Docker).

## Specs

- S1: Organize the project structurally with feature folders. User: "quiero que organicemos el proyecto, estructuralmente, con la estructura de carpetas por feature".
- S2: Apply both recommendations: (a) establish the boundary first (explicit ordered manifest in `scripts/build.mjs`, classic scripts keeping current global scope semantics, zero behavior change); (b) then move `src/` into `entry/`, `core/`, `shared/`, `features/<x>/`, move dual-runtime shared modules to `src/shared/`, move the server to `server/`, tests to `tests/`, and ignore generated `.playwright-mcp/` and `.atl/`; `shots/` and tracked `index.html` stay. User: "genial vamos con todas tus recomendaciones".
- S3: All existing checks stay green: `npm run check`, `node --test`, `node scripts/build.mjs --check`; the built `index.html` remains self-contained and behaviorally identical.

## Tasks

- T1 (S3, commit "build: read bundle load order from src/manifest.json"): explicit ordered manifest `src/manifest.json` read by `scripts/build.mjs`; byte-identical bundle.
- T2 (S1-S3, commit "refactor: move dual-runtime modules into src/shared"): move `mapspec.js`, `bots.js`, `bots.sim.js`, `net-protocol.js` to `src/shared/`; update server import/path, manifest, test requires, syntax check.
- T3 (S2-S3, commit "refactor: move the relay server into server/"): move `server.mjs` to `server/server.mjs`; update ROOT_DIR, package.json scripts, clear-stale-server regex, Dockerfile CMD, deploy/provision.sh ExecStart, tests.
- T4 (S1-S3, commit "refactor: move the HTML shell into src/entry"): head/body to `src/entry/`; also fixed pre-existing failing self-contained head assertion (w3.org xmlns inside favicon data URI).
- T5 (S1-S3, commit "refactor: move core utilities and boot entry into src/core and src/entry"): `core.js`, `main.js`.
- T6 (S1-S3, commits "refactor: move world scene into src/features/world", "refactor: move physics and weapons into src/features", "refactor: move actors and effects into src/features", "refactor: move match logic into src/features/game", "refactor: move multiplayer client into src/features/network", "refactor: move HUD and settings into src/features"): one or two features per commit, manifest updated each time, bundle rebuilt.
- T7 (S2-S3, commit "refactor: move node --test suites into tests/"): tests moved to `tests/` with path updates.
- T8 (S2, final docs commit): README/CONTRIBUTING layout docs, issue template path, .gitignore, syntax-check path fix.
- T9 (S3): `npm run check` green (47 pass, 0 fail), `build.mjs --check` current; bundle compared to baseline identical except script labels.

## Log

- L1 (user, verbatim): "quiero que organicemos el proyecto, estructuralmente, con la estructura de carpetas por feature, estas de acuerdo o recomendas otro tipo de orden y organizacion? espero tu respuesta a mi pregunta"
- L2 (user, verbatim): "genial vamos con todas tus recomendaciones"
- D1 (decision, approved plan): explicit load-order manifest in build (classic scripts, single-file output, no bundler), then feature folders + path updates + cleanup. No behavior change.
- D2 (decision, user): native review blocked with `lens_context_budget_exceeded` on the single big commit (~63 paths / 23k lines); user chose to split into small chained commits and retry review. Chain rebuilt on `refactor/feature-folders-split`; original single-commit state kept at `backup/full-restructure`.
- E1 (evidence): every slice ran `node --test` green (47 pass from T4 on; only the pre-existing baseline favicon assertion failed before T4). Final `npm run check` exit 0 with `index.html is current`.
- D3 (decision/evidence, review retry after split): per-slice assess on the chain: slice 1 (manifest) and slice 2 (shared modules) => risk medium, reviewDue false (under_budget). Slice 3 (server move) => risk high, reviewDue true; START created lineage review-4ef6f1030d34d49c and the capture group was blocked by provider config: `review-risk` has no model assigned in the agent model routing config (no models.json / subagents.json entry). Actor: user. No reviewer ran; no authority burned.
- D4 (fix): added `.gitattributes` with eol=lf after checkout on Windows (autocrlf=true) rewrote sources to CRLF and made `build.mjs --check` fail on branch switch.
- E2 (evidence): independent verifier (gentle-ai-verify) returned S1/S2/S3 Met on the single-commit state: 47/47 tests, build check exit 0, normalized bundle SHA-256 equal, server loopback probe `/` 200 exact index, `/net-protocol.js` 200 exact protocol, 404 unknown, no stale path references.
