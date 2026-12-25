# Blind composition critique, round 1

Letters: A coe, B corryvreckan, C nevis, D lyon, E cuillin, F cairngorm, G cruachan, H rannoch

**Why "nothing has changed"**
1. Seven of eight calls open by climbing the tonic triad 1-3-5 (B and C share A-C#-E). Only H doesn't.
2. All eight tracks fade in, peak last and fade out. Voices are fixed per track, so sections only get louder, brighter and busier. Swap the theme `voice` once per track.
3. B, D, G and H withhold the full theme until the peak. Play it by key2.

**Scores (album order)**
- **B 6**: Good pedal harmony, no groove. Every break slice sits on an even 16th, which swing presumably never moves.
- **G 5**: The answer is the call transposed down a fourth. Stock offbeat bass.
- **D 6**: Pretty new-age piano, closest to fey.
- **H 7**: Best theme: falling, spacious, odd. Ordinary i-VI-iv-v harmony.
- **F 4**: Triads at half speed. Beatless without unease.
- **A 5**: Right concept, no tune. Not drill: jungle with end-of-bar rolls, and `plain` is a rock beat.
- **E 5**: IV-V-iii-vi is the stock J-pop/game progression. Good slap bass, no hook.
- **C 6**: The cameo chords are the album's best idea, but home is I-vi-IV-V. Drums, bass and comps are pasted from other tracks.

**Album arc: 5/10.** The keys work, and F into A (60→160, Bb→Gm) is the best cut. D-H-F (60/90/60) sags, and E after A deflates the climax. Reorder to **B G D E H F A C**. Keep C's cameo array as it is: F→E→A cadences better.

**REWRITES**

Script-checked for length, range and theme-against-chord clashes; not auditioned.
- Borrowed roots fall outside the track scales. If bass or arp degrees read `scale`, use only 1 and 8 there, or override per chord.
- Mute the old counters in A, E and F.
- Drop the `bridge` chords in D, E and G; they clash with the new material.

**A.** Top A never moves while Gm→B7→Cm6 slides beneath. 3+2+2+1 bars.
```
c('Gm9', 3, 'G2 D3 Bb3 F4 A4', 'G1', 'Bb3 D4 F4 A4'),
c('B7', 2, 'B2 F#3 A3 D#4 A4', 'B1', 'D#4 F#4 A4'),
c('Cm6', 2, 'C3 G3 A3 Eb4 A4', 'C2', 'Eb4 G4 A4'),
c('D7sus4b9', 1, 'D3 G3 C4 Eb4 A4', 'D2', 'C4 Eb4 G4'),
call: [
'A4 . . . . . . . . . . . Bb4 . . .',
'F4 . . . . . . . . . . . . . . .',
'. . . . D5 . . . . . . . C5 . . .',
'D#5 . . . . . . . . . . . . . . .'],
answer: [
'. . . . C#5 . . . A4 . . . F#4 . . .',
'G4 . . . . . . . . . . . Eb5 . . .',
'D5 . . . . . . . C5 . . . A4 . . .',
'G4 . . . . . . . A4 . . . . . . .'],
drill1: { slices: '0 . 1 6v 2*3 . . 5 . 5 2^-3 . 14*6 . 6 .' },
drill2: { slices: '10*2 10*3 10*4 10*6 . . 0 . 8 . 2 2v . 5 6*8 .' },
drill3: { slices: '0 . . 2 . . 5 . . 6r . . . . 2^7*8 2^5*6' },
drill4: { slices: '2^12*8 2^9*6 2^5*4 2*3 0 . 5v 2 . 8*3 . 10 . 3v 3*2 3r' },
```
Drop `plain`. Play two straight cuts, then one drill bar.
**Surprise:** on one B7 at the peak, drums and bass vanish for two bars. Strings alone, then `drill4`.

**E.** A falling-thirds cell answered by a two-note knock. Scale becomes `[5,7,9,10,0,2,4]`.
```
c('Fmaj9', 2, 'F2 C3 E3 G3 A3', 'F1', 'A3 C4 E4 G4'),
c('Dbmaj7#5', 1, 'Db3 F3 A3 C4 F4', 'Db2', 'F3 A3 C4 F4'),
c('C6/9', 1, 'C3 E3 A3 D4 G4', 'C2', 'A3 D4 E4 G4'),
c('Bbmaj9', 2, 'Bb2 F3 A3 C4 D4', 'Bb1', 'A3 C4 D4 F4'),
c('A7#5', 1, 'A2 G3 C#4 F4', 'A1', 'G3 C#4 F4'),
c('Eb9#11', 1, 'Eb3 G3 Db4 F4 A4', 'Eb2', 'G3 Db4 F4 A4'),
call: [
'E5 . . C5 . . A4 . . E4 . . G4 . ~ .',
'~ . A4 A4 ~ . C5 . . A4 . . G4 . E4 .',
'C5 . . A4 . . F4 . . Db4 . . F4 . ~ .',
'~ . D4 D4 ~ . E4 . . G4 . . A4 . . .'],
answer: [
'D5 . . C5 . . A4 . . F4 . . A4 . ~ .',
'~ . C5 C5 ~ . D5 . . C5 . . A4 . F4 .',
'C#5 . . A4 . . F4 . . C#4 . . G4 . . .',
'~ . G4 G4 ~ . A4 . . F4 . . A4 . . .'],
funk3: ['1! . 8 ~ 1 ~ ~ 8! ~ 1 1 . ~ 8/ ~ 1!'],
```
**Surprise:** in key4 the cartridge sticks. The Db bar repeats seven times, more bitcrushed each time, then play resumes.

**G.** Upper voicing frozen; only the bass moves, F#-F-D. 3+2+3 bars.
```
c('F#m9', 3, 'F#2 C#3 A3 E4 G#4', 'F#1', 'A3 C#4 E4 G#4'),
c('Fmaj7#5#9', 2, 'F2 C#3 A3 E4 G#4', 'F1', 'A3 C#4 E4 G#4'),
c('Dmaj9#11', 3, 'D2 C#3 A3 E4 G#4', 'D2', 'A3 C#4 E4 G#4'),
seq: { notes: 'A3 C#4 E4 G#3 B3' },
call: [
'~ . . . . . G#4 . . . . . A4 . . .',
'E5 . . . . . . . . . C#5 . . . . .',
'~ . . . . . G#4 . . . . . A4 . . .',
'C#5 . . . . . . . . . . . B4 . . .'],
answer: [
'A4 . . . . . F4 . . . . . . . . .',
'~ . . . . . E4 . . . . . F#4 . . .',
'C#5 . . . . . . . . . A4 . . . . .',
'G#4 . . . . . E4 . . . . . . . . .'],
dub: ['1 . . ~ ~ ~ ~ 1 ~ ~ 1 . . ~ ~ ~', '~ ~ ~ 1 . . ~ ~ 8 ~ ~ 1 . . ~ ~'],
skew: { kick: 'X..x..x...X..x..', snare: '........X.......', hat: '-.xx-.x.-.xx-.x-', rim: '..x....x..x.x...' },
```
Raise the A drone from midi 33 to 45; it muddies the bass.
**Surprise:** the kick disappears at the peak and the seq carries it. It returns three 16ths late, stays wrong for eight bars, then snaps back.

**F.** 16 bars of chords under an 8-bar theme, so the same C# lands as a fifth, then as a third. A and E sound in every chord.
```
c('Bbmaj7#11', 5, 'Bb2 F3 D4 A4 E5', 'Bb1', 'D4 E4 A4'),
c('F#m7', 3, 'F#2 C#3 A3 E4', 'F#1', 'A3 C#4 E4'),
c('Gm6/9', 5, 'G2 D3 Bb3 E4 A4', 'G1', 'Bb3 E4 A4'),
c('Aadd9no3', 3, 'A2 E3 B3 E4 A4', 'A1', 'B3 E4 A4'),
call: [
'E4 . . . . . . . . . . . . . . .',
'. . . . . . . . D4 . . . . . . .',
'A4 . . . . . . . . . . . . . . .',
'~ . . . . . . . F4 . . . . . . .'],
answer: [
'E4 . . . . . . . . . . . ~ . . .',
'C#4 . . . . . . . . . . . . . . .',
'. . . . . . . . B3 . . . . . . .',
'E4 . . . . . . . . . . . . . . .'],
```
Swell notes: `['E5','C#5','D5','E5']`. Detune pad2 −14 cents.
**Surprise:** mid-peak, everything except the A drone cuts for two bars, then returns a quarter-tone flat against it.

**D.** Descending bass under a held A-D. 2+1+2+1+2 bars.
```
c('Dsus2', 2, 'D2 A2 E3 A3 D4', 'D2', 'E4 A4 D4'),
c('D/C', 1, 'C3 A3 D4 F#4', 'C2', 'A3 D4 F#4'),
c('Gadd9/B', 2, 'B2 G3 A3 D4', 'B1', 'G3 A3 D4'),
c('Gmadd9/Bb', 1, 'Bb2 G3 A3 D4', 'Bb1', 'G3 A3 D4'),
c('A7sus4', 2, 'A2 E3 G3 D4', 'A1', 'G3 D4 E4'),
call: [
'A4 . . A4 . . . . D4 . E4 . . . . .',
'~ . . . . . B4 . . . A4 . . . E4 .',
'F#4 . . F#4 . . . . D4 . A3 . . . . .',
'~ . . . . . G4 . . . . . . . . .'],
answer: [
'B4 . . B4 . . . . A4 . D4 . . . . .',
'~ . . . Bb4 . . . . . A4 . . . G4 .',
'E4 . . E4 . . . . D4 . A3 . . . . .',
'~ . . . . . . . E4 . . . A4 . . .'],
```
**Surprise:** the peak drops drums and bass. Piano alone, until one full-kit hit on the Bb bar.

**B.** Keep the theme. In the bridge, replace G6 with `c('Gm6', 1, 'G2 D3 G3 E4 Bb4', 'G1', 'D4 E4 Bb4')`. Drums that use the swing:
```
lurch1: { kick: 'x..x......xx....', snare: '....X..-.-..X..-', hat: 'x-.xx-.xo-.xx-.x' },
lurch2: { kick: 'x......x.x...x..', snare: '....X....-.-X.--', hat: 'x.-xx.-xx.-xxo..' },
lurch3: { slices: '0 . 1 1v 2 . . 3 . 4 5 . 6 . . 7' },
lurch4: { slices: '8 . . 9 10 . 3v . . 5 . 5 14 . 7v 7' },
```
**Surprise:** at the peak the break enters half a bar out while theme and bass hold. It realigns only at the runout.

**H.** Keep the theme. In `main`, replace Bm7 with `c('A13/C#', 2, 'C#3 G3 B3 F#4 A4', 'C#2', 'B3 F#4 A4')`. Am9's C rises to C#, and the melody already fits.
**Surprise:** mid-peak, every FM voice, pad and drum mutes for eight bars. Bare, dry square waves play the arrangement, then everything slams back.

**C.** Replace home F#m9 with `c('Fmaj7#5#9', 1, 'F2 C#3 E3 G#3 A3', 'F1', 'A3 C#4 G#4')`. It fits the melody and recalls G. The old answer grinds against the `later` cameos (C# over Bb and Gm); this one fits both sets:
```
answer: [
'E4 . . A4 . . B4 . . . F#4 . A4 . . .',
'E5 . . . . . . . A4 . . . . . . .',
'D5 . . A4 . . G4 . . . A4 . . . D4 .',
'A4 . . . . . . . . . . . . . . .'],
```
In the peak, 12 chords drift against the theme, so snap theme notes to the sounding cameo's scale.
**Surprise:** each peak cameo borrows its track's lead voice and one signature drum bar, replaying the album in 21 seconds. Then a hard cut to one unaccompanied A.

**Do first:** voice swaps, A, F, then the reorder.
