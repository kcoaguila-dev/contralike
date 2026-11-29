// One-way event bus (rule 3): sim emits, render/audio consume.
// Events are plain data, queued per tick on WorldState.events.
export type SimEvent =
  | { type: 'HIT_CONFIRMED'; enemyId: number; x: number; y: number; damage: number; killed: boolean }
  | { type: 'PLAYER_HIT'; playerId: number; hpLeft: number }
  | { type: 'PLAYER_DOWNED'; playerId: number }
  | { type: 'PLAYER_REVIVED'; playerId: number; byId: number }
  | { type: 'PLAYER_RESPAWNED'; playerId: number }
  | { type: 'PARRY_DEFLECT'; playerId: number; x: number; y: number }
  | { type: 'WEAPON_FIRE'; playerId: number; weapon: string; x: number; y: number }
  | { type: 'WEAPON_PICKUP'; playerId: number; weapon: string }
  | { type: 'ENEMY_DOWN'; enemyId: number; kind: string; x: number; y: number }
  | { type: 'BOSS_PHASE_CHANGE'; phase: number; hp: number; maxHp: number }
  | { type: 'CHECKPOINT'; index: number; x: number }
  | { type: 'DROP_POD'; playerId: number; x: number; y: number }
  | { type: 'STAGE_COMPLETE' }
  | { type: 'GAME_OVER' };

export type SimEventType = SimEvent['type'];
