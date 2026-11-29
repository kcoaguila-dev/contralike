# itch.io Demo Release Checklist

Build: `npm run build:itch` → produces `dist-itch/contralike-demo-itch.zip`
(demo mode: Stages 1–2 only, relative `./` base so assets resolve inside
itch.io's iframe CDN; `index.html` sits at the zip root).

## itch.io project settings

- Kind of project: **HTML**
- Upload the zip and tick **"This file will be played in the browser"**
- Embed size: **1280 × 720** recommended (the game stage is 960×540 and
  scales to fit; 960×540 also works)
- **Fullscreen button: ON** (required for comfortable TV/desktop play)
- **Mobile friendly: OFF** (keyboard/gamepad game; touch is not supported)
- **SharedArrayBuffer support: OFF** (not needed)

## Notes for players (suggested page copy)

- Gamepad fully supported (PlayStation / Xbox / Switch layouts detected
  automatically; remappable in the pause menu). Best experienced with a
  controller on a TV or desktop browser.
- This demo contains Stages 1–2 and a 2-Boss demo rush. The full game
  (Stages 3–6: Sub-Zero Relay, Slag Foundry, Neon Spire Ascent, Aegis
  Core) is free on GitHub Pages — link the live build here.

## Before publishing

- Play the uploaded build once through Stage 2 in the itch iframe:
  title shows the DEMO badge, Stages 3–6 are locked in the selector,
  Stage 2 clear shows the DEMO COMPLETE teaser, and the gamepad menu
  navigation skips locked cards.
