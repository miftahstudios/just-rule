# Just Rule

A free, turn-based strategy game from Miftah Studios. Rule one of six houses, keep your people loyal and fed, and unite a valley of 14 provinces. One turn is one season.

**Play:** https://miftahstudios.github.io/just-rule/

- **Arcade valley:** 8 years. Hold the most provinces at the end.
- **Long reign:** no time limit. Unite all 14.
- No luck: battles are decided by strength, and the forecast shows the result first.
- No ads, accounts, purchases or trackers. Saves stay on the player's device.

## Code

Plain ES modules, no build step. Serve the folder and open `index.html`.

- `data/balance.js`: every tunable number (economy, battle, goodwill, modes, score)
- `data/houses.js`: the six houses, the player's starting extras and difficulty labels
- `src/state.js`: rules and scoring (no DOM, no randomness)
- `src/ai.js`: the computer houses
- `src/render.js`, `src/input.js`, `src/main.js`: screen, controls and game flow
- `sw.js`: offline play. Raise the version when files change.

## Checks

`node tools/balance.mjs` plays every house in three styles and both modes. It fails if a house can never win, if careful play is knocked out in the first 3 years, or if a difficulty label no longer matches. Run it after changing any number in `data/`.

Saves: version 2. Version 1 saves load as a Long reign.
