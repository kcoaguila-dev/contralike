# Architecture — Contralike

## Repository layout

```
index.html               Title/HUD shell, mode buttons (Standard / Classic / Boss Rush)
src/
  main.ts                Fixed-timestep loop: accumulate (clamp 250ms) -> step 60Hz -> render(alpha)
  sim/                   PURE simulation — no pixi.js, DOM, or audio imports, ever
    types.ts             World/Player/Enemy structs, concurrent FSM unions, PlayerInput
    constants.ts         FIXED_DT = 1/60, pool sizes, ms->ticks
    events.ts            One-way typed event bus (HIT_CONFIRMED, PARRY_DEFLECT, ...)
    collision.ts         AABB, hurtbox (12x22 / 14x14), one-way platform resolution
    rng.ts               Seeded mulberry32 (determinism; Math.random is banned in sim)
    player.ts            Mobility (buffer/coyote/cut/dash), 8-way aim, weapons, deflect
    enemies.ts           Enemy FSMs + the 300ms camera-bound firing gate
    boss.ts              Boss/miniboss phase thresholds, volley cadence/count contracts
    projectiles.ts       Pre-allocated 512-slot pool, zero allocation in play
    sim.ts               createWorld + step(world, inputs) orchestration, camera, co-op, respawn, hash
  data/
    tuning.ts            ALL feel constants + weapon table (externalized tuning, rule 6)
    stage1.ts            Handcrafted Stage 1: platforms, spawns, paired pickups, checkpoints
  render/renderer.ts     PixiJS v8, interpolation, 4-tier luminance, pooled particles
  audio/synth.ts         Procedural WebAudio; consumes events only
  input/input.ts         Keyboard + gamepad, remappable bindings (localStorage), P1/P2
tests/invariants.test.ts Headless proof of the spec invariants
```

`tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noFallthroughCasesInSwitch` — the sim compiles under all of them.

## Non-negotiable rules (enforced)

1. Headless separation — `src/sim/` imports nothing from Pixi/DOM/audio; verified by import audit + headless tests.
2. Fixed timestep 60 Hz + render interpolation by leftover alpha.
3. One-way events — sim emits, render/audio consume; sim never calls back.
4. No ECS framework — typed arrays + object pools; barrage = zero GC.
5. Concurrent FSMs — locomotion × combat unions per player.
6. Externalized tuning in `src/data/`.

## Division of labor

### Neon (architecture & contracts — multi-file)
- Repository layout, tsconfig strictness, sim/render boundary.
- `types.ts` / `events.ts` / `constants.ts` / `collision.ts` / `boss.ts` contracts.
- Fixed-timestep loop, camera/co-op systems, determinism hash, invariant test design.
- Any refactor touching more than one sim module.

### Hydrogen (discrete features — single-file, against locked interfaces)
- New enemy behaviors inside `enemies.ts` switch cases.
- New weapon rows in `data/tuning.ts` + firing pattern tweak in `player.ts`.
- Boss phase patterns (volley count/cadence in `boss.ts` data).
- Level JSON/script data for Stages 2–6 in `src/data/`.
- HUD/VFX polish in `render/renderer.ts` + SFX voices in `audio/synth.ts`.

## Phased build plan

- **Phase 1 (this push):** architecture + playable greybox vertical slice — Stage 1 (4 beats, miniboss, 3-phase boss), 1P/2P co-op, all invariant tests green.
- **Phase 2 (Hydrogen-heavy):** Stages 2–3 (cyan orbital elevator, amber reactor — distinct biome palettes + one hazard each), sniper/grenadier variants, segment practice mode.
- **Phase 3 (Neon):** PixelLab 16-bit neo-ar / 90s anime-pixel sprite swap behind the existing renderer contract (sprite bounds stay 32×48; hurtbox unchanged), Aseprite sheets.
- **Phase 4:** Stages 4–6, Boss Rush polish, Mirror/Hard remix (pattern/cadence remix, never HP sponges), Steam Remote Play Together packaging.
- **Phase 5:** Feel pass from playtest (hit-stop/shake tuning in data only), demo = free Stage 1.
