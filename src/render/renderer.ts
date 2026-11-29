// PixiJS v8 renderer — reads sim state only, never mutates it.
// Gate 2: real pixel-art sprites (public/assets/sprites, sliced by
// scripts/slice_sprites.py) on pooled Sprite instances, anchor (0.5, 1) so
// feet lock onto platforms, integer-snapped positions, nearest-neighbor
// textures (see assets.ts). Any missing texture falls back to the Gate 1
// greybox rectangle for that entity. Procedural animation juice stands in
// until multi-frame cycles exist: run bob + lean, crouch squash, jump
// tilt, dash afterimage ghosts, white hit-flash, muzzle flashes.
// 4-tier luminance hierarchy:
//   T1 cool desaturated parallax background + crane/girder silhouettes
//   T2 mid-tone platforms with bright cyan top edges
//   T3 saturated character sprites (P1 cyan / P2 orange)
//   T4 high-luminance projectiles with 1px dark outlines
// Positions are interpolated prevPos -> currPos by the frame alpha.
import { Application, ColorMatrixFilter, Container, Graphics, Sprite, Text } from 'pixi.js';
import type { WorldState } from '../sim/types';
import type { SimEvent } from '../sim/events';
import { playerHurtbox } from '../sim/collision';
import type { SpriteName, SpriteSet } from './assets';

interface Particle { g: Graphics; vx: number; vy: number; life: number; maxLife: number }
interface Ghost { sprite: Sprite; life: number }
interface Muzzle { playerId: number; ticks: number }

const ENEMY_POOL = 40;
const GHOSTS_PER_PLAYER = 5;
// 1-4P identity colors: P1 cyan, P2 amber, P3 emerald, P4 magenta.
// P3/P4 reuse the p1/p2 sprite art with a tint (PLAYER_TINTS) — no new art.
const PLAYER_COLORS = [0x22d3ee, 0xff8a3c, 0x34d399, 0xf472b6];
const PLAYER_TINTS = [0xffffff, 0xffffff, 0x34d399, 0xf472b6];

// Shared filter that whitens a sprite (RGB -> 1, alpha preserved) for the
// 2-frame hit flash. Tint alone can't do this (tint multiplies).
const WHITE_FLASH = new ColorMatrixFilter();
WHITE_FLASH.matrix = [
  0, 0, 0, 0, 1,
  0, 0, 0, 0, 1,
  0, 0, 0, 0, 1,
  0, 0, 0, 1, 0,
];

export class Renderer {
  readonly app = new Application();
  private world = new Container();
  private bgG = new Graphics();
  private platG = new Graphics();
  private entG = new Graphics();
  private ghostLayer = new Container();
  private spriteLayer = new Container();
  private projG = new Graphics();
  private fxG = new Graphics();
  private hudG = new Graphics(); // screen-space: child of stage, never camera-offset
  private particles: Particle[] = [];
  private bossLabel = new Text({ text: '', style: { fontFamily: 'monospace', fontSize: 13, fill: 0xff8a75 } });
  private ready = false;

  private sprites: SpriteSet | null = null;
  private playerSprites = new Map<number, Sprite>();
  private enemyPool: Sprite[] = [];
  private ghostPools = new Map<number, Ghost[]>();
  private ghostTimer = new Map<number, number>();
  private flashes = new Map<number, number>(); // enemyId -> frames left
  private muzzles: Muzzle[] = [];

  async init(el: HTMLElement): Promise<void> {
    await this.app.init({ width: 960, height: 540, background: 0x0e1013, antialias: false, resolution: 1 });
    el.appendChild(this.app.canvas);
    this.world.addChild(this.bgG, this.platG, this.entG, this.ghostLayer, this.spriteLayer, this.projG, this.fxG);
    this.app.stage.addChild(this.world);
    this.app.stage.addChild(this.hudG);
    this.bossLabel.position.set(480, 10);
    this.bossLabel.anchor.set(0.5, 0);
    this.app.stage.addChild(this.bossLabel);
    // Pre-allocate the particle pool (rule 4, render side).
    for (let i = 0; i < 128; i++) {
      const g = new Graphics();
      g.visible = false;
      this.fxG.addChild(g);
      this.particles.push({ g, vx: 0, vy: 0, life: 0, maxLife: 1 });
    }
    this.ready = true;
  }

  /** Attach loaded sprite textures (null entries keep greybox fallback). */
  attachSprites(set: SpriteSet): void {
    this.sprites = set;
    // Build the enemy sprite pool now that textures are known.
    for (let i = 0; i < ENEMY_POOL; i++) {
      const s = new Sprite();
      s.anchor.set(0.5, 1);
      s.visible = false;
      this.spriteLayer.addChild(s);
      this.enemyPool.push(s);
    }
  }

  private tex(name: SpriteName) {
    return this.sprites ? this.sprites[name] : null;
  }

  private playerSprite(id: number): Sprite | null {
    const t = this.tex(id % 2 === 0 ? 'p1' : 'p2'); // P3 reuses p1 art, P4 reuses p2 art
    if (!t) return null;
    let s = this.playerSprites.get(id);
    if (!s) {
      s = new Sprite(t);
      s.anchor.set(0.5, 1);
      this.spriteLayer.addChild(s);
      this.playerSprites.set(id, s);
      const ghosts: Ghost[] = [];
      for (let i = 0; i < GHOSTS_PER_PLAYER; i++) {
        const g = new Sprite(t);
        g.anchor.set(0.5, 1);
        g.visible = false;
        g.tint = PLAYER_COLORS[id] ?? 0xffffff;
        this.ghostLayer.addChild(g);
        ghosts.push({ sprite: g, life: 0 });
      }
      this.ghostPools.set(id, ghosts);
    }
    return s;
  }

  /** Consume one tick of sim events for visual effects (hit flashes, muzzles). */
  handleEvents(events: SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'HIT_CONFIRMED') {
        this.flashes.set(ev.enemyId, 2);
      } else if (ev.type === 'WEAPON_FIRE') {
        if (ev.weapon !== 'enemy') this.muzzles.push({ playerId: ev.playerId, ticks: 3 });
      }
    }
  }

  /** Per-tick (60 Hz) VFX updates: hit-flash and muzzle timers, dash
   * ghost spawning/fading, particle physics. Called once per sim tick
   * from main.ts so effect timing is identical on 60/120/144 Hz
   * monitors; draw() only renders current state. */
  stepFx(state: WorldState): void {
    for (const [id, frames] of this.flashes) {
      if (frames <= 1) this.flashes.delete(id); else this.flashes.set(id, frames - 1);
    }
    this.muzzles = this.muzzles.filter((m) => --m.ticks > 0);
    // Dash afterimages: snapshot a ghost every 2 ticks while dashing.
    for (const p of state.players) {
      if (p.locomotion.kind !== 'dash' || !p.alive) continue;
      const timer = (this.ghostTimer.get(p.id) ?? 0) + 1;
      this.ghostTimer.set(p.id, timer);
      if (timer % 2 === 0) {
        this.playerSprite(p.id); // ensure the ghost pool exists
        const g = (this.ghostPools.get(p.id) ?? []).find((gh) => gh.life <= 0);
        if (g) {
          g.life = 12;
          g.sprite.position.set(Math.round(p.pos.x + 16), Math.round(p.pos.y + 48));
          g.sprite.scale.set(p.facing, 1);
          g.sprite.rotation = 0;
          g.sprite.visible = true;
        }
      }
    }
    for (const ghosts of this.ghostPools.values()) {
      for (const g of ghosts) {
        if (g.life <= 0) continue;
        g.life--;
        g.sprite.alpha = (g.life / 12) * 0.35;
        if (g.life <= 0) g.sprite.visible = false;
      }
    }
    for (const pt of this.particles) {
      if (pt.life <= 0) continue;
      pt.life--;
      pt.g.position.x += pt.vx;
      pt.g.position.y += pt.vy;
      pt.vy += 0.18;
      pt.g.alpha = Math.max(0, pt.life / pt.maxLife);
      if (pt.life <= 0) pt.g.visible = false;
    }
  }

  burst(x: number, y: number, color: number, n = 6): void {
    let spawned = 0;
    for (const pt of this.particles) {
      if (pt.life > 0) continue;
      pt.life = pt.maxLife = 14 + Math.floor(Math.random() * 10);
      pt.vx = (Math.random() - 0.5) * 4.4;
      pt.vy = (Math.random() - 0.7) * 4.4;
      pt.g.position.set(x, y);
      pt.g.clear().circle(0, 0, 2.5).fill(color);
      pt.g.visible = true;
      if (++spawned >= n) break;
    }
  }

  draw(state: WorldState, alpha: number): void {
    if (!this.ready) return;
    const camX = state.camera.x;
    this.hudG.clear();
    this.bossLabel.visible = false; // re-enabled below only while a boss is on camera
    const shake = state.shakeTicks > 0 ? (Math.random() - 0.5) * 5 : 0;
    const shakeY = state.shakeTicks > 0 ? (Math.random() - 0.5) * 4 : 0;
    this.world.position.set(-camX + shake, shakeY);

    // T1 — parallax background: two cool layers drifting at 0.3x / 0.6x,
    // with crane + girder silhouettes for the dockyard read.
    this.bgG.clear();
    this.bgG.rect(camX - 20, -20, 1000, 580).fill(0x141a24);
    for (let layer = 0; layer < 2; layer++) {
      const par = layer === 0 ? 0.3 : 0.6;
      const col = layer === 0 ? 0x1b2434 : 0x232f42;
      const off = (camX * par) % 220;
      for (let x = -1; x < 6; x++) {
        const bx = camX + x * 220 - off + layer * 60;
        const h = 150 + layer * 60 + ((x * 37 + layer * 91) % 70);
        this.bgG.rect(bx, 480 - h, 150, h).fill(col);
        if (layer === 1 && x % 2 === 0) {
          // Crane: mast, jib, counter-jib, hook line.
          const top = 480 - h - 64;
          this.bgG.rect(bx + 66, top, 7, 480 - h - top).fill(col);
          this.bgG.rect(bx - 8, top, 210, 6).fill(col);
          this.bgG.rect(bx + 150, top + 6, 2, 44).fill(col);
          this.bgG.rect(bx + 144, top + 50, 14, 10).fill(col);
        }
      }
    }
    // Overhead girder with diagonal braces (far layer).
    const girderOff = (camX * 0.3) % 120;
    for (let x = -1; x < 10; x++) {
      const gx = camX + x * 120 - girderOff;
      this.bgG.rect(gx, 64, 120, 5).fill(0x1b2434);
      this.bgG.moveTo(gx, 69).lineTo(gx + 40, 92).stroke({ color: 0x1b2434, width: 4 });
      this.bgG.moveTo(gx + 40, 92).lineTo(gx + 80, 69).stroke({ color: 0x1b2434, width: 4 });
    }
    // (The Gate 1 crimson accent stripe at y=452 was removed for Gate 2:
    // with real sprites it read as a red line cutting through characters
    // at waist height — the live playtest flagged it.)

    // T2 — platforms: metallic body, bright cyan-lit top edge (solid uses
    // the pale cyan, one-way catwalks the saturated cyan from the target).
    this.platG.clear();
    for (const pl of state.platforms) {
      const r = pl.rect;
      this.platG.rect(r.x, r.y, r.w, r.h).fill(pl.oneWay ? 0x3d4a5c : 0x39434f);
      this.platG.rect(r.x, r.y, r.w, 3).fill(pl.oneWay ? 0x22d3ee : 0x9fd8e8);
      this.platG.rect(r.x, r.y + 3, r.w, 1).fill(0x10151d);
    }

    // Pickups, telegraphs, revive rings (vector layer under the sprites).
    this.entG.clear();
    for (const pk of state.pickups) {
      if (!pk.active) continue;
      const pulse = 3 + Math.sin(state.tick / 9 + pk.id) * 1.5;
      this.entG.circle(pk.pos.x + 12, pk.pos.y + 12, 11 + pulse).stroke({ color: 0xffe066, width: 2 });
      this.entG.rect(pk.pos.x + 4, pk.pos.y + 7, 16, 10).fill(0xffe066);
    }
    for (const e of state.enemies) {
      if (e.kind === 'sniper' && e.telegraphTicks > 2 && e.alive) {
        const target = state.players.find((p) => p.alive && p.locomotion.kind !== 'downed');
        if (target) {
          this.entG.moveTo(e.pos.x + e.w / 2, e.pos.y + 16).lineTo(target.pos.x + 16, target.pos.y + 24)
            .stroke({ color: 0xff2222, width: 1, alpha: 0.65 });
        }
      }
    }

    // T3 — enemy sprites from the pool (greybox rect when a texture is null).
    let poolIdx = 0;
    for (const e of state.enemies) {
      const x = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
      const y = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
      const t = this.tex(e.kind);
      if (t && e.alive && poolIdx < this.enemyPool.length) {
        const s = this.enemyPool[poolIdx++]!;
        s.texture = t;
        s.visible = true;
        s.position.set(Math.round(x + e.w / 2), Math.round(y + e.h));
        s.scale.set(e.facing, 1);
        const flash = (this.flashes.get(e.id) ?? 0) > 0;
        s.filters = flash ? [WHITE_FLASH] : null;
        s.alpha = 1;
      } else if (!t) {
        const col = e.kind === 'boss' ? 0xff4d2e : e.kind === 'miniboss' ? 0xd94f30
          : e.kind === 'sniper' ? 0xc084fc : e.kind === 'turret' ? 0x94a3b8
          : e.kind === 'runner' ? 0xf87171 : 0xe2e8f0;
        this.entG.rect(x, y, e.w, e.h).fill(col);
        this.entG.rect(x, y, e.w, 4).fill(0x0e1013);
        if (e.armored) this.entG.rect(x - 2, y + 8, 4, e.h - 14).fill(0xfacc15);
      }
      if ((e.kind === 'boss' || e.kind === 'miniboss') && e.alive) {
        // Segmented screen-space boss bar (hudG on the stage, matching
        // bossLabel), visible ONLY while the boss is inside the camera.
        const onCamera = x + e.w > camX && x < camX + state.camera.w;
        if (onCamera) {
          // Only ever turn the label ON here: an off-camera boss later in
          // the array must not hide an on-camera miniboss's label.
          this.bossLabel.visible = true;
          const w = 320;
          const frac = Math.max(0, e.hp / e.maxHp);
          this.hudG.rect(318, 24, w + 4, 13).fill(0x0e1013);
          this.hudG.rect(320, 26, w, 9).fill(0x1f2937);
          this.hudG.rect(320, 26, w * frac, 9).fill(0xff4d2e);
          for (let i = 1; i < 20; i++) {
            this.hudG.rect(320 + (w / 20) * i, 26, 1, 9).fill(0x1f2937);
          }
          // Phase pips to the right of the bar.
          for (let i = 0; i < 3; i++) {
            this.hudG.rect(652 + i * 11, 26, 7, 9).fill(i < e.phase ? 0xff4d2e : 0x1f2937);
          }
          this.bossLabel.text = `${e.kind === 'boss' ? 'DOCKYARD LEVIATHAN' : 'HARBOUR GUARDIAN'} — PHASE ${e.phase}`;
        }
      }
    }
    for (let i = poolIdx; i < this.enemyPool.length; i++) this.enemyPool[i]!.visible = false;

    // T3 — player sprites with procedural juice.
    for (const p of state.players) {
      const s = this.playerSprite(p.id);
      const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
      const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
      const downed = p.locomotion.kind === 'downed';
      const blink = p.invulnTicks > 0 && Math.floor(state.tick / 3) % 2 === 0;
      if (!p.alive && !downed) { if (s) s.visible = false; continue; }
      if (s) {
        s.visible = true;
        const feetX = Math.round(x + 16);
        let feetY = Math.round(y + 48);
        let scaleY = 1;
        let rotation = 0;
        if (p.locomotion.kind === 'run') {
          feetY -= Math.round(Math.abs(Math.sin(state.tick / 3 + p.id * 2)) * 2);
          rotation = 0.06 * p.facing;
        } else if (p.locomotion.kind === 'crouch') {
          scaleY = 0.72;
        } else if (p.locomotion.kind === 'jump') {
          rotation = (p.locomotion.rising ? -0.07 : 0.07) * p.facing;
        } else if (downed) {
          rotation = 0.45 * p.facing;
          scaleY = 0.85;
        }
        s.position.set(feetX, feetY);
        s.scale.set(p.facing, scaleY);
        s.rotation = rotation;
        s.tint = downed ? 0x8a94a3 : (PLAYER_TINTS[p.id] ?? 0xffffff);
        s.alpha = blink ? 0.35 : 1;
        s.filters = null;
      } else {
        // Greybox fallback body.
        const col = downed ? 0x6b7280 : p.id === 0 ? 0x22d3ee : 0xff8a3c;
        if (!blink) {
          this.entG.rect(x + 4, y + (downed ? 30 : 6), 24, downed ? 12 : 36).fill(col);
          this.entG.rect(x + 8, y + (downed ? 26 : 0), 16, 12).fill(downed ? 0x4b5563 : 0xf5f7fa);
          this.entG.rect(x + 16 + p.aim.x * 14 - 2, y + 22 + p.aim.y * 14 - 2, 5, 5).fill(0xffe066);
        }
      }
      // 3-4P readability: colored overhead pip so nobody loses their soldier.
      if (state.playerCount >= 3 && p.alive) {
        this.entG.rect(x + 8, y - 9, 16, 5).fill(0x0e1013);
        this.entG.rect(x + 9, y - 8, 14, 3).fill(PLAYER_COLORS[p.id] ?? 0xffffff);
      }
      if (downed) {
        const frac = p.locomotion.kind === 'downed' ? p.locomotion.ticksLeft / 600 : 0;
        this.entG.circle(x + 16, y + 18, 20).stroke({ color: frac > 0.35 ? 0xffffff : 0xff2222, width: 2 });
        if (p.reviveProgressTicks > 0) {
          // Animated revive ring: radius pulses while the channel runs.
          const rr = 24 + Math.sin(state.tick / 2) * 2.5;
          this.entG.circle(x + 16, y + 18, rr).stroke({ color: 0x22d3ee, width: 3 });
        }
      }
      void playerHurtbox;
    }
    // T4 — projectiles: high luminance + dark outline.
    this.projG.clear();
    for (const pr of state.projectiles) {
      if (!pr.active) continue;
      const x = pr.prevPos.x + (pr.pos.x - pr.prevPos.x) * alpha;
      const y = pr.prevPos.y + (pr.pos.y - pr.prevPos.y) * alpha;
      const col = !pr.fromPlayer ? 0xff3355 : pr.deflected ? 0x67e8f9
        : pr.weapon === 'laser' ? 0x67e8f9 : pr.weapon === 'arc' ? 0xb6ff6e
        : pr.weapon === 'spread' ? 0xff8a5c : 0xffe066;
      const r = pr.weapon === 'arc' ? 6 : 3.5;
      this.projG.circle(x, y, r + 1.2).fill(0x0a0a0a);
      this.projG.circle(x, y, r).fill(col);
    }

    // FX — muzzle flashes + diagonal rain over the viewport.
    this.fxG.clear();
    for (const mz of this.muzzles) {
      const p = state.players[mz.playerId];
      if (!p || !p.alive) continue;
      const gx = p.pos.x + 16 + p.aim.x * 24;
      const gy = p.pos.y + 22 + p.aim.y * 24;
      this.fxG.circle(gx, gy, 5).fill({ color: 0xfff3a6, alpha: 0.9 });
      this.fxG.circle(gx, gy, 2.4).fill(0xffffff);
    }
    for (let i = 0; i < 44; i++) {
      const rx = camX + ((i * 173 + state.tick * 7) % 1000);
      const ry = ((i * 89 + state.tick * 17) % 580) - 20;
      this.fxG.moveTo(rx, ry).lineTo(rx - 3, ry + 11).stroke({ color: 0x9fd8e8, width: 1, alpha: 0.26 });
    }
  }
}
