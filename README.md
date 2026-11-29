# CONTRALIKE — Steel Run

## ▶ Play it live: **https://kcoaguila-dev.github.io/contralike/**

A 2D Contra-style run-and-gun in **TypeScript (strict) + Vite + PixiJS v8 + Vitest**, built from the rival teardown in `docs/rival-teardown-summary.md`: rivals lose players to friction — pixel-exact hurtboxes, stiff 1987 movement, off-screen cheap hits, melee locked behind gun cooldowns, and sub-hour campaigns — not to nostalgia.

**Play locally:** `npm install && npm run dev` — P1: WASD + Space jump, J fire, K dash, L deflect, I aim-lock, U swap. P2: press **Enter** to join (Arrows + Numpad). Or use the title-screen buttons: Standard (3 HP), Classic Arcade (1-hit), Boss Rush.

## What's in Phase 1 (this push)

- **Pure deterministic 60 Hz sim** (`src/sim/`, zero Pixi/DOM/audio imports) with a one-way typed event bus, pre-allocated projectile pool (512), and seeded RNG — headless Vitest invariants included.
- **Concurrent player FSMs**: `LocomotionState` × `CombatState` discriminated unions, never an n×m state explosion.
- **Forgiving core hurtbox**: 12×22 standing / 14×14 jumping-crouching inside a 32×48 sprite.
- **Modern mobility**: 100 ms jump buffer, 85 ms coyote, jump-cut variable height, drop-through one-way platforms, 180 ms i-frame dash with momentum decay.
- **Weapons with jobs, two slots**: Blaster / Spread (crowd+diagonal) / Piercing Laser (armored lines) / Arc Grenade (elevated cover). Death drops one tier, never to zero. **Melee bullet-deflect on its own cooldown**, independent of fire rate.
- **No cheap hits**: enemies cannot fire until their AABB has been inside the camera viewport for **300 ms**; snipers telegraph 0.35 s.
- **2P local co-op from commit 1**: `players[]`/`inputs[]` arrays, paired pickups, boss HP ×1.5, 10 s downed + 1.5 s channel revive, drop-pod catch-up after 2 s snagged behind camera — no screen-drag deaths, no friendly fire.
- **Stage 1 — Crimson Dockyard**: handcrafted 4 beats (safe intro → multi-tier catwalks at 45° sightlines → Harbour Guardian miniboss → Dockyard Leviathan, 3 phases), checkpoints immediately before miniboss and boss, <0.5 s respawn in Standard.
- **Render**: PixiJS v8, fixed-timestep + interpolation (60/120/144 Hz displays), 4-tier luminance hierarchy, hit-stop + screen shake + pooled particles driven purely by sim events. Procedural WebAudio SFX, no assets.

## Architecture & division of labor

See `docs/ARCHITECTURE.md` (contracts, Neon vs Hydrogen task split, phased plan). Tuning lives in `src/data/tuning.ts` — feel changes are data edits.

## Verify

```bash
npm run typecheck
npm test
npm run build
```
