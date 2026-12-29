# The rack: beds and the tracks over them

A glen can have two musics. The first score (`src/audio/v3`, docs/ALBUM.md) is complete and untouched. The rack (`src/audio/rack`) plays
a **bed**, patched on the desk, with a **track** over it. So far: Corryvreckan. The pause sheet switches between them
(`MUSIC: NEW` / `MUSIC: AULD`), as does `?music=old`; every glen without a bed plays the first score.

| Part | Where |
|---|---|
| The bed: cables and knobs as saved on the desk | `src/audio/rack/beds/<glen>.js` |
| The track: chords, tune, kits, scenes and their order | `src/audio/rack/tracks/<glen>.js` |
| How it is played: stages, edits, what the stone does | `src/audio/rack/performer.js` |
| The voices and rooms | `src/audio/rack/voices.js` |
| The bed's modules, the same code the desk runs | `desk/rack.js` |
| Its recording | `assets/sounds/<glen>.wav`, **not in the repository** (rights unknown); without it the choir and cries are silent |

## A new glen
1. Copy the saved patch into `beds/<glen>.js` and put its recording in `assets/sounds/`.
2. Write `tracks/<glen>.js` out of what the bed holds: its pitch, its recording's steady notes and its rhythm. Keep the glen's tempo (`LEVEL_BPM`).
3. Add it to `glens.js`; `tests/rack.test.js` then covers it.

## Checking (none of this replaces listening)
`node tools/rack/run.mjs` records a run, `render.mjs` renders it (`--solo bed,kit`), `look.py` pictures it, `live.mjs` plays it in a browser.
