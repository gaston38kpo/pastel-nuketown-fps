# Large 10-player map

Add a second, much larger Pastel Ito town map based on the original two-house design, and make it the default playable map so 10-player solo and online matches share the same larger arena. Keep the original map available locally as `?map=classic`.
Branch: `feat/large-map`.

## Specs

- S1: "me gustaria que hagamos otro mapa y mas grande para 10 personas, podemos basarnos en el primero si queres, me gustaria que fuese mucho mas grande el mapa porque el que tiene ahora es pequeño"

## Tasks

- T1 (S1, commit "feat: add the large four-house avenue map spec"): build the large town spec in `src/shared/mapspec.js` from reusable house lots, preserve the classic map via `?map=classic`, make the large map the default, and add geometry/nav tests.
- T2 (S1, commit "feat: render town maps from their layout"): generalize the town renderer in `src/features/world/world.js` (houses, vehicles, grounds, props, magic, mannequins) and scale view/fog/shadow/sky ranges from map bounds in `src/core/core.js`; block non-default maps from multiplayer.
- T3 (S1, commit "docs: document the large default map"): update README/CONTRIBUTING, rebuild `index.html`, and run `npm run check` plus browser visual checks on both maps.

## Log

- L1 (user, verbatim): "me gustaria que hagamos otro mapa y mas grande para 10 personas, podemos basarnos en el primero si queres, me gustaria que fuese mucho mas grande el mapa porque el que tiene ahora es pequeño"
- D1 (decision): build the large map as the new default `main`-equivalent map (`id: 'grande'`) so solo and room multiplayer always share one map; keep the original two-house arena as `?map=classic` (local only) and the hidden test arena unchanged.
- D2 (decision): large layout is 120x80 m (2x each axis, 4x area of the 60x40 m classic map) with four two-storey houses around a central crossroads, long avenue, expanded yards and backyards, 20 mirrored spawns and extra cover.
