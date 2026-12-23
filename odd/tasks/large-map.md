# Large 10-player map

Add a second, much larger Pastel Ito town map based on the original two-house design, keep the original map, and let players choose either map (solo and in online rooms).
Branch: `feat/large-map`.

## Specs

- S1: "me gustaria que hagamos otro mapa y mas grande para 10 personas, podemos basarnos en el primero si queres, me gustaria que fuese mucho mas grande el mapa porque el que tiene ahora es pequeño"
- S2: "me malinterpretaste, queria conservar el mapa original y al mismo tiempo tener un mapa nuevo para poder elegir entre el existente y el nuevo grande"

## Tasks

- T1 (S1, commit "feat: add the large four-house avenue map spec", commit 38084bd): build the large town spec in `src/shared/mapspec.js` from reusable house lots, preserve the classic map via `?map=classic`, make the large map the default, and add geometry/nav tests.
- T2 (S1, commit "feat: render town maps from their layout", commit cf0a61a): generalize the town renderer in `src/features/world/world.js` (houses, vehicles, grounds, props, magic, mannequins) and scale view/fog/shadow/sky ranges from map bounds in `src/core/core.js`; block non-default maps from multiplayer.
- T3 (S1, commit "docs: document the large default map", commit 9939e08): update README/CONTRIBUTING, rebuild `index.html`, and run `npm run check` plus browser visual checks on both maps.
- T4 (S2, reopened, commit 8721095): make the original classic map the default again, keep the large map selectable via `?map=grande` and a visible Map selector on the title screen; update map tests.
- T5 (S2, commit 8721095): make map choice part of online rooms: validate/sync room map in protocol and server, send client map on create/join, reject mismatched joins with the expected map and auto-reload the guest to that map; show map in create panel, lobby, room list and invite links; update protocol/room tests.
- T6 (S2, commit 8721095): update README/docs, rebuild `index.html`, run `npm run check`, and browser-verify both maps and map selection.

## Log

- L1 (user, verbatim): "me gustaria que hagamos otro mapa y mas grande para 10 personas, podemos basarnos en el primero si queres, me gustaria que fuese mucho mas grande el mapa porque el que tiene ahora es pequeño"
- D1 (decision): build the large map as the new default `main`-equivalent map (`id: 'grande'`) so solo and room multiplayer always share one map; keep the original two-house arena as `?map=classic` (local only) and the hidden test arena unchanged.
- D2 (decision): large layout is 120x80 m (2x each axis, 4x area of the 60x40 m classic map) with four two-storey houses around a central crossroads, long avenue, expanded yards and backyards, 20 mirrored spawns and extra cover.
- L2 (user, verbatim): "me malinterpretaste, queria conservar el mapa original y al mismo tiempo tener un mapa nuevo para poder elegir entre el existente y el nuevo grande"
- D3 (decision, correcting D1): the original classic map returns as the default map; the title screen exposes a visible Map selector between classic and grande. The selected map reloads the page. Online rooms store and display their map; guests whose loaded map differs reload to the room's map and reopen the join panel.
- E1 (evidence, T1): `tests/maps.test.js` asserts default `grande` map is >=2x each classic span, 4 lots/links, >=10 spawns, spawns clear of solids on both maps, rotational symmetry; `node --test tests/maps.test.js tests/bots.test.js` 14/14 pass (grande nav: 214 solids, 20 spawns, 13,126 nav nodes, 99 ms build).
- E2 (evidence, T2): `node --test` 51/51 pass after `npm run build`; browser checks on `http://localhost:3055` loaded `?autostart` (grande: 214 solids, 4 lots, 20 spawns, 10 chunks, 16 mannequins, no fatal), `?map=classic&autostart` (110 solids, 2 lots, 14 spawns, 5 chunks, 14 mannequins, no fatal) and `?map=test&autostart` (15 solids, no fatal). Aerial and street-level screenshots confirmed the four-housed crossroads town and the classic street look.
- E3 (evidence, T3): independent `gentle-ai-verify` returned PASS for S1: classic solids/platforms/links/spawns/bounds deep-equal baseline `dae32ed`, grande 120x80 with 4 lots, 20 unique mirrored spawns clear of solids, 4 stair links, both maps render headless with no fatal, view scale classic/test 1 and grande sqrt(2), `npm run check` exit 0 with 51/51 tests and `index.html is current`. Native RDD review attempted on lineage `review-ca1ed8d90a5be8a6`; blocked by user configuration (no model assigned to `review-risk` in Gentle Shell agent model routing), prepared_reviewers 0, mutation none. Residual risk item 6: no committed automated pixel-parity test; browser screenshot comparison was manual.
- E4 (evidence, T4-T6, commit 8721095): `npm run check` exit 0 with 55/55 tests and `index.html is current`. Browser checks on `http://localhost:3056`: default `/` loads `classic` with visible Mapa selector (`classic`/`grande`); selecting `grande` navigates to `/?map=grande` and MAP.id becomes grande; create room on grande shows `createRoomMap: Avenida grande` and lobby `lobbyMap: Avenida grande`, `NET.config.map: grande`. Guest opened `/` on classic, entered the grande room code; server replied wrong-map, page redirected to `/?map=grande&room=SPKPFD`, join panel reopened with prefilled code and note, sessionStorage redirect key cleared, and rejoining reached the lobby on grande. No secrets stored in pending redirect. Protocol version bumped to 6 with room map validation and relay tests.
- E5 (evidence, verification): independent `gentle-ai-verify` returned PASS for S2 and S1 regression: default/query map selection, protocol v6 map validation, server room map enforcement, client redirect/reopen metadata, both maps allowed online while test blocked, `npm run check` 55/55 and bundle current, classic/grande map data and grande nav deep-equal baseline 38f4408. Native review for this candidate remains unavailable: same Gentle Shell configuration blocker reported for lineage review-81fdd4e61636f685 (no model assigned to review-risk).
