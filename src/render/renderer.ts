// PixiJS v8 renderer — reads sim state only, never mutates it.
// Supports 6 custom pixel-art biome parallax + tileset themes, moving/crumbling
// platforms, laser grid hazards, multi-frame enemy & boss action/death strips,
// bespoke boss attack telegraphs, multi-stage explosions, and 1-4P animated sprites.
import { Application, ColorMatrixFilter, Container, Graphics, Sprite, Text, Texture, TilingSprite } from 'pixi.js';
import { getStage } from '../data/stages';
import type { EnemyState, WorldState } from '../sim/types';
import type { SimEvent } from '../sim/events';
import { playerHurtbox } from '../sim/collision';
import { diveTargetFor, laserBeamBand } from '../sim/boss';
import type { EnemySpriteKey, SpriteName, SpriteSet, StripName } from './assets';

interface Particle { g: Graphics; vx: number; vy: number; life: number; maxLife: number }
interface Ghost { sprite: Sprite; life: number }
interface Muzzle { playerId: number; ticks: number }
interface ExplosionRing { x: number; y: number; r: number; maxR: number; color: number; ticks: number; maxTicks: number }
import { stepPlayerTurnFx, turnSquash, type DustPuff, type PlayerRenderFx } from './turnFx';
interface DeathAnim {
  sprite: Sprite;
  frames: Texture[];
  ticks: number;
  ticksPerFrame: number;
  active: boolean;
}

const ENEMY_POOL = 48;
const PICKUP_POOL = 16;
const VENT_POOL = 6;
const JET_POOL = 18;
const BEACON_POOL = 4;
const POD_POOL = 4;
const PROJFX_POOL = 56;
const DEATH_POOL = 24;
const PLAT_TILE_POOL = 48;
const GHOSTS_PER_PLAYER = 5;

const PLAYER_COLORS = [0x22d3ee, 0xff8a3c, 0x34d399, 0xf472b6] as const;
const PLAYER_TINTS = [0xffffff, 0xffffff, 0x7ef7c4, 0xf9a8d4] as const;

const WHITE_FLASH = new ColorMatrixFilter();
WHITE_FLASH.matrix = [
  0, 0, 0, 0, 1,
  0, 0, 0, 0, 1,
  0, 0, 0, 0, 1,
  0, 0, 0, 1, 0,
];

function resolveEnemyKey(kind: EnemyState['kind'], stageId: number): EnemySpriteKey {
  if (kind === 'boss' && stageId >= 2 && stageId <= 6) {
    return `boss_${stageId}` as EnemySpriteKey;
  }
  return kind;
}

export class Renderer {
  readonly app = new Application();
  private bgLayer = new Container();
  private bgFarTile: TilingSprite | null = null;
  private bgMidTile: TilingSprite | null = null;
  private world = new Container();
  private bgG = new Graphics();
  private platTileLayer = new Container();
  private platTilePool: TilingSprite[] = [];
  private platG = new Graphics();
  private entG = new Graphics();
  private ghostLayer = new Container();
  private spriteLayer = new Container();
  private deathLayer = new Container();
  private projG = new Graphics();
  private fxG = new Graphics();
  private hudG = new Graphics();
  private particles: Particle[] = [];
  private rings: ExplosionRing[] = [];
  private dusts: DustPuff[] = [];
  private playerFx = new Map<number, PlayerRenderFx>();
  private bossLabel = new Text({ text: '', style: { fontFamily: 'monospace', fontSize: 13, fill: 0xff8a75 } });
  private ready = false;

  private sprites: SpriteSet | null = null;
  private playerSprites = new Map<number, Sprite>();
  private enemyPool: Sprite[] = [];
  private pickupPool: Sprite[] = [];
  private ventPool: Sprite[] = [];
  private jetPool: Sprite[] = [];
  private beaconPool: Sprite[] = [];
  private podPool: Sprite[] = [];
  private projFxPool: Sprite[] = [];
  private coreLabel = new Text({ text: 'CORE EXPOSED!', style: { fontFamily: 'monospace', fontSize: 13, fill: 0xffc94d, fontWeight: 'bold' } });
  private pods: { x: number; y: number; ticks: number; maxTicks: number; active: boolean }[] = [];
  private deathPool: DeathAnim[] = [];
  private ghostPools = new Map<number, Ghost[]>();
  private ghostTimer = new Map<number, number>();
  private flashes = new Map<number, number>();
  private enemyAttackFlash = new Map<number, number>();
  private prevEnemyFireCd = new Map<number, number>();
  private muzzles: Muzzle[] = [];

  async init(el: HTMLElement): Promise<void> {
    await this.app.init({ width: 960, height: 540, background: 0x0e1013, antialias: false, resolution: 1 });
    el.appendChild(this.app.canvas);
    this.app.stage.addChild(this.bgLayer);
    this.world.addChild(
      this.bgG,
      this.platTileLayer,
      this.platG,
      this.entG,
      this.ghostLayer,
      this.spriteLayer,
      this.deathLayer,
      this.projG,
      this.fxG,
    );
    this.app.stage.addChild(this.world);
    this.app.stage.addChild(this.hudG);
    this.bossLabel.position.set(480, 44);
    this.bossLabel.anchor.set(0.5, 0);
    this.app.stage.addChild(this.bossLabel);
    for (let i = 0; i < 128; i++) {
      const g = new Graphics();
      g.visible = false;
      this.fxG.addChild(g);
      this.particles.push({ g, vx: 0, vy: 0, life: 0, maxLife: 1 });
    }
    this.ready = true;
  }

  attachSprites(set: SpriteSet): void {
    this.sprites = set;
    // Pooled enemy sprites
    for (let i = 0; i < ENEMY_POOL; i++) {
      const s = new Sprite();
      s.anchor.set(0.5, 1);
      s.visible = false;
      this.spriteLayer.addChild(s);
      this.enemyPool.push(s);
    }
    // Pooled pixel-art weapon pickup capsules
    for (let i = 0; i < PICKUP_POOL; i++) {
      const s = new Sprite();
      s.anchor.set(0.5, 0.5);
      s.visible = false;
      this.spriteLayer.addChild(s);
      this.pickupPool.push(s);
    }
    // Pooled WP1.2 FX sprites: flame vents + jets, revive beacons, drop pods
    for (let i = 0; i < VENT_POOL; i++) {
      const s = new Sprite(); s.anchor.set(0.5, 1); s.visible = false;
      this.spriteLayer.addChild(s); this.ventPool.push(s);
    }
    for (let i = 0; i < JET_POOL; i++) {
      const s = new Sprite(); s.anchor.set(0, 1); s.visible = false;
      this.spriteLayer.addChild(s); this.jetPool.push(s);
    }
    for (let i = 0; i < BEACON_POOL; i++) {
      const s = new Sprite(); s.anchor.set(0.5, 0.5); s.visible = false;
      this.spriteLayer.addChild(s); this.beaconPool.push(s);
    }
    for (let i = 0; i < POD_POOL; i++) {
      const s = new Sprite(); s.anchor.set(0.5, 1); s.visible = false;
      this.spriteLayer.addChild(s); this.podPool.push(s);
      this.pods.push({ x: 0, y: 0, ticks: 0, maxTicks: 34, active: false });
    }
    // Pooled boss-overhaul projectile FX sprites (keyed on pr.visual)
    for (let i = 0; i < PROJFX_POOL; i++) {
      const s = new Sprite(); s.anchor.set(0.5, 0.5); s.visible = false;
      this.spriteLayer.addChild(s); this.projFxPool.push(s);
    }
    this.coreLabel.anchor.set(0.5, 1);
    this.coreLabel.visible = false;
    this.spriteLayer.addChild(this.coreLabel);
    // Pooled multi-frame enemy/boss death explosion sprites
    for (let i = 0; i < DEATH_POOL; i++) {
      const s = new Sprite();
      s.anchor.set(0.5, 0.5);
      s.visible = false;
      this.deathLayer.addChild(s);
      this.deathPool.push({ sprite: s, frames: [], ticks: 0, ticksPerFrame: 4, active: false });
    }
    // Screen-space 2x pixel-locked biome parallax layers
    this.bgFarTile = new TilingSprite({ texture: Texture.EMPTY, width: 960, height: 540 });
    this.bgFarTile.tileScale.set(2, 2);
    this.bgFarTile.visible = false;
    this.bgMidTile = new TilingSprite({ texture: Texture.EMPTY, width: 960, height: 540 });
    this.bgMidTile.tileScale.set(2, 2);
    this.bgMidTile.visible = false;
    this.bgLayer.addChild(this.bgFarTile, this.bgMidTile);

    // Pooled platform tile sprites
    for (let i = 0; i < PLAT_TILE_POOL; i++) {
      const ts = new TilingSprite({ texture: Texture.EMPTY, width: 32, height: 32 });
      ts.visible = false;
      this.platTileLayer.addChild(ts);
      this.platTilePool.push(ts);
    }
  }

  private tex(name: SpriteName) {
    return this.sprites ? this.sprites.base[name] : null;
  }

  private strip(name: StripName) {
    return this.sprites ? this.sprites.strips[name] : null;
  }

  private enemyAnimStrip(key: EnemySpriteKey): Texture[] | null {
    return this.sprites ? this.sprites.enemyAnim[key] : null;
  }

  private enemyDeathStrip(key: EnemySpriteKey): Texture[] | null {
    return this.sprites ? this.sprites.enemyDeath[key] : null;
  }

  private spawnDeathStrip(kind: string, x: number, y: number, stageId: number): void {
    const validKind = kind as EnemyState['kind'];
    const key = resolveEnemyKey(validKind, stageId);
    const frames = this.enemyDeathStrip(key) ?? this.enemyDeathStrip('runner');
    if (!frames || frames.length === 0) return;
    const slot = this.deathPool.find((d) => !d.active);
    if (!slot) return;
    const isBoss = kind === 'boss' || kind === 'miniboss';
    slot.active = true;
    slot.frames = frames;
    slot.ticks = 0;
    slot.ticksPerFrame = isBoss ? 10 : 6;
    slot.sprite.texture = frames[0]!;
    slot.sprite.position.set(Math.round(x), Math.round(y));
    slot.sprite.alpha = 1;
    slot.sprite.visible = true;
    if (isBoss) {
      this.rings.push({ x, y, r: 8, maxR: 82, color: 0xffd166, ticks: 26, maxTicks: 26 });
    }
  }

  private playerSprite(id: number): Sprite | null {
    const baseName: SpriteName = id === 1 ? 'p2' : 'p1';
    const t = this.tex(baseName);
    if (!t) return null;
    let s = this.playerSprites.get(id);
    if (!s) {
      s = new Sprite(t);
      s.anchor.set(0.5, 1);
      this.spriteLayer.addChild(s);
      this.playerSprites.set(id, s);
      const ghosts: Ghost[] = [];
      const ghostColor = PLAYER_COLORS[id % PLAYER_COLORS.length]!;
      for (let i = 0; i < GHOSTS_PER_PLAYER; i++) {
        const g = new Sprite(t);
        g.anchor.set(0.5, 1);
        g.visible = false;
        g.tint = ghostColor;
        this.ghostLayer.addChild(g);
        ghosts.push({ sprite: g, life: 0 });
      }
      this.ghostPools.set(id, ghosts);
    }
    return s;
  }

  isBossOnCamera(state: WorldState): boolean {
    const camX = state.camera.x;
    for (const e of state.enemies) {
      if ((e.kind === 'boss' || e.kind === 'miniboss') && e.alive) {
        if (e.pos.x + e.w > camX && e.pos.x < camX + state.camera.w) return true;
      }
    }
    return false;
  }

  handleEvents(events: SimEvent[], stageId = 1): void {
    for (const ev of events) {
      if (ev.type === 'HIT_CONFIRMED') {
        this.flashes.set(ev.enemyId, 2);
        if (ev.killed) {
          this.rings.push({ x: ev.x, y: ev.y, r: 4, maxR: 34, color: 0xff8a3c, ticks: 14, maxTicks: 14 });
        }
      } else if (ev.type === 'ENEMY_DOWN') {
        this.spawnDeathStrip(ev.kind, ev.x, ev.y, stageId);
      } else if (ev.type === 'WEAPON_FIRE') {
        if (ev.weapon !== 'enemy') this.muzzles.push({ playerId: ev.playerId, ticks: 3 });
      } else if (ev.type === 'DROP_POD') {
        const pod = this.pods.find((pd) => !pd.active) ?? this.pods[0]!;
        pod.x = ev.x + 16; pod.y = ev.y + 48; pod.ticks = 34; pod.maxTicks = 34; pod.active = true;
      } else if (ev.type === 'PARRY_DEFLECT') {
        this.rings.push({ x: ev.x, y: ev.y, r: 4, maxR: 26, color: 0x67e8f9, ticks: 10, maxTicks: 10 });
      }
    }
  }

  stepFx(state: WorldState): void {
    for (const [id, ticks] of this.flashes) {
      if (ticks <= 1) this.flashes.delete(id); else this.flashes.set(id, ticks - 1);
    }
    for (const [id, ticks] of this.enemyAttackFlash) {
      if (ticks <= 1) this.enemyAttackFlash.delete(id); else this.enemyAttackFlash.set(id, ticks - 1);
    }
    // Detect enemy fire cooldown resets to trigger recoil/attack frames without mutating sim.
    for (const e of state.enemies) {
      if (!e.alive) {
        this.prevEnemyFireCd.delete(e.id);
        continue;
      }
      const prev = this.prevEnemyFireCd.get(e.id) ?? 0;
      if (e.fireCooldownTicks > prev + 4) {
        this.enemyAttackFlash.set(e.id, 9);
      }
      this.prevEnemyFireCd.set(e.id, e.fireCooldownTicks);
    }
    // Advance pooled death animation strips.
    for (const d of this.deathPool) {
      if (!d.active) continue;
      const frameIdx = Math.floor(d.ticks / d.ticksPerFrame);
      if (frameIdx >= d.frames.length) {
        d.active = false;
        d.sprite.visible = false;
        continue;
      }
      d.sprite.texture = d.frames[frameIdx]!;
      d.ticks++;
    }
    this.muzzles = this.muzzles.filter((m) => --m.ticks > 0);
    // Overheat steam rising off a boss in its punish window.
    if (state.tick % 5 === 0) {
      const bv = state.enemies.find((e) => e.alive && e.kind === 'boss' && e.vulnerableTicks > 0);
      if (bv) {
        this.dusts.push({ x: bv.pos.x + bv.w * (0.3 + 0.4 * Math.abs(Math.sin(state.tick))), y: bv.pos.y + 4, vx: 0, vy: -0.7, r: 3.5, ticks: 0, maxTicks: 22 });
        if (this.dusts.length > 40) this.dusts.shift();
      }
    }
    for (const pd of this.pods) {
      if (!pd.active) continue;
      pd.ticks--;
      if (pd.ticks <= 0) pd.active = false;
    }
    this.rings = this.rings.filter((rg) => {
      rg.ticks--;
      rg.r = rg.maxR * (1 - rg.ticks / rg.maxTicks);
      return rg.ticks > 0;
    });
    this.dusts = this.dusts.filter((d) => {
      d.ticks--;
      d.x += d.vx; d.y += d.vy;
      d.vx *= 0.92; d.vy = d.vy * 0.92 - 0.008;
      d.r += 0.14;
      return d.ticks > 0;
    });
    for (const p of state.players) {
      const downed = p.locomotion.kind === 'downed';
      if (p.alive || downed) {
        let fx = this.playerFx.get(p.id);
        if (!fx) {
          fx = { prevFacing: p.facing, flipStartTick: -99, dist: 0, lastX: p.pos.x, lean: 0 };
          this.playerFx.set(p.id, fx);
        }
        const puffs = stepPlayerTurnFx(
          fx, state.tick, p.pos.x, p.facing, p.vel.x, p.locomotion.kind, downed,
          Math.round(p.pos.x + 16), Math.round(p.pos.y + 48),
        );
        if (puffs.length > 0) this.dusts.push(...puffs);
      }
      if (!p.alive || p.locomotion.kind !== 'dash') continue;
      const s = this.playerSprite(p.id);
      if (!s) continue;
      const timer = (this.ghostTimer.get(p.id) ?? 0) + 1;
      this.ghostTimer.set(p.id, timer);
      if (timer % 2 === 0) {
        const ghosts = this.ghostPools.get(p.id) ?? [];
        const g = ghosts.find((gh) => gh.life <= 0);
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

  private pickEnemyTexture(e: EnemyState, state: WorldState): Texture | null {
    const key = resolveEnemyKey(e.kind, state.stageId);
    const anim = this.enemyAnimStrip(key);
    if (!anim || anim.length < 4) {
      return this.tex(key) ?? this.tex(e.kind);
    }
    // Frame 0: base, Frame 1: move/ready, Frame 2: telegraph/charge, Frame 3: active attack/recoil
    if (e.telegraphTicks > 0) {
      const peak = e.telegraphTicks <= 6 && state.tick % 4 < 2;
      return anim[peak ? 3 : 2]!;
    }
    const firing = (this.enemyAttackFlash.get(e.id) ?? 0) > 0;
    const bossAttacking = (e.kind === 'boss' || e.kind === 'miniboss') && e.attackKind !== 'idle';
    if (firing || bossAttacking) {
      return anim[bossAttacking && state.tick % 8 >= 4 ? 2 : 3]!;
    }
    const moving = Math.abs(e.vel.x) > 0.15 || Math.abs(e.vel.y) > 0.15 || e.kind === 'jetpack_drone';
    const cadence = moving ? 8 : 22;
    return anim[Math.floor((state.tick + e.id * 5) / cadence) % 2]!;
  }

  draw(state: WorldState, alpha: number): void {
    if (!this.ready) return;
    const stage = getStage(state.stageId);
    const th = stage.theme;
    const camX = state.camera.x;
    this.hudG.clear();
    this.bossLabel.visible = false;
    const shake = state.shakeTicks > 0 ? (Math.random() - 0.5) * 5 : 0;
    const shakeY = state.shakeTicks > 0 ? (Math.random() - 0.5) * 4 : 0;
    this.world.position.set(-camX + shake, shakeY);

    const biome = this.sprites?.biomes[state.stageId];

    // T1 — custom pixel-art biome parallax layers (procedural fallback if missing).
    this.bgG.clear();
    if (biome?.bgFar && this.bgFarTile && this.bgMidTile) {
      this.bgFarTile.texture = biome.bgFar;
      this.bgFarTile.tilePosition.set(-Math.round(camX * 0.2), 0);
      this.bgFarTile.position.set(shake * 0.3, shakeY * 0.3);
      this.bgFarTile.visible = true;

      if (biome.bgMid) {
        this.bgMidTile.texture = biome.bgMid;
        this.bgMidTile.tilePosition.set(-Math.round(camX * 0.5), 0);
        this.bgMidTile.position.set(shake * 0.6, shakeY * 0.6);
        this.bgMidTile.visible = true;
      } else {
        this.bgMidTile.visible = false;
      }
    } else {
      if (this.bgFarTile) this.bgFarTile.visible = false;
      if (this.bgMidTile) this.bgMidTile.visible = false;
      this.bgG.rect(camX - 20, -20, 1000, 580).fill(th.sky);
      for (let layer = 0; layer < 2; layer++) {
        const par = layer === 0 ? 0.3 : 0.6;
        const col = layer === 0 ? th.bgFar : th.bgMid;
        const off = (camX * par) % 220;
        for (let x = -1; x < 6; x++) {
          const bx = camX + x * 220 - off + layer * 60;
          const h = 150 + layer * 60 + ((x * 37 + layer * 91 + state.stageId * 19) % 70);
          this.bgG.rect(bx, 480 - h, 150, h).fill(col);
        }
      }
    }

    // T2 — custom biome tileset platforms (with procedural fallback).
    this.platG.clear();
    let tileIdx = 0;
    const biomeTiles = biome?.tiles ?? null;
    for (const pl of state.platforms) {
      if (pl.crumble?.state === 'gone') continue;
      const r = pl.rect;
      if (r.x + r.w < camX - 64 || r.x > camX + state.camera.w + 64) continue;
      const jx = pl.crumble?.state === 'shaking' ? (state.tick % 2 === 0 ? -2 : 2) : 0;
      const rx = r.x + jx;

      if (biomeTiles && tileIdx < this.platTilePool.length - 1) {
        if (pl.oneWay) {
          const ts = this.platTilePool[tileIdx++]!;
          ts.texture = pl.crumble?.state === 'shaking'
            ? biomeTiles.crumble
            : pl.motion
              ? biomeTiles.moving
              : biomeTiles.oneWay;
          ts.position.set(Math.round(rx), Math.round(r.y));
          ts.width = r.w;
          ts.height = Math.min(r.h, 14);
          ts.tilePosition.set(0, 0);
          ts.visible = true;
        } else if (r.w <= 64 && r.h <= 64) {
          // Solid biome crate / cover block
          const ts = this.platTilePool[tileIdx++]!;
          ts.texture = biomeTiles.crate;
          ts.position.set(Math.round(rx), Math.round(r.y));
          ts.width = r.w;
          ts.height = r.h;
          ts.tilePosition.set(0, 0);
          ts.visible = true;
        } else {
          // Wide solid ground: clamp to camera viewport for fast crisp tiling
          const visStart = Math.max(rx, Math.floor((camX - 32) / 32) * 32);
          const visEnd = Math.min(rx + r.w, camX + state.camera.w + 64);
          const visW = Math.max(0, visEnd - visStart);
          if (visW > 0) {
            const topH = Math.min(32, r.h);
            const tsTop = this.platTilePool[tileIdx++]!;
            tsTop.texture = biomeTiles.groundTop;
            tsTop.position.set(Math.round(visStart), Math.round(r.y));
            tsTop.width = visW;
            tsTop.height = topH;
            tsTop.tilePosition.set(-((visStart % 32) + 32) % 32, 0);
            tsTop.visible = true;

            if (r.h > 32 && tileIdx < this.platTilePool.length) {
              const tsFill = this.platTilePool[tileIdx++]!;
              tsFill.texture = biomeTiles.groundFill;
              tsFill.position.set(Math.round(visStart), Math.round(r.y + 32));
              tsFill.width = visW;
              tsFill.height = r.h - 32;
              tsFill.tilePosition.set(-((visStart % 32) + 32) % 32, 0);
              tsFill.visible = true;
            }
          }
        }
      } else {
        this.platG.rect(rx, r.y, r.w, r.h).fill(pl.oneWay ? th.platOneWay : th.platSolid);
        const topCol = pl.crumble?.state === 'shaking' ? 0xfbbf24 : pl.motion ? 0xf59e0b : pl.oneWay ? th.edgeOneWay : th.edgeSolid;
        this.platG.rect(rx, r.y, r.w, 3).fill(topCol);
        this.platG.rect(rx, r.y + 3, r.w, 1).fill(0x10151d);
      }
    }
    for (let i = tileIdx; i < this.platTilePool.length; i++) {
      this.platTilePool[i]!.visible = false;
    }

    // Hazards (timed laser grids) + pickups + telegraphs.
    this.entG.clear();
    let ventIdx = 0;
    let jetIdx = 0;
    for (const hz of state.hazards) {
      const r = hz.rect;
      if (hz.kind === 'flame_vent') {
        // Floor grate + timed flame column (Contra Energy Zone pattern).
        // WP1.2: pixel-art grate + tiled 2-frame jet sprites when loaded,
        // with the original procedural drawing as the fallback.
        const ventTex = this.tex('flame_vent');
        const jetFrames = this.strip('flame_jet');
        if (ventTex && ventIdx < this.ventPool.length) {
          const vs = this.ventPool[ventIdx++]!;
          vs.visible = true;
          vs.texture = ventTex;
          vs.position.set(Math.round(r.x + r.w / 2), Math.round(r.y + r.h));
          vs.width = r.w + 4;
          vs.height = 12;
        } else {
          this.entG.rect(r.x - 3, r.y + r.h - 7, r.w + 6, 7).fill(0x1c1917);
          this.entG.rect(r.x + 2, r.y + r.h - 5, r.w - 4, 3).fill(0xf97316);
        }
        if (hz.active) {
          if (jetFrames && jetFrames.length > 0) {
            const bottom = r.y + r.h - 10;
            let tile = 0;
            for (let by = bottom; by > r.y && jetIdx < this.jetPool.length; by -= 32, tile++) {
              const js = this.jetPool[jetIdx++]!;
              js.visible = true;
              js.texture = jetFrames[Math.abs(Math.floor(state.tick / 4) + tile) % jetFrames.length]!;
              js.position.set(Math.round(r.x), Math.round(by));
              js.width = r.w;
              js.height = Math.min(32, by - r.y);
            }
          } else {
            const fl = 3 + Math.sin(state.tick * 1.7 + hz.id) * 2;
            this.entG.rect(r.x - fl / 2, r.y, r.w + fl, r.h).fill({ color: 0xff6a00, alpha: 0.75 });
            this.entG.rect(r.x + 5, r.y + 14, Math.max(2, r.w - 10), r.h - 14).fill({ color: 0xffd23e, alpha: 0.9 });
          }
        } else if (hz.telegraphing) {
          this.entG.rect(r.x + 6, r.y + r.h - 16, Math.max(2, r.w - 12), 9).fill({ color: 0xff8c42, alpha: 0.65 });
        }
        continue;
      }
      const emitterCol = hz.active ? 0xff2244 : hz.telegraphing ? 0xfbbf24 : 0x475569;
      for (const ey of [r.y - 8, r.y + r.h]) {
        this.entG.rect(r.x - 6, ey, r.w + 12, 8).fill(0x0f172a);
        this.entG.rect(r.x - 5, ey + 1, r.w + 10, 6).fill(0x334155);
        this.entG.rect(r.x - 3, ey + 1, r.w + 6, 2).fill(0x64748b);
        this.entG.rect(r.x + 1, ey + 3, Math.max(4, r.w - 2), 3).fill(emitterCol);
      }
      if (hz.active) {
        const flicker = state.tick % 2 === 0 ? 0.92 : 0.76;
        this.entG.rect(r.x - 1, r.y, r.w + 2, r.h).fill({ color: 0xff2244, alpha: 0.35 });
        this.entG.rect(r.x + 1, r.y, Math.max(4, r.w - 2), r.h).fill({ color: 0xff2244, alpha: flicker });
        this.entG.rect(r.x + 4, r.y, Math.max(2, r.w - 8), r.h).fill(0xffffff);
      } else if (hz.telegraphing) {
        this.entG.moveTo(r.x + r.w / 2, r.y).lineTo(r.x + r.w / 2, r.y + r.h)
          .stroke({ color: 0xfbbf24, width: 1.5, alpha: 0.75 });
      }
    }
    for (; ventIdx < this.ventPool.length; ventIdx++) this.ventPool[ventIdx]!.visible = false;
    for (; jetIdx < this.jetPool.length; jetIdx++) this.jetPool[jetIdx]!.visible = false;
    let pkIdx = 0;
    for (const pk of state.pickups) {
      if (!pk.active) continue;
      const bob = Math.sin(state.tick / 10 + pk.id) * 2.5;
      const cx = Math.round(pk.pos.x + 12);
      const cy = Math.round(pk.pos.y + 12 + bob);
      const auraCol = pk.weapon === 'laser' ? 0x38dcf8 : pk.weapon === 'arc' ? 0xa3ff5c : pk.weapon === 'spread' ? 0xff6e40 : pk.weapon === 'flame' ? 0xff8c42 : 0xffe066;
      const pulse = 12 + Math.sin(state.tick / 8 + pk.id) * 2;
      this.entG.circle(cx, cy, pulse).stroke({ color: auraCol, width: 1.5, alpha: 0.55 });
      this.entG.ellipse(cx, pk.pos.y + 24, 9, 2.5).fill({ color: 0x05070a, alpha: 0.55 });
      const pt = this.tex(`pickup_${pk.weapon}` as SpriteName);
      if (pt && pkIdx < this.pickupPool.length) {
        const sp = this.pickupPool[pkIdx++]!;
        sp.texture = pt;
        sp.position.set(cx, cy);
        sp.visible = true;
      } else {
        this.entG.rect(cx - 8, cy - 5, 16, 10).fill(auraCol);
      }
    }
    for (let i = pkIdx; i < this.pickupPool.length; i++) this.pickupPool[i]!.visible = false;
    for (const e of state.enemies) {
      if (!e.alive) continue;
      if (e.kind === 'sniper' && e.telegraphTicks > 2) {
        const target = state.players.find((p) => p.alive && p.locomotion.kind !== 'downed');
        if (target) {
          this.entG.moveTo(e.pos.x + e.w / 2, e.pos.y + 16).lineTo(target.pos.x + 16, target.pos.y + 24)
            .stroke({ color: 0xff2222, width: 1, alpha: 0.65 });
        }
      }
      if (e.kind === 'boss' && e.telegraphTicks > 0) {
        if (e.attackKind === 'claw_slam') {
          this.entG.rect(camX, e.pos.y + e.h - 14, state.camera.w, 6).fill({ color: 0xff4d2e, alpha: 0.35 });
        } else if (e.attackKind === 'rail_charge') {
          this.entG.moveTo(e.pos.x, e.pos.y + e.h / 2).lineTo(camX + 40, e.pos.y + e.h / 2)
            .stroke({ color: 0xfbbf24, width: 3, alpha: 0.7 });
        } else if (e.attackKind === 'laser_sweep') {
          this.entG.moveTo(e.pos.x + e.w / 2, e.pos.y + e.h / 2).lineTo(camX, e.pos.y + e.h / 2)
            .stroke({ color: 0xff2244, width: 2, alpha: 0.8 });
        }
      }
    }

    // T3 — enemies & bosses with multi-frame state-driven action strips.
    let poolIdx = 0;
    for (const e of state.enemies) {
      const x = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
      const y = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
      const t = this.pickEnemyTexture(e, state);
      if (t && e.alive && poolIdx < this.enemyPool.length) {
        const s = this.enemyPool[poolIdx++]!;
        s.texture = t;
        s.visible = true;
        s.position.set(Math.round(x + e.w / 2), Math.round(y + e.h));
        s.scale.set(e.facing, 1);
        const flash = (this.flashes.get(e.id) ?? 0) > 0;
        s.filters = flash ? [WHITE_FLASH] : null;
        s.alpha = 1;
      } else if (!t && e.alive) {
        this.entG.rect(x, y, e.w, e.h).fill(0xf87171);
      }
      if ((e.kind === 'boss' || e.kind === 'miniboss') && e.alive) {
        const onCamera = x + e.w > camX && x < camX + state.camera.w;
        if (onCamera) {
          this.bossLabel.visible = true;
          const w = 320;
          const frac = Math.max(0, e.hp / e.maxHp);
          this.hudG.rect(318, 58, w + 4, 13).fill(0x0e1013);
          this.hudG.rect(320, 60, w, 9).fill(0x1f2937);
          this.hudG.rect(320, 60, w * frac, 9).fill(0xff4d2e);
          for (let i = 1; i < 20; i++) {
            this.hudG.rect(320 + (w / 20) * i, 60, 1, 9).fill(0x1f2937);
          }
          for (let i = 0; i < 3; i++) {
            this.hudG.rect(652 + i * 11, 60, 7, 9).fill(i < e.phase ? 0xff4d2e : 0x1f2937);
          }
          this.bossLabel.text = `${e.kind === 'boss' ? stage.bossName : stage.minibossName + (e.form >= 2 ? ' REBORN' : '')} — PHASE ${e.phase}`;
        }
      }
    }
    for (let i = poolIdx; i < this.enemyPool.length; i++) this.enemyPool[i]!.visible = false;

    for (const [id, sp] of this.playerSprites) {
      if (id >= state.players.length) sp.visible = false;
    }

    // T3 — players (1-4P) with run & jump strips.
    let beaconIdx = 0;
    for (const p of state.players) {
      const s = this.playerSprite(p.id);
      const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
      const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
      const downed = p.locomotion.kind === 'downed';
      const blink = p.invulnTicks > 0 && Math.floor(state.tick / 3) % 2 === 0;
      const pColor = PLAYER_COLORS[p.id % PLAYER_COLORS.length]!;
      const pTint = PLAYER_TINTS[p.id % PLAYER_TINTS.length]!;
      if (!p.alive && !downed) { if (s) s.visible = false; continue; }
      if (s) {
        s.visible = true;
        const baseTex = this.tex(p.id === 1 ? 'p2' : 'p1');
        const runStrip = this.strip(p.id === 1 ? 'p2_run' : 'p1_run');
        const jumpStrip = this.strip(p.id === 1 ? 'p2_jump' : 'p1_jump');
        const feetX = Math.round(x + 16);
        const feetY = Math.round(y + 48);
        let scaleY = 1;
        let rotation = 0;
        // Read fixed-60Hz turn-feel state (updated in stepFx, refresh-rate-independent).
        const fx = this.playerFx.get(p.id);
        const flipAge = fx ? state.tick - fx.flipStartTick : 99;
        const { x: squashX, y: squashY } = turnSquash(flipAge);
        const dist = fx ? fx.dist : 0;
        if (p.locomotion.kind === 'run' && runStrip) {
          s.texture = runStrip[Math.floor(dist / 13) % runStrip.length]!;
        } else if (p.locomotion.kind === 'jump' && jumpStrip) {
          s.texture = jumpStrip[p.locomotion.rising ? 0 : Math.min(1, jumpStrip.length - 1)]!;
        } else if (baseTex) {
          s.texture = baseTex;
          if (p.locomotion.kind === 'crouch') scaleY = 0.72;
        }
        if (downed) { rotation = 0.45 * p.facing; scaleY = 0.85; }
        else rotation = fx ? fx.lean : 0;
        s.position.set(feetX, feetY);
        s.scale.set(p.facing * squashX, scaleY * squashY);
        s.rotation = rotation;
        s.tint = downed ? 0x8a94a3 : pTint;
        s.alpha = blink ? 0.35 : 1;
        s.filters = null;
      } else if (!blink) {
        this.entG.rect(x + 4, y + (downed ? 30 : 6), 24, downed ? 12 : 36).fill(downed ? 0x6b7280 : pColor);
      }
      if (state.playerCount >= 3 && !downed) {
        this.entG.rect(Math.round(x + 12), Math.round(y - 8), 8, 3).fill(pColor);
      }
      if (downed) {
        const frac = p.locomotion.kind === 'downed' ? p.locomotion.ticksLeft / 600 : 0;
        this.entG.circle(x + 16, y + 18, 20).stroke({ color: frac > 0.35 ? 0xffffff : 0xff2222, width: 2 });
        const beaconTex = this.tex('revive_beacon');
        if (beaconTex && beaconIdx < this.beaconPool.length) {
          const bs = this.beaconPool[beaconIdx++]!;
          bs.visible = true;
          bs.texture = beaconTex;
          bs.position.set(Math.round(x + 16), Math.round(y - 16 + Math.sin(state.tick / 5 + p.id) * 2));
          const pulse = 1 + 0.13 * Math.sin(state.tick / 4);
          bs.scale.set(pulse, pulse);
          bs.alpha = frac > 0.35 ? 1 : (Math.floor(state.tick / 4) % 2 === 0 ? 1 : 0.35);
        }
        if (p.reviveProgressTicks > 0) {
          const rr = 24 + Math.sin(state.tick / 2) * 2.5;
          this.entG.circle(x + 16, y + 18, rr).stroke({ color: pColor, width: 3 });
        }
      }
      void playerHurtbox;
    }
    for (; beaconIdx < this.beaconPool.length; beaconIdx++) this.beaconPool[beaconIdx]!.visible = false;

    // T4 — stylized arcade projectiles (distinct silhouettes per weapon).
    this.projG.clear();
    let pfxIdx = 0;
    for (const pr of state.projectiles) {
      if (!pr.active) continue;
      const x = pr.prevPos.x + (pr.pos.x - pr.prevPos.x) * alpha;
      const y = pr.prevPos.y + (pr.pos.y - pr.prevPos.y) * alpha;
      // Boss-overhaul FX sprites keyed on pr.visual (vector fallback below).
      if (pr.visual && pfxIdx < this.projFxPool.length) {
        let ftex: Texture | null = null;
        let rot = 0; let sx = 1; let sy = 1; let ay = y;
        if (pr.visual === 'shockwave') {
          const frames = this.strip('fx_shockwave');
          ftex = frames ? frames[Math.floor(state.tick / 4) % frames.length]! : null;
          sx = pr.vel.x < 0 ? 1 : -1; // Kazuo's crescent art faces left
        } else if (pr.visual === 'parry_core') {
          const frames = this.strip('fx_parry_core');
          ftex = frames ? frames[Math.floor(state.tick / 5) % frames.length]! : null;
          const pulse = 1 + 0.13 * Math.sin(state.tick / 3);
          sx = pulse; sy = pulse;
        } else if (pr.visual === 'mortar') {
          ftex = this.tex('fx_mortar');
          rot = state.tick / 4;
        } else if (pr.visual === 'ice_shard') {
          ftex = this.tex('fx_ice_shard');
          rot = Math.atan2(pr.vel.y, pr.vel.x);
        }
        if (ftex) {
          const s = this.projFxPool[pfxIdx++]!;
          s.texture = ftex;
          s.position.set(Math.round(x), Math.round(ay));
          s.rotation = rot;
          s.scale.set(sx, sy);
          s.visible = true;
          continue;
        }
      }
      const spd = Math.hypot(pr.vel.x, pr.vel.y) || 1;
      const dx = pr.vel.x / spd;
      const dy = pr.vel.y / spd;
      if (!pr.fromPlayer) {
        const pulse = state.tick % 6 < 3 ? 4.2 : 3.6;
        this.projG.circle(x, y, pulse + 1.3).fill(0x0a0a0a);
        this.projG.circle(x, y, pulse).fill(0xff3355);
        this.projG.circle(x, y, 1.8).fill(0xfff1f2);
      } else if (pr.weapon === 'laser' || pr.deflected) {
        const len = pr.deflected ? 10 : 16;
        this.projG.moveTo(x - dx * len, y - dy * len).lineTo(x + dx * 4, y + dy * 4)
          .stroke({ color: 0x0a0a0a, width: 6 });
        this.projG.moveTo(x - dx * len, y - dy * len).lineTo(x + dx * 4, y + dy * 4)
          .stroke({ color: 0x38dcf8, width: 4 });
        this.projG.moveTo(x - dx * (len * 0.8), y - dy * (len * 0.8)).lineTo(x + dx * 3, y + dy * 3)
          .stroke({ color: 0xffffff, width: 1.6 });
      } else if (pr.weapon === 'arc') {
        this.projG.circle(x, y, 6.8).fill(0x0a0a0a);
        this.projG.circle(x, y, 5.5).fill(0x84cc16);
        this.projG.circle(x - 1, y - 1, 2.6).fill(0xecfccb);
      } else if (pr.weapon === 'flame') {
        const fr = 5 + Math.sin(state.tick * 0.9 + x) * 1.1;
        this.projG.circle(x, y, fr + 1.2).fill(0x0a0a0a);
        this.projG.circle(x, y, fr).fill(0xff6a00);
        this.projG.circle(x, y, fr * 0.5).fill(0xffe066);
      } else if (pr.weapon === 'spread') {
        this.projG.circle(x, y, 5).fill(0x0a0a0a);
        this.projG.circle(x, y, 3.8).fill(0xff6e40);
        this.projG.circle(x, y, 1.8).fill(0xfff3a6);
      } else {
        this.projG.moveTo(x - dx * 8, y - dy * 8).lineTo(x + dx * 3, y + dy * 3)
          .stroke({ color: 0x0a0a0a, width: 5.2 });
        this.projG.moveTo(x - dx * 8, y - dy * 8).lineTo(x + dx * 3, y + dy * 3)
          .stroke({ color: 0xffe066, width: 3.2 });
        this.projG.circle(x + dx * 2, y + dy * 2, 1.6).fill(0xffffff);
      }
    }

    for (; pfxIdx < this.projFxPool.length; pfxIdx++) this.projFxPool[pfxIdx]!.visible = false;

    // FX — muzzle flashes, shockwave explosion rings, and biome weather.
    this.fxG.clear();
    // Boss overhaul: true laser beam, dive telegraph, overheat callout, Citadel shield.
    this.coreLabel.visible = false;
    const beamBand = laserBeamBand(state);
    for (const e of state.enemies) {
      if (!e.alive || e.kind !== 'boss') continue;
      const ex = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
      const ey = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
      const cxm = ex + e.w / 2;
      const cym = ey + e.h / 2;
      if (e.attackKind === 'laser_sweep' && e.attackTicks > 0) {
        const x0 = e.facing < 0 ? state.camera.x - 60 : cxm;
        const x1 = e.facing < 0 ? cxm : state.camera.x + state.camera.w + 60;
        const bx = Math.min(x0, x1); const bw = Math.abs(x1 - x0);
        if (e.attackTicks > 20) {
          const a = 0.22 + 0.18 * Math.sin(state.tick * 1.4);
          this.fxG.rect(bx, beamBand.y - 1, bw, 2).fill({ color: 0xff3355, alpha: Math.max(0.06, a) });
        } else {
          this.fxG.rect(bx, beamBand.y - 4, bw, 8).fill({ color: 0xff2233, alpha: 0.5 });
          this.fxG.rect(bx, beamBand.y - 2.5, bw, 5).fill({ color: 0xff3355, alpha: 0.9 });
          this.fxG.rect(bx, beamBand.y - 1, bw, 2).fill({ color: 0xffffff, alpha: 0.95 });
          for (let i = 0; i < 3; i++) {
            const jx = Math.sin(state.tick * 2.1 + i * 2.4) * 5;
            const jy = Math.cos(state.tick * 1.7 + i * 1.9) * 4;
            this.fxG.circle(cxm + jx, beamBand.y + jy, 2.2).fill(0xffd166);
          }
        }
      }
      if (e.attackKind === 'dive_swoop' && e.telegraphTicks > 0) {
        const dt = diveTargetFor(state, e);
        const tx = dt.x + e.w / 2; const ty = dt.y + e.h / 2;
        for (let i = 0; i < 6; i++) {
          const f0 = i / 6; const f1 = (i + 0.55) / 6;
          this.fxG.moveTo(cxm + (tx - cxm) * f0, cym + (ty - cym) * f0)
            .lineTo(cxm + (tx - cxm) * f1, cym + (ty - cym) * f1)
            .stroke({ color: i % 2 === 0 ? 0xff3355 : 0x38dcf8, width: 2, alpha: 0.65 });
        }
      }
      if (e.vulnerableTicks > 0) {
        const pulse = 0.10 + 0.06 * Math.sin(state.tick / 2.5);
        this.fxG.rect(ex - 4, ey - 4, e.w + 8, e.h + 8).fill({ color: 0xffb020, alpha: pulse });
        this.fxG.rect(ex - 4, ey - 4, e.w + 8, e.h + 8).stroke({ color: 0xffc94d, width: 2, alpha: 0.75 });
        this.coreLabel.visible = true;
        this.coreLabel.position.set(Math.round(cxm), Math.round(ey - 8));
      }
      if (state.stageId === 6 && state.enemies.some((t2) => t2.kind === 'citadel_turret' && t2.alive)) {
        const r = e.w / 2 + 18 + Math.sin(state.tick / 6) * 3;
        this.fxG.circle(cxm, cym, r).stroke({ color: 0x67e8f9, width: 2.5, alpha: 0.65 });
        this.fxG.circle(cxm, cym, r - 9).stroke({ color: 0x38dcf8, width: 1.2, alpha: 0.4 });
      }
    }
    // Drop pods (WP1.2): armored capsule descends onto the catch-up point.
    const podTex = this.tex('drop_pod');
    let podIdx = 0;
    for (const pd of this.pods) {
      if (!pd.active) continue;
      const prog = 1 - pd.ticks / pd.maxTicks;
      const eased = prog * prog;
      const podY = Math.round(pd.y - (1 - eased) * 230);
      if (podTex && podIdx < this.podPool.length) {
        const ps = this.podPool[podIdx++]!;
        ps.visible = true;
        ps.texture = podTex;
        ps.position.set(Math.round(pd.x), podY);
        ps.alpha = pd.ticks < 6 ? pd.ticks / 6 : 1;
      } else {
        this.fxG.rect(pd.x - 10, podY - 40, 20, 40).fill(0x64748b);
        this.fxG.rect(pd.x - 3, podY - 4, 6, 4).fill(0xff6a00);
      }
    }
    for (; podIdx < this.podPool.length; podIdx++) this.podPool[podIdx]!.visible = false;
    for (const d of this.dusts) {
      const a = 0.34 * Math.max(0, d.ticks / d.maxTicks);
      this.fxG.circle(d.x, d.y, d.r).fill({ color: 0xcfc4a5, alpha: a });
    }
    for (const rg of this.rings) {
      const a = Math.max(0, rg.ticks / rg.maxTicks);
      this.fxG.circle(rg.x, rg.y, rg.r).stroke({ color: rg.color, width: 2.5, alpha: a });
    }
    for (const mz of this.muzzles) {
      const p = state.players[mz.playerId];
      if (!p || !p.alive) continue;
      const gx = p.pos.x + 16 + p.aim.x * 24;
      const gy = p.pos.y + 22 + p.aim.y * 24;
      this.fxG.circle(gx, gy, 5).fill({ color: 0xfff3a6, alpha: 0.9 });
      this.fxG.circle(gx, gy, 2.4).fill(0xffffff);
    }
    for (let i = 0; i < 44; i++) {
      const rx = camX + ((i * 173 + state.tick * (th.weather === 'snow' ? 2 : 7)) % 1000);
      const ry = ((i * 89 + state.tick * (th.weather === 'snow' ? 4 : th.weather === 'ash' ? 5 : 17)) % 580) - 20;
      if (th.weather === 'rain') {
        this.fxG.moveTo(rx, ry).lineTo(rx - 3, ry + 11).stroke({ color: th.weatherColor, width: 1, alpha: 0.26 });
      } else {
        this.fxG.rect(rx, ry, th.weather === 'snow' ? 2 : 3, 2).fill({ color: th.weatherColor, alpha: 0.38 });
      }
    }
  }
}
