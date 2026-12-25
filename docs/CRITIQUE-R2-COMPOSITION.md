# Blind composition critique, round 2

score-1 corryvreckan, 2 cuillin, 3 rannoch, 4 coe, 5 cruachan, 6 lyon, 7 cairngorm, 8 nevis

I read all eight scores and script-checked every pitched rewrite below for bar length, D3–E5 range and clashes. Remaining flags are resolving suspensions. "I–VII" in score-8 is unlabelled; I assumed album order. Out-of-scale faults assume the engine plays notes as written, without snapping to the chord scale.

## 1. Verdicts (album order)
- **score-1, 80, A: 6.** Good lurching drums over a mixolydian pedal. The add9 arpeggio theme is pleasant and expected, and it plays wrong notes over Gm6.
- **score-5, 120, F#m: 7.5.** One upper structure (A C# E G#) recoloured by F#–F–D in the bass is the smartest harmony here. The theme uses silence, and hall-to-drive is real contrast. Three chords for the whole track is the limit.
- **score-6, 60, D: 6.** The repeated-note piano tune is memorable. The D–C–B–Bb–A bass is the stock lament.
- **score-2, 120, F: 5.5.** Best chord sequence for Mega Drive colour, under the weakest theme: one falling arpeggio in threes, restated.
- **score-3, 90, Em: 6.** Strong gaps in the tune, and A13/C# is a good turn. The "broken" drums are a backbeat.
- **score-7, 60, Bb lydian: 6.5.** Best timbral break: no drums, a detuned pad, whistle against slow theme. The peak barely moves harmonically.
- **score-4, 160, Gm: 8.5.** Best track. A long string line rubs against edits, D#5 over B7 aches, and the vanish on B7 earns its place.
- **score-8, 80→160, A: 5.5.** Right idea, miscounted climax.
- **Album arc: 6.5.** Keys are well planned, especially the tritone from Em to Bb. Drumless score-7 before drill is the best join. Two things flatten it:
  - A sounds in 33 of the 38 chords in tracks 1–7, plus a dedicated A voice in every track.
  - Snares land on steps 4 and 12 throughout most of 1, 2, 3 and 8.

## 2. Faults

**1. BLOCKER: the finale's replay does not line up (score-8).**
- `replay` is 15 chord bars. The theme, augmented by 2, is 16, so HOME arrives half a phrase out.
- As written, the theme also puts G#4 over Fmaj9, C#5 over Bbmaj7#11 and B4 over Gm9.
- Rewrite as 20 bars, which is 30 s at 160. Keep the home theme silent through the cameos, so it returns only when the harmony gets home:
```
bars 1-7   seven cameos   (home theme tacet)
bar  8     Esus4          (tacet)
bars 9-16  Amaj9 x2, Fmaj7#5#9 x2, Dmaj9 x2, Esus4 x2
           theme.call, augment 2
bars 17-20 Bbmaj7#11 x4   theme: A4 held; no drums in 19-20
run-out    A
```
- Score-7's chord falling a semitone to A gives a cadence the listener has already been taught. If augment also doubles chord bars, halve the counts.
- The answer also clashes over cameos in `main` and `later`. Replace bars 1 and 3:
```
'E4 . . A4 . . G4 . . . E4 . A4 . . .'
'D5 . . A4 . . E4 . . . A4 . . . D4 .'
```

**2. MAJOR: score-1's theme is wrong over its bridge.** F#4 and a held C#5 sit on Gm6, and G4 sits on Dmaj7. Both key sections use the bridge. Add bridge variants:
```
call bar 3:   'G4 . . Bb4 . . D5 . . . . . C5 . . .'
answer bar 2: 'D4 . . F#4 . . B4 . . . . . A4 . . .'
answer bar 3: 'G4 . . Bb4 . . D5 . . . C5 . . . Bb4 .'
answer bar 4: 'A4 . . . . . E4 . . . . . . . . .'
```

**3. MAJOR: peaks add level where they should add harmony.** This is the main source of "nothing has really changed". Scores 1 and 3 introduce a bridge, then drop it at the peak and return to the opening loop.
- score-1 peak: `chords: ['bridge','main']`, with the variants above.
- score-3 peak: `chords: ['bridge','main']`. The existing theme passes; G4 over D6 is a suspension.

**4. MAJOR: score-7's peak is nearly one chord.** 30 s is 7.5 bars: five of Bb and part of F#m, if the loop restarts at the peak. Use two bars per chord there (8 bars, 32 s), with this theme:
```
Bb   'E4 . . . . . . . . . . . . . . .'
     '. . . . . . . . D4 . . . . . . .'
F#m7 'A4 . . . . . . . . . . . . . . .'
     '. . . . . . . . C#5 . . . . . . .'
Gm   'D5 . . . . . . . . . . . . . . .'
     '. . . . . . . . Bb4 . . . . . . .'
A    'B4 . . . . . . . . . . . . . . .'
     '. . . . . . . . E5 . . . . . . .'
```
The Bb4 to B4 step is the event. The whistle must be recut to match:
```
'~ . . . E6 . . . . . . . . . . .'
'. . . . . . . . F6 . . . E6 . . .'
'G#6 . . . . . . . . . . . . . . .'
'. . . . . . . . C#6 . . . . . . .'
'Bb6 . . . . . . . . . . . . . . .'
'. . . . A6 . . . . . . . . . . .'
'C#7 . . . . . . . . . . . . . . .'
'. . . . . . . . B6 . . . . . . .'
```

**5. MAJOR: score-2's theme is an exercise.** It has 42 attacks, odd bars that all fall in threes, and no hook. This version has a stuttered call, a leap and a hole:
```
call   'A4 . ~ A4 . C5 . ~ E5 . . . . . D5 .'
       'C5 . A4 . ~ . G4 . . . . . ~ . E4 G4'
       'A4 . . . . . F4 . C#5 . . . . . C5 .'
       '~ . . . D5 . ~ D5 . E5 . . D5 . G4 .'
answer 'A4 . ~ A4 . C5 . ~ D5 . . . . . C5 .'
       'A4 . F4 . ~ . D4 . . . . . ~ . F4 G4'
       'A4 . . . . . F4 . C#5 . . . . . B4 .'
       '~ . . . A4 . ~ A4 . C#5 . . A4 . F4 .'
```
Bar 3 now opens on a held A4, which also gives the "stick" surprise on Dbmaj7#5 something to jam on.

**6. MAJOR: the finale borrows score-4's drums straight after score-4.** `cut1`, `cut2`, `cut3` and `cut5` have identical slices, `run` is nearly its acid bass, and the tempo is the same 160. The climax will sound like the previous track in major. Keep breaks for the cameos. Under HOME, play half-time so the tune is the large thing:
```
home1 kick  'X.........x..x..'
      snare '....-..-X......-'
      ride  'x..x..x..x..x.x.'
home2 kick  'X..x......x.....'
      snare '..-.....X..-.-..'
      ride  'x..x..x..x..x.x.'
```
Replace `run` with `push`.

**7. MAJOR: score-3's "broken" kit is not broken.** All four main patterns have the snare on 4 and 12. Replace two:
```
broken  kick 'x..x.....x....x.'  snare '....X..-..X....-'  hat 'x.xx.-x.x.-x.xx.'
broken2 kick 'x.....xx.....x..'  snare '..-.X....-...X..'  hat 'x-.x.xx-..x.x-x.'
```
Hold the square 4-and-12 backbeat for `wide` at the peak, where regularity becomes the shock.

**8. MINOR: score-6's descent is the expected one.** Split the last two bars. Bass Bb–Eb–A breaks the chromatic slide:
```
c('Ebmaj7#11', 1, 'Eb2 Bb2 G3 A3 D4', 'Eb2', 'G3 A3 D4', { scale: [3,5,7,9,10,0,2] }),
c('A7sus4', 1, 'A2 E3 G3 D4', 'A1', 'G3 D4 E4', { scale: [9,11,1,2,4,6,7] }),
answer bar 3:  'D4 . . D4 . . . . Bb3 . A3 . . . . .'
counter bar 3: '~ . . . . . . . . . A4 . D4 . . .'
```

## 3. Must not be lost
- score-4's string theme, the B7, the vanish, and the drum-free wander before the edits.
- score-5's fixed upper structure over a moving bass, and its near-empty bars.
- score-1's opening bar returning note for note in score-8, with score-1's G natural now G#. This is the album's best long-range idea; fault 1 currently buries it.
- score-6's drumless opening and the two-bar theme-only drop at its peak.
- score-7 having no kit, placed directly before 160.
- score-3's empty bars after each phrase.
- A as common tone in the chords. Consider muting the separate A voice in scores 2 and 3 so its return registers.

## What the scores can't show
- **Sound:** patch quality, mix, bass weight on small speakers, or whether the strings and choir turn fey. `glassEP`, `hollowOrgan` and `solidBass` recur across several tracks, so sameness of timbre is a real risk I can't judge.
- **Slices:** what the break sounds like, so drill programming is judged on rhythm only.
- **Player input:** how movement spaces theme notes. A slow player may never hear these phrases as phrases, which matters more than any single rewrite.
- **Engine behaviour:** pitch snapping, whether cameos swap in each track's own theme or drums, how the transitions and granular replay sound, and how the surprises land.
