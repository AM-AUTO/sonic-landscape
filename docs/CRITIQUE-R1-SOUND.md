# Blind sound and mix critique, round 1

Letters: P-A coe, P-B corryvreckan, P-C nevis, P-D lyon, P-E cuillin, P-F cairngorm, P-G cruachan, P-H rannoch. R = the old build: R-1 coe, R-2 corryvreckan, R-3 cairngorm.

**Forensic read only; nothing was heard.** "Tones", "kick" and "snare" are inferred from spectrogram shapes. Confidence is high on levels, spectrum and width, moderate on instrument identity, low on musical quality.

## Verdict
**Set P is stronger as a playable electronic album (about 75% confidence).** It has a pulse, drums, chord and phrase movement, and one clear rise per track. Onsets run 4.4–7.0/s, against 1.8–2.6/s in R. Loudness is consistent at -14.5 to -17.2 LUFS (R: -14 to -19).

R is mostly drone and wash with sparse events, and percussion that rarely forms a groove. R still wins on three things:
- **Depth and width:** side/mid above 2 kHz is about -4 to -12 dB, against -10 to -23 in P.
- **Contrast:** LRA is 12–18 LU, against 7.5–12.
- **One violent episode:** R-1 at 32–50s has dense falling sweeps and drums at -12 dBFS RMS. Nothing in P is as extreme.

## P tracks

| | Likely heard | Arc | Score |
|---|---|---|---|
| A | 160 BPM busy break/electro, constant hats, many short tones, D/G-minor-ish | Very gradual: -22 to -15 dB over 160s, no arrival over 3.5 dB. Densest and flattest | 6 |
| B | 80 BPM half-time, murky pad, hiss, sparse kick, then a heavy backbeat | Step at 60s (+5), peak at 116–133s | 6.5 |
| C | 80/160, A-major-ish melody over kick, noisy finale | Steps at 22 and 44s, 0.54s blackout at 89.6, noise climax 119–135s. Best form | 7.5 |
| D | 120, long bass notes, plucked/bell figures, swells, few drums | Swells, collapse at 89–92s, big noise crash at about 96s | 6 |
| E | 120, driving, bleepy, syncopated. Closest to Mega Drive | One switch at 62–64s (+8), then nearly level until 174s | 6.5 |
| F | Near-beatless drone, metallic partials, wide low-mid swell | 0.74s cut at 43.4s, slow swell to 114–143s | 5.5 |
| G | 120 four-on-floor over an unbroken 50 Hz-region bass | Cut at 59.8s, +8 dB, second lift at 95s. Clear techno logic | 7 |
| H | About 90, backbeat, pads, wobbling lead lines | Ramp to 85–110s, quick fade | 6.5 |

**Distinctness:** moderate. D and F stand apart from the rest. B and H are near-twins in average spectral profile (1.7 dB apart; typical pairs 3–5). Five or six tracks share one mould: dim intro, full kit at 45–64s, brightest in the last third, abrupt thinning. The kick has a similar downward sweep, roughly 150–250 to 55–70 Hz, almost everywhere.

**Tone:**
- **Dark and congested.** It is not thin. Overall tilt is -4.3 to -6.0 dB/oct, so A, E and H are near commercial norm, while D (-5.9) and F (-6.0) are dull.
- 180–450 Hz sits 11–18 dB above 1–4 kHz in density.
- The noise beds appear low-passed around 7 kHz. Density falls 5–11 dB from 6 to 8 kHz in every track, and only drum hits reach higher.
- **Too clean?** No. It is noisy throughout, but the noise is often a static haze.
- **Static?** Locally, yes: P-E 65–143s, P-A 30–95s, P-B 60–115s.

**Granular activity:** probably audible, and it does vary. Speckled 1–7 kHz textures come and go in P-E 33–36s, P-D 24–30s, P-H 0–28s and P-F. Once drums enter, fast (12–80 Hz) modulation in 1–6 kHz falls from roughly 50–80% to 20–30% of the total, so it is probably masked. P-F keeps it at 63–94% but dimly. Detected grain rate barely moves (mostly 22–40/s), so listeners may register texture more than grain gestures.

**Do drums hit?** Partly.
- Snares and hats do in A, C, E and G: the top tenth of 1.5–6 kHz bursts rise 16–23 dB.
- Kicks have a body sweep but little front. Median click rise is only 3–9 dB.
- At climaxes kicks sink into bass. The sub rises only 4 dB in P-B 118–132s, 5 in G and 2 in F, against 11–16 in A and B earlier.

## Ten fixes, in priority order

1. **Separate kick and bass at climaxes** (B 118–132, C 90–118, G 97–130, E 145–173).
   - Duck the bass 6–8 dB per kick: 2 ms attack, 90–140 ms release.
   - Give the kick 50–60 Hz and the bass 80–160 Hz plus harmonics at 300–900.
   - Target at least a 9 dB sub rise per kick.

2. **Thin the low-mid pile.** On pads, drones and reverb returns:
   - High-pass at 150–180 Hz and dynamically cut 220–420 Hz by 3–4 dB.
   - Limit to two sustained layers there. D 35–65, F 114–143 and C 120–134 are worst.

3. **Open the noise above 7 kHz.** Remove the resampling or low-pass ceiling, or add a parallel 7–14 kHz layer (distorted, high-passed) 10–14 dB below the main noise. Automate it to the arc: closed in verses, open at climaxes. F needs it most, sitting 31 dB down at 8 kHz relative to 1 kHz.

4. **Make noise a lead.** Its floor usually shifts in blocks.
   - Write one or two gestures per track: an 8–16s rise of 12–18 dB, band-pass travelling from 600 Hz to 9 kHz, then a cut to nothing in under 80 ms.
   - Models already present: C 119–135s and D at about 96s.

5. **Give grains a performance.**
   - Sweep density from 4/s to 80/s, grain length from 250 to 15 ms, with pitch scatter widening.
   - Carve space with a 3–5 dB duck from drums at 1.5–5 kHz, plus an exposed 4–8s grain solo in each full section (A about 90s, E about 105s, G about 80s).

6. **Rebuild the kicks.**
   - Add a 3–6 ms click at 2–5 kHz, about 10–12 dB under the body, plus saturation at 150–400 Hz.
   - Design at least four distinct kicks: short FM thud (A/E), long sub (B), clipped (G), broken/bit-reduced (H).

7. **Break the plateaus.**
   - E 65–143s: strip to bass and grains for 8 bars around 100s (-6 dB), then return with a new part.
   - A: drop the kit for 4–8s near 92s and create a true +5 dB arrival.
   - B: vary at 85–100s.

8. **Widen the top.** Side above 2 kHz is about -20 dB, close to mono. Decorrelate grains and noise L/R and pan individual grains, targeting -8 to -12 dB. Keep everything below 120 Hz mono, and snare and kick centred.

9. **Differentiate the album.**
   - Move the "full kit at about 60s" event in at least three tracks: one starts loud, one withholds drums until two-thirds, one ends at its peak.
   - Separate B from H: B tape-dark with long decays, H brittle, bright and gated.

10. **Add one extreme, then finish the edges.**
    - Push C 124–134s or G 110–130s towards R-1's violence: drum bus driven 4–6 dB, saturated mids, fast fills.
    - Tame persistent tones: E at 3.14 kHz (12 dB proud) and 12.46 kHz (15 dB), G at 1.11 kHz (15 dB). Make them move or notch 4–6 dB.
    - Check the silences at C 89.6, F 43.4 and G 59.8 on speakers. They look deliberate, but F returns without a drum strike, so it may read as a dropout. Add a reverse-grain lead-in or an impact.

## Must not be lost
- Genuinely mono low end: side/mid is -43 to -56 dB below 60 Hz and -16 to -29 dB at 60–120 Hz.
- Peak headroom of about 3 dB and unflattened dynamics (climax peak-to-RMS 11–13 dB).
- C's blackout and noise finale.
- G's relentless bass and two-stage lift.
- E's sparse bleeps at 33–38s.
- A's quick, shifting drum programming.
- D's collapse and crash at 89–97s.
- Moving bass notes and phrases, which R largely lacks.
- From R, borrow the width, the long filter breaths and the willingness to go too far for 18 seconds.

## What measurement can't tell
- Whether melodies are memorable, harmonies moving, the swing good, or the distortion pleasing.
- Whether anything reads as Aphex, Arcangel or Mega Drive. FM-like harmonic stacks are visible, but style is a guess.
- Whether "nothing fey" is met. F and D's long, soft passages carry the most risk.
- Player-triggered sounds cannot be separated from composition, and one take shows no replay variation.
- 32 kHz files hide everything above 16 kHz.
- P's scores are plausibility ratings with about ±1.5 error. Fixes 1, 2, 3 and 8 rest on the firmest evidence; 5 and 9 most need a human ear.
