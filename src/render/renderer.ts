// PixiJS v8 renderer — reads sim state only, never mutates it.
// Supports 6 tiled biome themes, moving/crumbling platforms, laser grid hazards,
// bespoke boss attack telegraphs, multi-stage explosions, and 1-4P animated sprites.
import { Application, ColorMatrixFilter, Container, Graphics, Sprite, Text } from 'pixi.js';
import { getStage } from '../data/stages';
import type { WorldState } from '../sim/types';
import type { SimEvent } from '../sim/events';
import { playerHurtbox } from '../sim/collision';
import type { SpriteName, SpriteSet, StripName } from './assets';

interface Particle { g: Graphics; vx: number; vy: number; life: number; maxLife: number }
interface Ghost { sprite: Sprite; life: number }
interface Muzzle { playerId: number; ticks: number }
interface ExplosionRing { x: number; y: number; r: number; maxR: number; color: number; ticks: number; maxTicks: number }

const ENEMY_POOL = 48;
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
  private hudG = new Graphics();
  private particles: Particle[] = [];
  private rings: ExplosionRing[] = [];
  private bossLabel = new Text({ text: '', style: { fontFamily: 'monospace', fontSize: 13, fill: 0xff8a75 } });
  private ready = false;

  private sprites: SpriteSet | null = null;
  private playerSprites = new Map<number, Sprite>();
  private enemyPool: Sprite[] = [];
  private ghostPools = new Map<number, Ghost[]>();
  private ghostTimer = new Map<number, number>();
  private flashes = new Map<number, number>();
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
    for (let i = 0; i < ENEMY_POOL; i++) {
      const s = new Sprite();
      s.anchor.set(0.5, 1);
      s.visible = false;
      this.spriteLayer.addChild(s);
      this.enemyPool.push(s);
    }
  }

  private tex(name: SpriteName) {
    return this.sprites ? this.sprites.base[name] : null;
  }

  private strip(name: StripName) {
    return this.sprites ? this.sprites.strips[name] : null;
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

  handleEvents(events: SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'HIT_CONFIRMED') {
        this.flashes.set(ev.enemyId, 2);
        if (ev.killed) {
          this.rings.push({ x: ev.x, y: ev.y, r: 4, maxR: 34, color: 0xff8a3c, ticks: 14, maxTicks: 14 });
        }
      } else if (ev.type === 'WEAPON_FIRE') {
        if (ev.weapon !== 'enemy') this.muzzles.push({ playerId: ev.playerId, ticks: 3 });
      } else if (ev.type === 'PARRY_DEFLECT') {
        this.rings.push({ x: ev.x, y: ev.y, r: 4, maxR: 26, color: 0x67e8f9, ticks: 10, maxTicks: 10 });
      }
    }
  }

  stepFx(state: WorldState): void {
    for (const [id, ticks] of this.flashes) {
      if (ticks <= 1) this.flashes.delete(id); else this.flashes.set(id, ticks - 1);
    }
    this.muzzles = this.muzzles.filter((m) => --m.ticks > 0);
    this.rings = this.rings.filter((rg) => {
      rg.ticks--;
      rg.r = rg.maxR * (1 - rg.ticks / rg.maxTicks);
      return rg.ticks > 0;
    });
    for (const p of state.players) {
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

    // T1 — biome-themed parallax background.
    this.bgG.clear();
    this.bgG.rect(camX - 20, -20, 1000, 580).fill(th.sky);
    for (let layer = 0; layer < 2; layer++) {
      const par = layer === 0 ? 0.3 : 0.6;
      const col = layer === 0 ? th.bgFar : th.bgMid;
      const off = (camX * par) % 220;
      for (let x = -1; x < 6; x++) {
        const bx = camX + x * 220 - off + layer * 60;
        const h = 150 + layer * 60 + ((x * 37 + layer * 91 + state.stageId * 19) % 70);
        this.bgG.rect(bx, 480 - h, 150, h).fill(col);
        if (layer === 1 && x % 2 === 0) {
          const top = 480 - h - 64;
          this.bgG.rect(bx + 66, top, 7, 480 - h - top).fill(col);
          this.bgG.rect(bx - 8, top, 210, 6).fill(col);
          this.bgG.rect(bx + 150, top + 6, 2, 44).fill(col);
          this.bgG.rect(bx + 144, top + 50, 14, 10).fill(col);
        }
      }
    }
    const girderOff = (camX * 0.3) % 120;
    for (let x = -1; x < 10; x++) {
      const gx = camX + x * 120 - girderOff;
      this.bgG.rect(gx, 64, 120, 5).fill(th.bgFar);
      this.bgG.moveTo(gx, 69).lineTo(gx + 40, 92).stroke({ color: th.bgFar, width: 4 });
      this.bgG.moveTo(gx + 40, 92).lineTo(gx + 80, 69).stroke({ color: th.bgFar, width: 4 });
    }

    // T2 — tiled biome platforms (rivets, moving hazard stripes, crumbling jitter).
    this.platG.clear();
    for (const pl of state.platforms) {
      if (pl.crumble?.state === 'gone') continue;
      const r = pl.rect;
      const jx = pl.crumble?.state === 'shaking' ? (state.tick % 2 === 0 ? -2 : 2) : 0;
      const rx = r.x + jx;
      this.platG.rect(rx, r.y, r.w, r.h).fill(pl.oneWay ? th.platOneWay : th.platSolid);
      const topCol = pl.crumble?.state === 'shaking' ? 0xfbbf24 : pl.motion ? 0xf59e0b : pl.oneWay ? th.edgeOneWay : th.edgeSolid;
      this.platG.rect(rx, r.y, r.w, 3).fill(topCol);
      this.platG.rect(rx, r.y + 3, r.w, 1).fill(0x10151d);
      // Tile seams & rivet accents along visible platforms.
      const startTile = Math.max(rx, Math.floor((camX - 40) / 32) * 32);
      const endTile = Math.min(rx + r.w, camX + state.camera.w + 40);
      for (let tx = startTile; tx < endTile; tx += 32) {
        this.platG.rect(tx, r.y + 4, 1, Math.min(r.h - 4, 18)).fill({ color: 0x0a0d12, alpha: 0.45 });
        this.platG.rect(tx + 6, r.y + 7, 3, 2).fill({ color: topCol, alpha: 0.35 });
      }
    }

    // Hazards (timed laser grids) + pickups + telegraphs.
    this.entG.clear();
    for (const hz of state.hazards) {
      const r = hz.rect;
      if (hz.kind === 'flame_vent') {
        // Floor grate + timed flame column (Contra Energy Zone pattern).
        this.entG.rect(r.x - 3, r.y + r.h - 7, r.w + 6, 7).fill(0x1c1917);
        this.entG.rect(r.x + 2, r.y + r.h - 5, r.w - 4, 3).fill(0xf97316);
        if (hz.active) {
          const fl = 3 + Math.sin(state.tick * 1.7 + hz.id) * 2;
          this.entG.rect(r.x - fl / 2, r.y, r.w + fl, r.h).fill({ color: 0xff6a00, alpha: 0.75 });
          this.entG.rect(r.x + 5, r.y + 14, Math.max(2, r.w - 10), r.h - 14).fill({ color: 0xffd23e, alpha: 0.9 });
        } else if (hz.telegraphing) {
          this.entG.rect(r.x + 6, r.y + r.h - 16, Math.max(2, r.w - 12), 9).fill({ color: 0xff8c42, alpha: 0.65 });
        }
        continue;
      }
      this.entG.rect(r.x - 4, r.y - 6, r.w + 8, 6).fill(0x334155);
      this.entG.rect(r.x - 4, r.y + r.h, r.w + 8, 6).fill(0x334155);
      if (hz.active) {
        this.entG.rect(r.x, r.y, r.w, r.h).fill({ color: 0xff2244, alpha: 0.85 });
        this.entG.rect(r.x + 4, r.y, Math.max(2, r.w - 8), r.h).fill(0xffffff);
      } else if (hz.telegraphing) {
        this.entG.moveTo(r.x + r.w / 2, r.y).lineTo(r.x + r.w / 2, r.y + r.h)
          .stroke({ color: 0xff8a75, width: 1.5, alpha: 0.7 });
      }
    }
    for (const pk of state.pickups) {
      if (!pk.active) continue;
      const pulse = 3 + Math.sin(state.tick / 9 + pk.id) * 1.5;
      this.entG.circle(pk.pos.x + 12, pk.pos.y + 12, 11 + pulse).stroke({ color: 0xffe066, width: 2 });
      this.entG.rect(pk.pos.x + 4, pk.pos.y + 7, 16, 10).fill(0xffe066);
    }
    for (const e of state.enemies) {
      if (!e.alive) continue;
      if (e.kind === 'sniper' && e.telegraphTicks > 2) {
        const target = state.players.find((p) => p.alive && p.locomotion.kind !== 'downed');
        if (target) {
          this.entG.moveTo(e.pos.x + e.w / 2, e.pos.y + 16).lineTo(target.pos.x + 16, target.pos.y + 24)
            .stroke({ color: 0xff2222, width: 1, alpha: 0.65 });
        }
      }
      // Bespoke boss attack telegraphs (fair visual tells).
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

    // T3 — enemies.
    let poolIdx = 0;
    for (const e of state.enemies) {
      const x = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
      const y = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
      const bossKey = e.kind === 'boss' && state.stageId >= 2 ? (`boss_${state.stageId}` as SpriteName) : e.kind;
      const t = this.tex(bossKey) ?? this.tex(e.kind);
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
        this.entG.rect(x, y, e.w, e.h).fill(0xf87171);
      }
      if ((e.kind === 'boss' || e.kind === 'miniboss') && e.alive) {
        const onCamera = x + e.w > camX && x < camX + state.camera.w;
        if (onCamera) {
          this.bossLabel.visible = true;
          const w = 320;
          const frac = Math.max(0, e.hp / e.maxHp);
          this.hudG.rect(318, 24, w + 4, 13).fill(0x0e1013);
          this.hudG.rect(320, 26, w, 9).fill(0x1f2937);
          this.hudG.rect(320, 26, w * frac, 9).fill(0xff4d2e);
          for (let i = 1; i < 20; i++) {
            this.hudG.rect(320 + (w / 20) * i, 26, 1, 9).fill(0x1f2937);
          }
          for (let i = 0; i < 3; i++) {
            this.hudG.rect(652 + i * 11, 26, 7, 9).fill(i < e.phase ? 0xff4d2e : 0x1f2937);
          }
          this.bossLabel.text = `${e.kind === 'boss' ? stage.bossName : stage.minibossName + (e.form >= 2 ? ' REBORN' : '')} — PHASE ${e.phase}`;
        }
      }
    }
    for (let i = poolIdx; i < this.enemyPool.length; i++) this.enemyPool[i]!.visible = false;

    for (const [id, sp] of this.playerSprites) {
      if (id >= state.players.length) sp.visible = false;
    }

    // T3 — players (1-4P) with real 6-frame run & 2-frame jump strips.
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
        let feetY = Math.round(y + 48);
        let scaleY = 1;
        let rotation = 0;
        if (p.locomotion.kind === 'run' && runStrip) {
          s.texture = runStrip[Math.floor(state.tick / 5) % runStrip.length]!;
        } else if (p.locomotion.kind === 'jump' && jumpStrip) {
          s.texture = jumpStrip[p.locomotion.rising ? 0 : Math.min(1, jumpStrip.length - 1)]!;
        } else if (baseTex) {
          s.texture = baseTex;
          if (p.locomotion.kind === 'crouch') scaleY = 0.72;
        }
        if (downed) { rotation = 0.45 * p.facing; scaleY = 0.85; }
        s.position.set(feetX, feetY);
        s.scale.set(p.facing, scaleY);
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
        if (p.reviveProgressTicks > 0) {
          const rr = 24 + Math.sin(state.tick / 2) * 2.5;
          this.entG.circle(x + 16, y + 18, rr).stroke({ color: pColor, width: 3 });
        }
      }
      void playerHurtbox;
    }

    // T4 — projectiles.
    this.projG.clear();
    for (const pr of state.projectiles) {
      if (!pr.active) continue;
      const x = pr.prevPos.x + (pr.pos.x - pr.prevPos.x) * alpha;
      const y = pr.prevPos.y + (pr.pos.y - pr.prevPos.y) * alpha;
      const col = !pr.fromPlayer ? 0xff3355 : pr.deflected ? 0x67e8f9
        : pr.weapon === 'laser' ? 0x67e8f9 : pr.weapon === 'arc' ? 0xb6ff6e
        : pr.weapon === 'spread' ? 0xff8a5c : pr.weapon === 'flame' ? 0xff8c42 : 0xffe066;
      const r = pr.weapon === 'arc' ? 6 : pr.weapon === 'flame' ? 5 : 3.5;
      this.projG.circle(x, y, r + 1.2).fill(0x0a0a0a);
      this.projG.circle(x, y, r).fill(col);
    }

    // FX — muzzle flashes, shockwave explosion rings, and biome weather.
    this.fxG.clear();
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
