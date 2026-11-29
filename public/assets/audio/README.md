# Optional Studio Audio Drop-In Guide (`public/assets/audio/`)

Contralike runs with zero external audio dependencies by default (using its built-in layered 16-bit Web Audio synth & BGM sequencer). To upgrade any track or sound effect to studio chiptune / foley audio, drop `.ogg` (preferred), `.mp3`, or `.wav` (SFX only) files into the folders below—no code changes required.

## BGM Tracks (`public/assets/audio/bgm/`)
- `title.ogg` / `title.mp3` — Title screen theme
- `stage.ogg` / `stage.mp3` — Default stage theme
- `stage_1.ogg` .. `stage_6.ogg` (or `.mp3`) — Optional per-stage biome themes (override `stage`)
- `boss.ogg` / `boss.mp3` — Default boss theme
- `boss_1.ogg` .. `boss_6.ogg` (or `.mp3`) — Optional per-boss themes (override `boss`)
- `victory.ogg` / `victory.mp3` — Stage Clear fanfare

## Layered Foley SFX (`public/assets/audio/sfx/`)
Supported formats: `.ogg`, `.mp3`, `.wav`
- Weapons: `blaster`, `spread`, `laser`, `arc`, `enemy_fire`
- Combat: `hit`, `kill`, `boss_kill`, `parry`, `player_hit`, `player_downed`, `player_revived`
- Progression: `pickup`, `boss_phase`, `checkpoint`, `stage_complete`
