# SALVAGE YARD — Build it, break it, sell the scrap

[![Salvage Yard](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![Salvage Yard rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/yannyonn94/best-physics-sandbox-game-20261129-0300/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![Salvage Yard reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/yannyonn94/best-physics-sandbox-game-20261129-0300/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)

**Concept:** a physics sandbox where destruction is the product. Weld beams, wheels, balloons, rockets and powder barrels into a contraption, launch it down the kicker ramp, and get paid in scrap for every part the crusher and the wrecking ball tear off it — **8 materials, 5 powered parts, 12 salvage contracts, 1 daily contract, combo multiplier up to x8, 5 yard ranks, 3 zones** (build yard, launch ramp, crusher).

## How it plays

1. **Build** — pick a tool (wood, steel, glass, rope, spring, wheel, crate, barrel, balloon, rocket, weld, delete) and drag or click parts into the yard. Parts are pinned while you build.
2. **Launch** — physics starts. Wheels drive, balloons lift, rockets thrust, springs bounce. The rig rolls down the kicker ramp and flies at the crusher.
3. **Break** — the crusher drums grind parts into scrap, the wrecking ball (drag it to aim, or hit QUAKE) smashes towers, powder barrels explode in chains. Breaks inside a 3-second window raise the combo multiplier, up to x8.
4. **Get paid** — every broken part pays its scrap value times the combo. Finish any of the 12 salvage contracts (or the daily one) for a bonus and climb from Rookie to Scrap King.

## What's inside

- A hand-written verlet physics engine (`game/src/physics.js`) — particles, breakable sticks, static segments, circle collisions, impact damage, explosions. No external engine, no network.
- Split source, one job per file: `config.js` (materials, contracts, ranks), `materials.js` (part factories), `builder.js` (build tools), `simulation.js` (yard, crusher, scoring), `contracts.js` (goals + ranks), `effects.js` (dust, sparks, floating text), `audio.js` (synthesized WebAudio sounds), `scenes.js` (staged screenshot scenes), `main.js` (loop, renderer, UI).
- Keyboard shortcuts: L launch, R rebuild, Q quake ball, C contracts, M sound, 1–0 pick a build tool.
- All sound is synthesized in the browser; all art is drawn flat on canvas. The game runs fully offline from static files.

## Play it

Serve `game/` with any static server and open `game/index.html` in desktop Chrome, or run `node serve.ts` if present. Screenshots live in `screenshots/` (cover first): the wrecking ball mid-swing, the half-built rocket cart, the crusher at work, and the full yard with contracts.

## Concept test (3 variants, scored before building)

- **A — Bridgewright's Gambit:** build bridges from 6 materials, drive a cart across 12 spans. Specificity 6/10, surprise 4/10 — a known genre, no twist.
- **B — Crate Quake:** earthquake warehouse, stack crates, wrecking ball, 9 materials, 14 quake levels. Specificity 7/10, surprise 5/10.
- **C — Salvage Yard (WINNER):** build it, break it, sell the scrap — you get paid for destroying what you built. Specificity 9/10, surprise 9/10, numbers: 8 materials, 5 powered parts, 12 contracts, 3 zones, combo x8, 5 ranks.

## Rebuild notes (fresh session, 29 Nov 2026)

The first build was written before the bounty opened, so the entry was
rewritten in full in a fresh session after opening — same concept, same
yard, every source file restructured and re-verified. Fixes in this pass:
Heavy Haul is now judged against its own 150kg target (the goal text and
the test finally agree); the Tower of Scrap collapse flag now lives on the
run state the contracts actually read; the crusher box, crane geometry and
combo window are named constants shared by the simulation and the HUD;
rebuilds are silent (no build sound on reset); the particle budget is
capped so chain explosions cannot flood the yard.

## Entry

- Competition: [best-physics-sandbox-game-20261129-0300](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
- `main.ts` hands the game in: it copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with the vendored make.fun library. Run it locally with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## License

SPDX-License-Identifier: MIT — see `LICENSE`.
