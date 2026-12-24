# Pastel Ito — Browser Multiplayer FPS Game

Pastel Ito is a free-to-play first-person shooter (FPS) game that runs entirely in the browser. Built with Three.js and vanilla JavaScript, it features a pastel-styled two-house arena with host-authoritative multiplayer over WebSockets. Create a room for up to 10 players, or enter the reserved `usertesting` name to play solo against configurable bots. No downloads, no plugins, no accounts — open the page and play.

![Pastel Ito title screen showing the pastel-coloured arena map with houses, a bus, and a truck](shots/title.png)

## Features

- **Browser-based FPS** — runs in any modern browser (Chrome, Firefox, Edge, Safari) with no install
- **Graphics quality presets** — choose Automática, Alta, Media or Baja in the game settings; Baja cuts particle counts, disables dynamic shadows, hides most clouds, and lowers the render resolution for low-spec PCs
- **Multiplayer rooms** — host-authoritative relay server supports up to 10 players per room with client-side interpolation and prediction
- **Named private rooms** — create a custom room name, optionally protect it with a password, and share a six-character invite code
- **Human-first matches** — multiplayer rooms default to zero bots; only the `usertesting` host can choose 0–3 bots before each round
- **Self-contained hosting** — the page, room browser, WebSocket relay, renderer, music, and game resources all run from the same deployment
- **AI bots** — three difficulty levels (easy, normal, hard) with navigation mesh pathfinding, burst-fire combat, and retreat behaviour
- **Four weapons** — BUBBLEGUN (full-auto SMG), MARSHMALLOW (9-pellet shotgun), LOLLIPOP (semi-auto rifle with 2.2x headshot multiplier) and MERINGUE (bazooka with a straight-flying explosive rocket and splash damage)
- **Grenades** — press G to throw a bouncing, fused pastel grenade with radius damage (2 max, one recharges every 30 seconds and they refill on respawn); throws and explosions are synced in multiplayer
- **LAN play** — the relay accepts any origin by default, so players on a local network can join without configuration
- **Single-file build** — the entire client compiles to one `index.html` via a Node.js script that runs on Windows, macOS and Linux; no bundler, no framework
- **First to 25 kills or 3 minutes** — free-for-all match format with respawns, spawn shields, killfeed, a live scoreboard and a 3-minute countdown; when time runs out the current leader wins and players can immediately replay in the same room

## Tech stack

| Layer | Technology |
|---|---|
| Rendering | Three.js 0.128 (bundled into the local single-file build) |
| Client language | Vanilla JavaScript (ES2020+, no transpiler) |
| Networking | WebSocket via the [`ws`](https://github.com/websockets/ws) library |
| Server | Node.js >= 18.14 (ES modules, `node:http` + `ws`) |
| Multiplayer model | Host-authoritative relay with snapshot/event messages |
| Build | `scripts/build.mjs` (cross-platform Node script that concatenates the files listed in `src/manifest.json` into `index.html`; `build.sh` is a thin POSIX wrapper) |
| Tests | Node.js built-in test runner (`node --test`) |
| Deployment | systemd + nginx + TLS on Ubuntu 24.04 (`deploy/provision.sh`) |

## Quick start

**Prerequisites:** Node.js >= 18.14 and npm.

```bash
npm install
npm run dev        # builds index.html, then starts the local game service
```

The build and dev scripts are cross-platform, so they work in PowerShell or CMD as well as in POSIX shells. Open `http://localhost:3000` in a modern browser. Click the canvas to lock the pointer and start playing.

For multiplayer, enter a nickname and room name, optionally set a password and bot count, then create the room. Share the invite link or six-character code; passwords are entered separately and are never included in listings or invite links.

### How to play on LAN with friends

The WebSocket relay accepts any origin by default. Players on your local network can connect at `http://<your-ip>:3000` without any configuration. To restrict origins in production, set `ALLOWED_ORIGINS` in `deploy/provision.sh`.

### Maps

The original two-house **Ito clásico** arena is the default. Use the title-screen **Mapa** selector to switch to **Avenida grande**, a 120 × 80 m town (four times the classic area) with four two-storey houses around a central crossroads, a long avenue, expanded yards with cover crates and 20 mirrored spawn points, to **El arenero**, a 100 × 100 m pastel take on Counter-Strike's two-site desert map with the classic lanes and callouts (Base T, Medio, Puerta medio, Base CT, Sitio A, Sitio B, Puerta B, Rampa CT, Fondo/Larga, Fosa, Oscuro, Oscuro bajo and Baranda/Casita), extra shortcut corridors (Tubo oeste, Paso de oscuro, Paso de A, Paso de largo, Paso de B and Paso de A norte) and cover of every height from low barriers to tall pillars, or to the **Mapa de pruebas**, a small flat arena with a clear shooting lane, known-size obstacle blocks and a stepped deck. The testing map is local-only and its bots are immobile target dummies. Solo matches use the selected map, and the direct `?map=grande`, `?map=dust2` and `?map=test` links still work.

Online rooms keep the host's chosen map. It is shown in the create-room panel, lobby, public room list and invite links. If a guest loads a different map, the game reloads the room's map and reopens the join panel before they join; room passwords are never stored for that redirect.

### Testing map and usertesting mode

The **Mapa de pruebas** is hidden from the map list and only appears for `usertesting`; it works only in local matches and its bots never move. Type `usertesting` as the player name (case-insensitive) to reveal a **Modo pruebas** panel where you can choose 0–10 bots and whether they are immobile target dummies or normal AI bots. Those settings apply to solo matches on any map, including the testing map. Only `usertesting` can start a local **Partida con bots** or create/configure multiplayer rooms with bots; other players can create and join human-only rooms, and cannot launch local bot matches (including the testing map).

## Controls

| Input | Action |
|---|---|
| W A S D | Move |
| Mouse | Look (pointer lock) |
| Left click | Fire |
| Right click (hold) | Aim down sights — tighter spread, zoom and reduced recoil; the LOLLIPOP rifle uses a full sniper scope |
| Scroll wheel | Cycle weapon |
| 1 / 2 / 3 / 4 | Select BUBBLEGUN / MARSHMALLOW / LOLLIPOP / MERINGUE |
| R | Reload |
| G | Throw a grenade (max 2; +1 every 30 s, refilled on respawn) |
| Shift | Sprint |
| Space | Jump |
| C (hold) | Crouch |
| C ×2 (quick double tap) | Slide for 1 second; jumping cancels the slide; keep C held on the second tap to stay crouched when the slide ends |
| Tab (hold) | Scoreboard |
| Esc | Release pointer / pause |

## Weapons

| # | Name | Type | Mag | Damage | Notes |
|---|---|---|---|---|---|
| 1 | BUBBLEGUN | SMG | 30 | 15 | Full-auto, 720 RPM, 1.9x headshot |
| 2 | MARSHMALLOW | Shotgun | 7 | 13 × 9 | Pump-action, 95 RPM, close range |
| 3 | LOLLIPOP | Rifle | 10 | 52 | Semi-auto, 165 RPM, 2.2x headshot |
| 4 | MERINGUE | Bazooka | 1 | 115 (blast) | Semi-auto rocket, straight flight, 5.2 m splash radius, 2.4 s reload |

### Ammo

Every weapon starts with its full magazine plus reserve, and the reserve resets on respawn. During a life the reserve also recovers: each elimination adds a weapon-specific bonus to the current weapon's reserve (a full magazine for the BUBBLEGUN and MARSHMALLOW, 2 rounds for the LOLLIPOP, 1 rocket for the MERINGUE), and each weapon's reserve slowly regenerates one full magazine every 30 seconds (whether equipped or holstered) up to its starting maximum.

### Bazooka

The MERINGUE fires a straight-flying rocket that explodes on the first wall or actor it touches. A direct hit deals full blast damage; nearby targets take falloff damage within a 5.2 m radius, blocked by walls (standing in your own blast hurts you at reduced damage). You carry one rocket loaded with eight in reserve. In multiplayer the host simulates every rocket and relays spawn/explosion events, so guests see the same flight path and blast.

### Grenades

Press **G** to lob a grenade along your look direction. It arcs under gravity, bounces off the map and explodes after a short fuse with falloff radius damage; walls block the blast. You carry up to 2, one recharges every 30 seconds, and you get a fresh pair on every respawn, with a short throw cooldown. Standing in your own blast hurts you (at reduced damage). In multiplayer the host simulates every grenade and relays throw/explosion events, so guests see the same arc and blast.

## Architecture

Pastel Ito uses a single-file client architecture. The game ships as one `index.html` assembled by `scripts/build.mjs` from the feature-foldered sources in `src/`, in the order declared by `src/manifest.json`. There is no bundler, no framework, and no build tooling beyond that single Node script (`build.sh` is a POSIX wrapper around it). The scripts are classic `<script>` blocks sharing one global scope, so the manifest order is a real dependency.

```
src/
  manifest.json     ordered list of files concatenated into index.html
  entry/
    00-head.html    <head> styles and meta
    01-body.html    HUD markup
    main.js         boot, camera, render loop
  core/
    core.js         math utilities, constants
  shared/           dual-runtime modules (browser + Node server)
    mapspec.js      map geometry contract (classic/grande town lots, dust2 cell-grid arena, solids, platforms, stairs, spawns)
    bots.js         navigation mesh and bot AI (easy / normal / hard)
    net-protocol.js wire format, message validation, protocol constants
    bots.sim.js     headless bot simulation harness
  features/
    world/world.js        Three.js scene driven by mapspec.js lots and layout
    physics/physics.js    AABB collision, raycasts, movement
    weapons/weapons.js    weapon stats, viewmodel, grenade & rocket meshes
    actors/actors.js      character models, animation
    fx/fx.js              particles, tracers, muzzle flash, explosions
    game/game.js          match flow, player control, combat, grenades, bot wiring
    network/network.js    multiplayer client (WebSocket, interpolation, prediction, reconciliation, lag compensation)
    ui/ui.js              HUD, killfeed, scoreboard, screens
    settings/settings.js  settings panel, graphics quality presets, music player
server/
  server.mjs        host-authoritative WebSocket relay with rate limiting and backpressure
tests/              node --test suites (browser bundle, protocol, rooms, bots, graphics)
scripts/            build.mjs, clear-stale-server.mjs
deploy/             provision.sh (relay systemd/nginx/TLS provisioning)
```

`index.html` is a build artefact. Edit files in `src/`, then run `npm run build`.

## Development

```bash
npm run build      # reassemble index.html from src/
npm test           # run the test suite (node --test, 26 tests)
npm run check      # syntax-check every source file + tests + build freshness
```

The test suite covers bot navigation, weapon validation, wire protocol parsing, room lifecycle, origin allowlisting, and hostile-input rejection.

## Deployment

`deploy/provision.sh` provisions the multiplayer relay on a fresh Ubuntu 24.04 server. It sets up a systemd service, nginx reverse proxy, and TLS certificates. Configuration is via environment variables documented in the script header (`DOMAIN`, `SITE`, `ALLOWED_ORIGINS`, `BRANCH`).

## FAQ

**Does Pastel Ito require a download or install?**
No. Pastel Ito runs entirely in the browser. Open the page, click the canvas, and play. The only server-side requirement is Node.js >= 18.14 to run the WebSocket relay.

**How many players can join a multiplayer room?**
Up to 10 players per room. The server enforces this limit in the protocol (`MAX_PLAYERS = 10`).

**Can I play without other people?**
Yes, if you enter the `usertesting` player name. Solo mode fills the selected map with bots (8 by default, configurable from 0–10 in the Modo pruebas panel) across three difficulty levels. Bots use A* pathfinding on a navigation mesh and exhibit patrol, hunt, engage, reposition, and retreat behaviours; `usertesting` can also freeze them as target dummies.

**What browsers are supported?**
Any modern evergreen browser: Chrome, Firefox, Edge, and Safari. The game uses Pointer Lock, WebGL (via Three.js), and WebSockets.

**Is there a game engine or framework?**
No. Pastel Ito is written in vanilla JavaScript with Three.js for rendering. There is no React, no Unity, no Godot, and no bundler. The build step is a shell script that concatenates source files.

**How does multiplayer networking work?**
The server (`server/server.mjs`) runs a host-authoritative relay over WebSockets. Guests send sanitised, sequenced input at 60 Hz; the host simulates the round and publishes 30 Hz snapshots and events. Remote players are rendered through a 100 ms interpolation buffer on a host-clock timeline, so motion stays smooth under jitter. Guests predict their own movement and reconcile against the host's authoritative state by replaying every input the host has not acknowledged yet. Guest shots are resolved with host-side lag compensation: targets are rewound by the guest's measured round-trip time plus the interpolation delay, so they hit what the shooter saw. The wire format is defined in `src/shared/net-protocol.js`, a shared module used by both client and server.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full contribution protocol. In short:

- **Bug?** Open an issue with the bug template. Include browser, repro steps, and console output.
- **Feature idea?** Open an issue with the feature template. Explain why it is fun and what it touches.
- **Protocol change?** Open an RFC-style issue first. `src/shared/net-protocol.js` is a shared contract; do not change it in a drive-by PR.
- **PR?** Run `npm run check` before pushing. One concern per PR.

## License

Private. All rights reserved.
