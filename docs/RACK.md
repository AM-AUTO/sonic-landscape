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

## The opening, the odd events and the slingshot

- **Opening (`bare`)**: `murk`, `stir`, `creep` come up from almost nothing in half a minute (`rouse`, 0..1: level, low-pass and drift; pushes and speed bring it on), stop dead, and land on `blow`. Then `maw`, `hole`, `haul`, `far`. Three layers belong to it: `maul` (the bed folded and hauled up by each blow), `iron` (a 21-step pattern of struck metal) and `beast` (two low tones a semitone apart).
- **Odd events** (`goWrong`): after the first key place wakes, every few bars one of `stop back drag void fall bits run swarm` happens. The last four are not repeated. A hard landing brings the next one forward.
- **Slingshot**: `land.pull` (0..1) holds the last moment and winds it in halves down to one turn of the chord's lowest note. The `sling` event lets it off.
- `node tools/rack/run.mjs out.json 0 sling` records a run played with shots only.
- **Places** (`part`): water, struck stone, cairn, bothy, waterfall, crag and summit each have a sound; `track.places` names a glen's one-off. Leave a place with three or more parts struck and that phrase loops on the beat (`leave`, two at most). Waking a place that is no key sets off its own odd event (`DOES`).

## What the stone does to the sound
- **Drawing back** leaves the music alone for `WIND.after` seconds, then winds it up over `WIND.over` (`performer.js`). A quick push is clean.
- **Powers** (`src/game/loose.js`, `src/audio/power.js`): iron, glass, hollow and thunder stones lie about every glen. Each changes how the
  stone rolls and puts the whole mix through its own treatment; the same class serves the rack and the first score.
- **Breaking**: cairns and dykes go at a touch, house walls and crags take a hard blow or several, standing stones, pillars and the
  one-offs only once their place has been played. What is broken stays broken.
- **Owls** (`src/audio/owls.js`): one bird to a glen over either music, tuned to the chord. The recordings are not in the repository
  (`assets/sounds/` is ignored); without them the layer is silent.

## The colour of each glen
`src/render/lights.js` DYES: one colour of its own per glen, worn by one thing there. Red belongs to what is happening now, in all of them.
