# Large 10-player map

Add a second, much larger Pastel Ito town map based on the original two-house design, and make it the default playable map so 10-player solo and online matches share the same larger arena. Keep the original map available locally as `?map=classic`.
Branch: `feat/large-map`.

## Specs

- S1: "me gustaria que hagamos otro mapa y mas grande para 10 personas, podemos basarnos en el primero si queres, me gustaria que fuese mucho mas grande el mapa porque el que tiene ahora es pequeño"

## Tasks

- T1 (S1, commit "feat: add the large four-house avenue map spec", commit 38084bd): build the large town spec in `src/shared/mapspec.js` from reusable house lots, preserve the classic map via `?map=classic`, make the large map the default, and add geometry/nav tests.
- T2 (S1, commit "feat: render town maps from their layout", commit cf0a61a): generalize the town renderer in `src/features/world/world.js` (houses, vehicles, grounds, props, magic, mannequins) and scale view/fog/shadow/sky ranges from map bounds in `src/core/core.js`; block non-default maps from multiplayer.
- T3 (S1, commit "docs: document the large default map", commit 9939e08): update README/CONTRIBUTING, rebuild `index.html`, and run `npm run check` plus browser visual checks on both maps.

## Log

- L1 (user, verbatim): "me gustaria que hagamos otro mapa y mas grande para 10 personas, podemos basarnos en el primero si queres, me gustaria que fuese mucho mas grande el mapa porque el que tiene ahora es pequeño"
- D1 (decision): build the large map as the new default `main`-equivalent map (`id: 'grande'`) so solo and room multiplayer always share one map; keep the original two-house arena as `?map=classic` (local only) and the hidden test arena unchanged.
- D2 (decision): large layout is 120x80 m (2x each axis, 4x area of the 60x40 m classic map) with four two-storey houses around a central crossroads, long avenue, expanded yards and backyards, 20 mirrored spawns and extra cover.
- E1 (evidence, T1): `tests/maps.test.js` asserts default `grande` map is >=2x each classic span, 4 lots/links, >=10 spawns, spawns clear of solids on both maps, rotational symmetry; `node --test tests/maps.test.js tests/bots.test.js` 14/14 pass (grande nav: 214 solids, 20 spawns, 13,126 nav nodes, 99 ms build).
- E2 (evidence, T2): `node --test` 51/51 pass after `npm run build`; browser checks on `http://localhost:3055` loaded `?autostart` (grande: 214 solids, 4 lots, 20 spawns, 10 chunks, 16 mannequins, no fatal), `?map=classic&autostart` (110 solids, 2 lots, 14 spawns, 5 chunks, 14 mannequins, no fatal) and `?map=test&autostart` (15 solids, no fatal). Aerial and street-level screenshots confirmed the four-housed crossroads town and the classic street look.
- E3 (evidence, T3): independent `gentle-ai-verify` returned PASS for S1: classic solids/platforms/links/spawns/bounds deep-equal baseline `dae32ed`, grande 120x80 with 4 lots, 20 unique mirrored spawns clear of solids, 4 stair links, both maps render headless with no fatal, view scale classic/test 1 and grande sqrt(2), `npm run check` exit 0 with 51/51 tests and `index.html is current`. Native RDD review attempted on lineage `review-ca1ed8d90a5be8a6`; blocked by user configuration (no model assigned to `review-risk` in Gentle Shell agent model routing), prepared_reviewers 0, mutation none. Residual risk item 6: no committed automated pixel-parity test; browser screenshot comparison was manual.
