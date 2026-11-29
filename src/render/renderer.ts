// PixiJS v8 renderer — reads sim state only, never mutates it.
// 4-tier luminance hierarchy (spec):
//   T1 cool desaturated parallax background
//   T2 mid-tone platforms with bright top edges
//   T3 saturated character silhouettes (P1 cyan / P2 orange, high contrast)
//   T4 high-luminance projectiles with 1px dark outlines
// Positions are interpolated prevPos -> currPos by the frame alpha.
import { Application, Container, Graphics, Text } from 'pixi.js';
import type { WorldState } from '../sim/types';
import { playerHurtbox } from '../sim/collision';

interface Particle { g: Graphics; vx: number; vy: number; life: number; maxLife: number }

export class Renderer {
  readonly app = new Application();
  private world = new Container();
  private bgG = new Graphics();
  private platG = new Graphics();
  private entG = new Graphics();
  private projG = new Graphics();
  private fxG = new Graphics();
  private hudG = new Graphics(); // screen-space: child of stage, never camera-offset
  private particles: Particle[] = [];
  private bossLabel = new Text({ text: '', style: { fontFamily: 'monospace', fontSize: 13, fill: 0xff8a75 } });
  private ready = false;

  async init(el: HTMLElement): Promise<void> {
    await this.app.init({ width: 960, height: 540, background: 0x0e1013, antialias: false, resolution: 1 });
    el.appendChild(this.app.canvas);
    this.world.addChild(this.bgG, this.platG, this.entG, this.projG, this.fxG);
    this.app.stage.addChild(this.world);
    this.app.stage.addChild(this.hudG);
    this.bossLabel.position.set(480, 12);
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

    // T1 — parallax background: two cool layers drifting at 0.3x / 0.6x.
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
      }
    }
    // Crimson dockyard accent stripe (stage signature color).
    this.bgG.rect(camX - 20, 452, 1000, 4).fill(0x5c2320);

    // T2 — platforms, bright top edge.
    this.platG.clear();
    for (const pl of state.platforms) {
      const r = pl.rect;
      this.platG.rect(r.x, r.y, r.w, r.h).fill(pl.oneWay ? 0x3d4a5c : 0x39434f);
      this.platG.rect(r.x, r.y, r.w, 3).fill(0x9fd8e8);
    }

    // T3 — entities.
    this.entG.clear();
    for (const pk of state.pickups) {
      if (!pk.active) continue;
      const pulse = 3 + Math.sin(state.tick / 9 + pk.id) * 1.5;
      this.entG.circle(pk.pos.x + 12, pk.pos.y + 12, 11 + pulse).stroke({ color: 0xffe066, width: 2 });
      this.entG.rect(pk.pos.x + 4, pk.pos.y + 7, 16, 10).fill(0xffe066);
    }
    for (const e of state.enemies) {
      const x = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
      const y = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
      const col = e.kind === 'boss' ? 0xff4d2e : e.kind === 'miniboss' ? 0xd94f30
        : e.kind === 'sniper' ? 0xc084fc : e.kind === 'turret' ? 0x94a3b8
        : e.kind === 'runner' ? 0xf87171 : 0xe2e8f0;
      this.entG.rect(x, y, e.w, e.h).fill(col);
      this.entG.rect(x, y, e.w, 4).fill(0x0e1013); // silhouette head band
      if (e.armored) this.entG.rect(x - 2, y + 8, 4, e.h - 14).fill(0xfacc15);
      // Sniper telegraph: thin red laser while charging (fair tell).
      if (e.kind === 'sniper' && e.telegraphTicks > 2) {
        const target = state.players.find((p) => p.alive && p.locomotion.kind !== 'downed');
        if (target) {
          this.entG.moveTo(x + e.w / 2, y + 16).lineTo(target.pos.x + 16, target.pos.y + 24)
            .stroke({ color: 0xff2222, width: 1, alpha: 0.65 });
        }
      }
      if ((e.kind === 'boss' || e.kind === 'miniboss') && e.alive) {
        // Boss name + HP bar are screen-space (hudG on the stage, matching
        // bossLabel) and appear only while the boss is actually on camera —
        // the playtest caught them showing at spawn, 3,000px from the arena.
        const onCamera = x + e.w > camX && x < camX + state.camera.w;
        this.bossLabel.visible = onCamera;
        if (onCamera) {
          const w = 320;
          this.hudG.rect(320, 26, w, 9).fill(0x1f2937);
          this.hudG.rect(320, 26, w * Math.max(0, e.hp / e.maxHp), 9).fill(0xff4d2e);
          this.bossLabel.text = `${e.kind === 'boss' ? 'DOCKYARD LEVIATHAN' : 'HARBOUR GUARDIAN'} — PHASE ${e.phase}`;
        }
      }
    }
    for (const p of state.players) {
      if (!p.alive && p.locomotion.kind !== 'downed') continue;
      const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
      const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
      const downed = p.locomotion.kind === 'downed';
      const blink = p.invulnTicks > 0 && Math.floor(state.tick / 3) % 2 === 0;
      const col = downed ? 0x6b7280 : p.id === 0 ? 0x22d3ee : 0xff8a3c;
      if (!blink) {
        this.entG.rect(x + 4, y + (downed ? 30 : 6), 24, downed ? 12 : 36).fill(col);
        this.entG.rect(x + 8, y + (downed ? 26 : 0), 16, 12).fill(downed ? 0x4b5563 : 0xf5f7fa);
        // Aim barrel (8-way).
        this.entG.rect(x + 16 + p.aim.x * 14 - 2, y + 22 + p.aim.y * 14 - 2, 5, 5).fill(0xffe066);
      }
      if (downed) {
        // Revive ring: drains white -> red over the 10 s window.
        const frac = p.locomotion.kind === 'downed' ? p.locomotion.ticksLeft / 600 : 0;
        this.entG.circle(x + 16, y + 18, 20).stroke({ color: frac > 0.35 ? 0xffffff : 0xff2222, width: 2 });
        if (p.reviveProgressTicks > 0) {
          this.entG.circle(x + 16, y + 18, 26).stroke({ color: 0x22d3ee, width: 3 });
        }
      }
      // Hurtbox debug hint is intentionally NOT drawn in normal play;
      // the forgiving core is felt, not seen. (playerHurtbox kept for tests.)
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

    // Particles.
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
}
