# Blind look and play critique, round 3

M corryvreckan, K cruachan, X lyon, D cuillin, T rannoch, G cairngorm, Q coe, B nevis

I viewed all 8 contact sheets and 29 individual frames, and scripted all 8 telemetry runs (3,613 samples). I matched runs to levels by start position and height.

## 1. Scores

- **Art direction: 8.** A national survey map as a playable console surface, with dither, rainbow contour cycling and dusk repainting the sheet. It is held back by noise at altitude.
- **Legibility of play: 5.** The stone, its route and the slope compete with equally loud line work.
- **Distinctness between levels: 6.** Palettes and three rule changes separate them; repeated structures pull them together.
- **Physical rolling object: 6.** Gravity reads clearly and speed carries over. Climbing and hopping feel motorised.
- **Landmark design: 6.** Large, playable and chunky, but mostly one stock set.
- **UI: 6.** Handsome map furniture, with too many small systems in private vocabulary.
- **Surprise and authorship: 7.** The blank sheet, the lying map and the record replay are real ideas. The quest chain is conventional.
- **Fidelity to references: 7.** Mega Drive: strong. Arcangel: present in the map-as-found-object. Aphex Twin: unjudgeable without sound.

## 2. Ten problems, in priority order

**1. The best structures are decoration. MAJOR.**
- Evidence: `M/01-start` opens beside a whirlpool, but `M/10-map` asks for "ony lochan + ony cairn". `K/10-gesture-summit` shows a dam and turbine, but the key is Tap + Linn. In `X/01-start` the yew hall is the first thing seen, and the key ignores it. Run-17 enters a structure at 4.5s, where the yew stands, and triggers no parts.
- Why: players learn that the unusual thing is optional and the stock thing counts. This is the "too expected" complaint.
- Fix: make each level's unique structure the compulsory final key, with its own rule of motion.

**2. Stock landmarks repeat almost unchanged. MAJOR.**
- Evidence: the same lily-pad lochan is in `M/08`, `Q/01`, `D/14`, `G/16` and `T/07`. The same ribbed chute is in `B/07`, `K/12` and `X/06`. The same stone ring is in `M/01`, `G/14`, `T/13`, `Q/14` and `X/10`.
- Why: by level four the player recognises an icon and stops exploring a place.
- Fix: vary plan, scale and number of parts by site: a broken ring, a two-storey chute, a lochan with one pad.

**3. The stone disappears at moments of contact. MAJOR.**
- Evidence: in `Q/05-t15s` it is almost wholly hidden in the crag. `Q/14-gesture-stone` buries it behind two pillars and effects. In `M/12-gesture-cairn` red debris covers it.
- Why: the player loses the object exactly when timing and sound matter.
- Fix: cut away or dither any wall in front of the stone, draw its outline on top, and keep particles off its silhouette.

**4. Climbing is a pulsed motor. MAJOR.**
- Evidence: 285 "surge" events, 252 of them uphill, averaging +1.9 cells/s within a quarter second and typically about 0.75s apart. Run-45 jumps 1.0→5.2 at 20.75s while rising. Run-52 climbs from about 300m to 1,334m between 57s and 77s, sawing between roughly 2 and 6.
- Why: this reads as repeated shoves. Hills stop being something you need momentum to beat.
- Fix: replace surges with continuous torque, and make run-up speed the main way over steep ground.

**5. Hops manufacture speed. MAJOR.**
- Evidence: 113 hops. The 33 taken from below 7 cells/s average 5.9 before and 8.4 after; 54 of 113 register between 7.8 and 8.6.
- Why: a jump that tops you up to a set speed becomes the best way to travel and erases weight.
- Fix: conserve horizontal speed, and let boost come only from a slope or lip.

**6. Crags can trap you. MAJOR.**
- Evidence: run-24, 88.75–96.75s: 12 crag hits in 8 seconds, mostly below 2 cells/s, with repeated surges back into the wall. The bot may be exaggerating this.
- Why: it is humiliating after a strong 16 cells/s descent.
- Fix: deflect along the wall, suppress the surge into contact, and add a guaranteed roll-out line.

**7. Flat travel goes dead. MAJOR.**
- Evidence: run-31 holds near-constant speed for 12.5s from 2.0s and 9.5s from 67s; its first non-terrain event comes at 14.75s. Median speed across all runs is 6.4 cells/s, or 15 seconds per screen width. Run-52 has 22 seconds of climbing with only terrain events.
- Why: the opening of a night level needs tension. This is commuting.
- Fix: add shallow bowls, wind lanes and bog drag to flat ground, and put a first call within five seconds.

**8. High ground dissolves into noise. MAJOR.**
- Evidence: in `Q/10-gesture-trig`, `D/10-partial` and `B/13-gesture-summit`, snow dither, scree, contours, rain and labels sit at similar contrast. In `Q/16-gate-open` rainbow contours cross two structures.
- Why: slope is the game's main information, and it vanishes where slopes matter most.
- Fix: mute texture and minor contours within about 12 cells of the stone, and thin the rain over structures.

**9. Too much private language at once. MINOR.**
- Evidence: `B/10-map` lists eight types with second names (Meith, Glisk, Sough, Dirl). Prompts say "Dunt", "Roon", "Chap" and "Skite", with an unexplained slider (`D/10-partial`). The rings round the legend icons collide.
- Why: the Scots gives the game its voice. The unexplained mechanics beneath it cost comprehension.
- Fix: keep the Scots, show each verb as an animated motion diagram, and drop the second names until they are earned.

**10. The finale loses momentum. MINOR.**
- Evidence: run-52 reaches the gate at 15.6 cells/s, is flagged early, then drifts for nearly four seconds. Run-3 waits 2.5s. All eight completion cards share one template, and `B/19-complete` ends the album with a line of text.
- Why: the exit should be the drop.
- Fix: open the gate on approach, let speed carry through it, and give the last level an ending without a card.

No BLOCKERs: every filmed run completed.

## 3. Must not be lost

1. The map as a physical, printed, repainted world, especially the misregistered blank sheet in `G/01-start` and `G/14-skim`.
2. The record: your route cut as a groove and replayed (`D/18-record-late`), then all eight sides together (`B/18-record-late`).
3. Waking a place: the ring that redraws contours in its own colour (`D/14-wake`, `B/07-wake`), plus dusk advancing across the sheet (`Q/13-skim`, `X/13-wake`).

## 4. Shortlist?

Longlist yes, shortlist not yet. The visual idea is strong enough. The structure is still "visit these icons, open the exit".

**The deciding change:** build every level's key around its one unrepeatable structure, so the whirlpool, the dam and the yew each change how you roll and what you hear. Fix the hidden stone alongside it.

## What this evidence can't show

- **Sound.** There is no audio, so I can't judge whether events are musical, coherent or interesting. That is half the commission.
- **Feel.** Input response, camera motion, rotation in motion and frame rate are invisible in stills and quarter-second samples.
- **Human play.** Surge and hop frequency partly reflect the bot's choices. The size of each speed change is the game's.
- **Optional content.** The bot skipped much of it, so unvisited structures may be richer than they look.
- **The finale.** "Uncut" panels come from the fresh saves, so I haven't seen the completed album screen.
