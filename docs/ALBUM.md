# CONTOURS: album direction (v3, the rolling stone)

This document wins over DESIGN.md, SONIC.md and AUDIO-STAGE.md wherever they disagree.

## The idea
**The map is a record. The contours are its grooves. You are the needle.**
The Cailleach strides over the Highlands and stones fall from the creel on her back. You are one of them: a gabbro
boulder with mass, spin and momentum. You roll. Rolling scrubs sound out of the land, granularly. Eight glens, one album.

Reference points: Aphex Twin (SAW 85-92, SAW II, RDJ Album, Drukqs), Cory Arcangel (the console as a found instrument, its
limits left showing), early Mega Drive (YM2612 four-operator FM, PSG squares, crunchy 8-bit DAC drums, palette cycling).
Never pastiche or quotation of a real tune. All material is original.

Design rules: edge and texture throughout; percussion present wherever the track allows;
noise as a lead element that swells and falls away; NOTHING FEY (no twinkling high plucks); low end mono; one real arc per
track; decay as a process. Highland material is structure only, never pipes / fiddle / folk timbre.

## What was wrong before
The old score was parameter mapping over random patterns: nothing was composed, so nothing was memorable and rewrites
sounded alike. v3 has WRITTEN music (chords, themes, basslines, breaks) which the player performs, arranges and breaks.
Chance varies written material; it does not replace it. Random must differ per run (session seed).

## How the tracks interrelate
1. **The common tone.** Every track contains A. Its meaning changes, and that is the album's harmonic story.
2. **Tempo ratios.** Every tempo relates to its neighbour by a simple ratio, so each gate is a metric modulation.
3. **Timbre arc.** Warm FM + tape (I) → machine (II) → colder, sparser (III) → metal and light (IV) → sparse and far off (V)
   → pure granular white-out (VI) → violence (VII) → everything, then one note (VIII).
4. **The Contour Motif** (scale degrees 0 2 4 1 3) is in every theme. Completed tracks return as ghosts in later ones.

| # | Track | Key | A is | BPM | Idiom | Physics twist |
|---|---|---|---|---|---|---|
| I | Corryvreckan | A mixolydian | root | 80 | warm, wobbling FM pads, slow swung breakbeat, tape hiss | the whirlpool pulls you into orbit |
| II | Cruachan | F# minor | minor 3rd | 120 | hypnotic machine techno; hollow mountain, turbine pump | dam spillway: long fast chutes |
| III | Glen Lyon | D, suspended | 5th | 60 | prepared FM piano, hammer noise, detuned pairs, frozen grains | frozen river: ice, halfpipe glen walls |
| IV | The Cuillin | F lydian | MAJOR 3rd | 120 | bright metallic FM funk, clipped gabbro percussion | the rock is magnetic and the map lies near it (arrows, grid refs, contours drift and the pitch with them); slope and stone stay honest |
| V | Rannoch | E aeolian | 4th | 90 | sparse broken electro, rail ticks, PSG echoes far off | iced lochans; vast momentum runs |
| VI | Cairngorm | Bb lydian | major 7th | 60, no kit | beatless granular white-out, sub, ghost chords | wind shoves the stone |
| VII | Glen Coe | G minor | 9th | 160 | drill breaks against slow, lyrical strings; acid bass | steep walls, big air |
| VIII | Ben Nevis | A major | root, home | 80 → 160 | all of it, then one held A, then the needle lifts | thaw: rivers carry you |

Modulations: 80→120 (3:2), 120→60 (half), 60→120 (double), 120→90 (3:4), 90→60 (2:3), 60→160 (8:3), 160→80 (half), 80→160 (double).

### Seeds (elaborate, don't discard). One bar per chord unless noted, loops of 4 or 8 bars
- I: Aadd9 | G/A | D/A | Em9/A. Theme (16ths, '.'=rest/hold): `A4 . . C#5 . . E5 . . . B4 . D5 . . .` answered lower.
- II: F#m9 (2 bars) | Dmaj7 | C#m7. Bass on F#1 offbeats. Sequence `F#3 A3 C#4 G#3 B3` in 5 against 4.
- III: Dsus2 | Gmaj7 | D/F# | Asus4, two bars each. Theme `D4 . F#4 . A4 . . E4 . . G4 . . . . .`, the F# rare and precious.
- IV: Fmaj7 | G/F | Em7 | Am9. Theme `F4 . A4 C5 . . G4 . Bn4 . . A4 . . . .` syncopated; A held at phrase end is the album's first true major-third arrival.
- V: Em(add9) (2) | Cmaj7 | Am9 | Bm7 ... Theme falls: `B4 . . . G4 . . . D4 . . . F#4 . . A4`.
- VI: Bbmaj7#11 (4 bars) | Fmaj9/A (4) | Gm9 (4) | Bbmaj7#11 (4). Only fragments of `Bb D F C Eb`-shaped motif survive (use E natural, lydian).
- VII: Gm9 | Ebmaj7#11 | Cm6 | D7sus4, 2 bars each at 160 so strings feel like 80. Theme (long notes) `G4 — Bb4 — D5 — A4 — C5`. Acid 303-like bass in 16ths.
- VIII: Amaj9 | F#m9 | Dmaj9 | Esus4, then each earlier track's opening chord as a passing cameo. End: unison A, all octaves, decays, hiss, needle lift, silence.

## Track form (all tracks)
`wander → key 1 → key 2 → … → gate open → run-out`. Each gate-chain POI woken adds its instrument PERMANENTLY to the arrangement and
moves the form on one section, so the track builds because of what you did. Gate open = the peak section. Crossing = run-out + metric
modulation. Sections change only on 4-bar lines (gestures sound instantly, their consequence lands on the next bar).
Wander must already be good music: at least chords + texture + a pulse or its deliberate absence. No dead air, no lone drone.

## Rolling = granular
The **stylus**: a grain engine reading a per-chord harmonic buffer AND a per-ground material buffer (gravel, heather, water, ice, snow,
gabbro, peat, wood). Playhead = elevation (contour = groove position), so the same hill sounds the same way twice. Up = reversed,
down = forward, still = frozen. Grain rate = spin rate: slow rolling gives single clicks; fast rolling makes the grains fuse into a pitched
buzz whose pitch is quantised to the chord. That fusion is the signature sound of the game.

## Gestures: every POI is a different physical instrument
| Type | Gesture | Physics | Music |
|---|---|---|---|
| trig | `orbit` | circle the pillar, 360° in total, within 7 cells | winds up the arpeggiator, a note each 45° ; completed = arp joins |
| cairn | `strike` | hit it at ≥ 7 cells/s | stones scatter: break slices, one per stone; the kit joins |
| lochan | `skim` | hit the water fast and shallow, ≥ 2 skips (iced: cross it) | each skip a delayed note, rising; granular freeze |
| waterfall | `fall` | come over the lip, ≥ 0.45 s of air near it | pitch cascade the length of the fall |
| bothy | `bide` | come to rest within 3 cells for 2 s | everything ducks to the melody alone, close and warm; saves; a note |
| stone | `ring` | bump it 3 times inside 12 s, it knocks you back | sub gong tuned to the root; each hit deeper |
| crag | `ricochet` | rebound off the rock face at ≥ 6 cells/s | drill edit: retrigs that speed up until they become a tone |
| summit | `drop` | touch the top (riser starts), then lose 120 m inside 14 s | the drop. Literally |

A miss still sounds: a dull version of the same instrument plus a hint. Resonance lasts 150 s or more of STILLNESS (per glen: over four times the longest leg) but drains at quarter rate when
rolling fast (motion sustains sound). Waking one key renews the others. When the time does run out only the key woken longest ago
dozes off (the rest start afresh), and the last one awake stays awake.

## Controls
Arrows / WASD / stick: lean (torque). **Space**: hop (tap), hold longer = higher, up to 0.35 s. **Shift**: grip — low gear: brakes, crawls up any
slope at ~2.2 cells/s; at rest, holding it passes time. A hop landing on the beat gives a small speed kick and an accent.
