# V3 contracts. Exact names. All ES modules, no deps, no build step. Math.random is banned in sim and world code.

## Files and owners (edit ONLY your files; ask in your report if you need a change elsewhere)
- PHYSICS: src/game/** , src/world/levels/*.js (pois/gate/physics/fieldNotes fields only), src/world/terrain.js (only if needed), src/text.js, src/main.js, tests/ for game+text+world+level design
- VOICES: src/audio/v3/worklets/** , src/audio/v3/voices/** , tests/v3-voices.test.js , tools/v3-voices.*
- SCORE: src/audio/v3/*.js , src/audio/v3/tracks/** , src/audio/index.js , tests/v3-score.test.js
- RENDER: src/render/** , index.html , render/look/palette tests
- HARNESS: tools/v3-render.mjs, tools/v3-shots.mjs, tools/v3-lib/**
Do not commit; the director commits. Do not run the old tools/render-audio.mjs (slow). 4 CPU cores are shared: at most 2 heavy processes at once.

## Player state (superset of the existing GameState.player; keep all existing fields meaningful)
x,y,vx,vy,speed,heading,elevation (ground height, m),vz,slope,cover,moving,still,resting,contourIndex,climb +
  z        height above ground in cells (0 = touching)      vzAir   vertical velocity, cells/s
  airborne bool      airTime  s in the current/last flight
  spin:{x,y,rate}    angular velocity: axis components in map plane (rad/s), rate = magnitude (rad/s)
  slip     0..1      how much the contact patch is sliding rather than rolling
  rot:[9]  row-major 3x3 rotation matrix of the stone, for the sprite
  grip     bool      radius  cells (0.55)
`running`=false always; `sliding` = slip > 0.35 on ground.

## Input: {x,y (−1..1), hop:bool (held), grip:bool, beat?:0..1 phase of the current beat or null}

## Events (existing contour, grid, cover, poi, resonance-end, chain, gate-open, level-complete, gate-near, bothy-near, bothy-guide stay) +
{type:'roll', deg:number}            every 45° of rolling (facet touches ground); carries {speed, cover, slip}
{type:'hop'}  {type:'air'}           leaves ground
{type:'land', impact:0..1, airTime, cover, onBeat:bool}
{type:'hit', kind:'crag'|'stone'|'cairn'|'trig'|'edge', impact:0..1, poiId?}
{type:'skim', n, speed}              {type:'sink'}  {type:'float'} (washed back ashore)
{type:'gesture', poi, kind, progress:0..1, n}    partial progress of a POI's gesture (e.g. each 45° of orbit)
poi event: {type:'poi', poi, full, quality, gesture, power:0..1, missing:['gesture'], hint?} power = how well/hard it was performed
state.gesture = null | {poiId, type, kind, progress, primed}   nearest active one, for HUD and audio pre-echo
state.form = number of chain types woken so far this level (monotonic)

## LevelDef additions
physics: { wind?:{x,y,gust}, whirl?:{x,y,r,strength}, magnet?:[{x,y,r,strength}], ice?:bool (DEEP/SHALLOW are rideable ice), current?:number (streams carry you), gravity?:number }
poi.condition is replaced by poi.gesture (string; default by type per ALBUM.md table) + optional poi.need overrides ({deg, speed, skips, air, dwell, hits, dropM}).

## Audio facade (src/audio/index.js): same as today: createAudio(ctx,{seed}) → {ctx, engine, setLevel, update(state), setMasterVolume, inspect, dispose, errors}
+ audio.clock() → {bpm, beat (float beats since start), phase 0..1, bar, section}   main.js feeds phase to sim input.beat and state to renderer as ui.clock
+ audio.log = [{t, kind, ...}] musical event log (section changes, POI pieces, chords), used by the harness.
No timers: schedule inside update() with 0.15 s lookahead. update() may be called every 16 ms (live) or 50 ms (offline).

## Voices (src/audio/v3/voices/index.js) — built on the existing engine (engine.channel, fx sends)
export async function loadV3Worklets(ctx)                      // idempotent
export class FM   { constructor(engine, channel, {voices=8})    // YM2612-style 4-op worklet: 8 algorithms, op1 feedback, per-op {mul,det,tl,ar,dr,sl,sr,rr}, LFO, optional 9-bit 'ladder' crunch
  .note(patch, midi, t, dur, vel, {glideFrom?, detune?, pan?}) .cc({bright, crunch, lfo}, t) .allOff(t) }
export class PSG  { constructor(engine, channel) .tone(ch 0..2, midi, t, dur, vel, {env, vib, duty}) .noise(t, dur, vel, {mode:'white'|'periodic', rate}) }
export class Breaks { constructor(engine, channel, {seed, bpm, kit:'dusty'|'electro'|'drill'|'gabbro'})  // synthesised break, baked to low-rate 8-bit, 16 slices per 2 bars
  .slice(i, t, vel, {rate, reverse, dur, retrig:{n, div, curve, pitch}, pan}) .hit('kick'|'snare'|'ghost'|'hat'|'open'|'ride'|'rim'|'tom'|'crash', t, vel, opts) }
export class Acid { constructor(engine, channel) .note(midi, t, dur, vel, {accent, slide}) .set({cutoff, res, env, drive}, t) }   // continuous osc → 4-pole ladder worklet
export class Stylus { constructor(engine, channels{harm, ground}) .setHarmony(midis[], t, glide) .setMaterial(coverCode, t)
  .drive({rate, pos, dir, slip, level, air}, t)  // called every update; rate = grains/s from spin; pos 0..1 from elevation; fuses to chord-quantised pitch above ~28/s
  .freeze(on,t) }
export class Strings { constructor(engine, channel) .chord(midis[], t, dur, vel, {bright, attack}) }   // detuned, lo-fi, slightly pitch-unstable ensemble
export class Keys { constructor(engine, channel) .note(midi,t,dur,vel) }  // prepared FM piano: hammer/key noise, per-note fixed random detune, damper thunk
export class Tape { constructor(engine) .set({hiss, crackle, wow}, t) .lift(t) }  // bed; lift = needle-lift end
export const PATCHES = { ...named FM patches: warmPad, glassEP, hollowOrgan, slapBass, solidBass, metalPluck, brass, bell(dark), growl, choir ... }

# Round 2 additions
## THE RECORD (the ending of every track)
The route you roll is cut into the sheet for good. On level-complete the game does not show a card: it plays the record.
- src/game/record.js (PHYSICS): `class Recorder` samples the run at 10 Hz: {t,x,y,z,elev,speed,spin,slip,cover,vz,form} + marks [{t,x,y,kind,type,power}] (poi full, big lands, skims, hits, gate).
  `playback(rec, seconds)` → object with `.at(u)` → {x,y,z,elev,speed,spin,slip,cover,vz,rot,heading,form,marksPassed:[...]}; time-warped so it takes `seconds` (default 14), eased start and finish.
- progress.routes[levelId] = compact polyline (≤ 300 points, ints, plus marks). Persisted. Old saves tolerated.
- main.js: ui.screen='record' after level-complete: each frame ui.record={u, seconds, sample, rec}; GameState passed to audio gets `playback:{u,seconds,sample,marksPassed}` and events=[]. ENTER/hop skips. Then the complete screen.
- AUDIO: during playback the Stylus is driven by the sample (the whole journey heard in 14 s, granular, over the run-out section, with each mark re-triggering its POI's hit in key and time), ending with the metric modulation into the next track's tempo and its opening chord. After VIII: all eight routes in sequence (28 s), then the held A, the needle lift, silence.
- RENDER: draws the sheet whole, the stone racing its groove, contours igniting as it passes, marks flaring; then the sheet sits as a finished record. select screen shows each finished sheet's groove on its thumbnail. After VIII: all eight sheets laid out, played one after another.
## Ground instruments (sim events so there is something to feel every 4-6 s)
{type:'cross', what:'burn'|'path'|'railway'|'wall'|'woodedge'|'shore'|'gully'|'crest', dir, speed, power}  debounced; walls (Lyon) and crests can pop the stone up.
{type:'zone', id, name}  on entering a level zone.
## Lasting consequence of each woken POI (state.awake:[{poiId,type,t}])
RENDER gives each type its own lasting change to the map around it (no more universal ring + tick): trig: sight-lines to the other trigs/summits; cairn: scattered stones stay; lochan: mirror-calm with the sky's colours; waterfall: its burn runs bright all the way down; bothy: a lit window and warm paper around it; stone: contours within ~30 cells straighten into rings around it; crag: a torn, misregistered strip of sheet; summit: the whole hill's contours glow by height.

# Round 3 additions: hearing the climax
Problem: the gate opened with the last chain POI, so the last key section was skipped and peaks ran 3-30 s.
- GATE OPENING (PHYSICS): waking the last chain POI starts the opening; it does not finish it. state.gate = {phase:'shut'|'opening'|'open', p:0..1, opensAt}. Opening lasts the smallest whole number of 4-bar phrases at the level's bpm that is >= 14 s (cap 20 s; at 60 bpm use one 16 s phrase). Event 'gate-opening' at the start, the existing gate-open event at the end. The gate cell stays a wall until open. Consequence for play: this is the run toward the gate, never a wait standing still, so the autopilot and level layout should rarely arrive before it opens.
- FORM (SCORE): 'opening' plays the last key section, rising, with the noise riser timed to opensAt. Open = the peak, on the downbeat.
- THE RECORD (SCORE + PHYSICS): crossing the gate no longer starts the run-out. The record plays over the PEAK. Playback seconds = max(14, whatever completes 8 bars of peak heard in total), cap 28, in whole bars; PHYSICS asks audio for it via audio.recordSeconds(state) with 14 as fallback. The run-out comes in its last 4 bars or the next screen. Skipping still works at any time.
- RENDER: 'opening' shows contours igniting outward from the last POI toward the gate, arriving when p = 1.

# Round 4: landmarks are places, and three glens break the rule
From a blind critique: "Landmarks are map pins... you touch an icon; you never enter a place" and "every level is the same errand".

## Structures (PHYSICS builds the ground, RENDER draws it, SCORE plays it)
Every chain POI, and as many optional ones as fit, becomes a structure 16-30 cells across (64-120 px), carved into world.height/cover/colliders at build time. The stone rolls INTO it. Each has parts, and each part is a note or a hit.
world.structures = [{poiId, type, form, x, y, r, heading, parts:[{id, kind:'stone'|'wall'|'step'|'islet'|'lip'|'bank'|'door', x, y, r|x2,y2, z, note}]}]   note = index into the track's scale, low to high along the line of play.
Event {type:'part', poiId, structure:type, part:id, kind, note, power, n}   n = how many different parts hit this visit. state.structures[poiId] = {hits:[ids in order], broken:[ids], done}.
Hits stay hit: broken or moved parts stay that way, are saved, and show on the map and the record.
- trig      a banked bowl round the pillar, like a velodrome: swing up the banking, thrown out of the gap at the lip.
- cairn     a field of 6-9 cairns set like skittles: go through them; each one that falls is a pitch and stays down.
- lochan    islets and tuned rings in a line: each skip rings one.
- waterfall a stepped flume 20+ cells long: every step a note, the lip a real launch.
- bothy     a roofless walled room with a door: rolling in slows time and the walls knock; roof drawn only while you are outside.
- stone     a circle of 8-12 stones: ricochet inside it. The order you hit them becomes a loop that keeps playing for the rest of the track.
- crag      a narrow gully with two rock walls, played by bouncing side to side downhill.
- summit    a cut ramp off the top into the longest fall line on the sheet.
One form per glen found nowhere else (replaces one chain or optional POI's standard form):
corryvreckan the whirlpool: a spiral you ride inwards and are flung out of · cruachan the dam: a spillway into a turbine drum · lyon the Fortingall yew: a split hollow trunk, in one side and out the other · cuillin the Pinnacle: a narrow fin ridden along its edge · rannoch the viaduct: its arches ring as you pass under · cairngorm the wind scoop: a snow bowl that lifts you · coe the Devil's Staircase: tight banked switchbacks · nevis the wire at Steall: a sagging line across the gorge.
The old gesture still counts as a way to wake a POI; the structure should make it happen naturally. The approach stays open from several sides.

## Three glens break the errand
- CUILLIN: THE MAP LIES. The rock is magnetic. Near it the arrows, grid references and printed contours drift from the truth, by up to 40 degrees and a few cells, and settle when a chain POI wakes. Real slope and the stone's behaviour are always honest; the player learns to trust the feel and the sound.
- RANNOCH: BY EAR. Night, and no key box, arrows or landmark names. Each sleeping POI sends its own motif, panned and louder as you approach, and the stone's lamp leans toward the nearest. Names print once found. Fallback: the map screen shows a rough circle after 60 s without progress.
- CAIRNGORM: THE BLANK SHEET. Whiteout. The sheet starts empty and prints itself where the stone rolls. No chain: the three "keys" are 15%, 30% and 45% of the sheet's height bands surveyed (rolling along or across contours counts), so sections still advance. Structures are optional and print large areas at once.
state.rule = 'normal'|'lies'|'ear'|'blank', state.survey = 0..1 (blank only), and chainProgress stays valid for all four so audio form logic is unchanged.

## Climbs
Longest unavoidable spell under 5 cells/s: 6 s, on every track. Median speed 5.5+ on every track (coe was 3.7 in one telemetry run). While climbing, height itself plays: event {type:'climb', band, dir, grade} at each index contour and a continuous state.climb 0..1 that builds tension and releases at a crest.

# Round 5: the one-off place is the way out
From the third blind critique: "players learn that the unusual thing is optional and the stock thing counts."

## The last key (PHYSICS)
- In every glen except Cairngorm, the one-off form is the final chain key. It sleeps, visibly, until the others are awake, then stirs (event {type:'form-stirs', poiId}) and calls the player. Waking it starts the opening. Replace an existing chain key where the chain would otherwise get longer than it is now.
- It must be reachable by the straight-line bearing test (12/32 failures at most) and sit so that the gate is a natural run-out from it. Each one's own motion throws the stone toward the gate.
- Before it stirs it can still be played; it just doesn't count yet.
- Cairngorm keeps the survey. Its wind scoop prints a large area and is placed on the natural route between the second and third marks.

## Rolling (PHYSICS)
- Climbing: no kicks. Beat help becomes continuous torque that swells with the beat; the speed trace must not saw. Run-up speed is the main way over steep ground.
- Hop: keeps horizontal speed as it is, never raises it. Extra speed comes only from a slope or a lip.
- Crags: deflect along the wall, no push into a contact, and never more than 3 wall hits in 5 s without a way out. This includes the pocket at the south foot of the Pinnacle.
- Flat ground: shallow bowls, bog drag, wind lanes. No stretch over 6 s at near-constant speed.

## Seeing it (RENDER)
- The stone is never hidden: anything in front of it is cut away or dithered, its outline is drawn on top, and particles stay off its silhouette.
- Structures vary by site: plan, number of parts, state of ruin, material. No two of a type look the same.
- High ground: mute texture and minor contours within 12 cells of the stone; thin the rain over structures; rainbow contours pass under structures.
- The gesture prompt is a small moving diagram with its Scots word.
