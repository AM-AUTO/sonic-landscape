/** Starting patches. Cables are 'from > to amount'. Meant to be pulled apart. */
const P = (id, name, about, cables, knobs) => ({ id, name, about, cables: cables.trim().split('\n').map((l) => { const m = l.trim().match(/^(\S+?\.[^>]+?) > (\S+?\.[^>]+?) (-?[\d.]+)$/); return [m[1], m[2], +m[3]]; }), knobs });
export const PATCHES = [
  P('contours', 'Contour lines', 'Each contour the stone crosses clocks the shift register and pings a gate. Height sets the octave. Stand still and it stops.', `
    land.contour > turA.clock 1
    turA.cv > quA.in 1
    land.height > quA.shift 1
    land.contour > quA.trig 1
    quA.pitch > oscA.pitch 1
    land.speed > oscA.index 0.5
    land.slope > oscA.fold 0.7
    oscA.out > lpgA.in 1
    land.contour > lpgA.ping 1
    lpgA.out > tape.in 0.9
    land.height > tape.time -0.5
    tape.out > mix.1 1
    swarm.out > filt.in 0.7
    land.slope > filt.cutoff 0.6
    noise.drift > filt.cutoff 0.12
    filt.low > ring.a 1
    land.speed > ring.b 1.1
    ring.out > mix.2 1
    swarm.sub > ringB.a 1
    land.slope > ringB.b 0.9
    ringB.out > mix.6 0.6
    noise.dust > reson.in 1
    quA.pitch > reson.pitch 1
    land.speed > noise.dust 0.6
    reson.out > mix.4 0.7
    land.knock > kick.trig 1
    kick.out > mix.6 0.8`,
    { 'turA.change': 0.12, 'turA.length': 7, 'quA.range': 1.8, 'quA.base': 0, 'quA.scale': 1, 'oscA.ratio': 1.41, 'oscA.index': 0.06, 'oscA.fold': 0.12, 'lpgA.decay': 0.7, 'tape.time': 0.62, 'tape.back': 0.62, 'tape.wear': 0.55, 'tape.wet': 0.5, 'swarm.tune': -1, 'swarm.spread': 0.16, 'swarm.shape': 0.8, 'filt.cutoff': 260, 'filt.res': 0.4, 'filt.drive': 3, 'ring.offset': 0.06, 'land.lag': 0.25, 'noise.dust': 3, 'noise.drift': 0.11, 'reson.decay': 1.1, 'reson.damp': 0.55, 'kick.tune': 41, 'kick.decay': 0.6, 'kick.grit': 0.55, 'mix.l1': 1.4, 'mix.l2': 0.6, 'mix.l6': 0.5, 'mix.l4': 1.1, 'mix.space': 0.35, 'mix.size': 5 }),
  P('washtub', 'The washtub', 'The nearer the whirlpool, the more the drone folds, tears and fuses with the stone’s own spin.', `
    swarm.out > ring.a 1
    land.spin > ring.b 1
    ring.out > filt.in 1
    land.gulf > filt.cutoff 0.62
    lfo.sine > filt.cutoff 0.3
    land.gulf > lfo.rate 0.9
    land.gulf > swarm.spread 0.75
    filt.low > crush.in 1
    land.gulf > crush.depth 0.55
    crush.out > mix.1 1
    filt.low > grain.in 0.8
    lfo.ramp > grain.place 1.6
    land.speed > grain.rate 0.5
    land.air > grain.hold 1
    grain.left > mix.4 0.9
    grain.right > mix.5 0.9
    noise.white > filtB.in 0.6
    lfo.sine > filtB.cutoff 0.3
    land.gulf > ringB.b 0.8
    filtB.band > ringB.a 1
    ringB.out > mix.7 0.9
    land.air > ringB.b -0.5
    land.knock > burst.trig 1
    burst.out > kick.trig 1
    kick.out > mix.6 1`,
    { 'land.ratio': 6, 'land.lag': 0.08, 'swarm.tune': -1, 'swarm.spread': 0.05, 'swarm.fifth': 0.6, 'swarm.shape': 0.9, 'ring.offset': 0.12, 'filt.cutoff': 320, 'filt.res': 0.72, 'filt.drive': 5, 'lfo.rate': 0.13, 'crush.bits': 9, 'crush.rate': 20000, 'grain.size': 0.09, 'grain.rate': 22, 'grain.back': 0.3, 'grain.scatter': 0.6, 'filtB.cutoff': 1100, 'filtB.res': 0.55, 'burst.count': 9, 'burst.gap': 0.12, 'burst.bend': 0.83, 'kick.tune': 38, 'kick.decay': 0.4, 'kick.grit': 0.7, 'mix.l1': 0.6, 'mix.l4': 1.3, 'mix.l5': 1.3, 'mix.l6': 0.8, 'mix.l7': 1.2, 'mix.space': 0.3, 'mix.size': 6, 'mix.drive': 1.3 }),
  P('peat', 'Peat acid', 'A squelching line whose filter is the gradient. The ground underfoot moves the root. The pattern forgets itself slowly.', `
    land.speed > clock.rate 0.25
    clock.x4 > turA.clock 1
    turA.cv > quA.in 1
    land.ground > quB.in 1
    quB.pitch > quA.shift 1
    clock.x4 > quA.trig 1
    quA.pitch > swarm.pitch 1
    swarm.out > filt.in 1
    turA.gate > envA.gate 1
    envA.out > filt.cutoff 0.75
    land.slope > filt.cutoff 0.45
    filt.low > lpgA.in 1
    turA.gate > lpgA.ping 1
    land.speed > lpgA.cv 0.12
    lpgA.out > crush.in 1
    land.air > crush.depth 0.7
    crush.out > mix.1 1
    clock.by 3 > ring.a 1
    land.speed > ring.b 1.3
    ring.out > kick.trig 1
    kick.out > mix.6 1
    clock.by 5 > snap.trig 0.7
    turA.cv > snap.tone 0.6
    snap.out > tape.in 0.8
    tape.out > mix.5 0.8
    noise.drift > swarm.spread 0.1
    crush.out > reson.in 0.35
    reson.out > mix.4 0.5`,
    { 'clock.bpm': 92, 'clock.limp': 0.16, 'turA.change': 0.06, 'turA.length': 11, 'turA.gates': 0.62, 'quA.range': 1.2, 'quA.base': -1, 'quA.scale': 1, 'quA.glide': 0.035, 'quB.range': 1, 'quB.base': -1, 'quB.scale': 0, 'swarm.spread': 0.04, 'swarm.fifth': 0, 'swarm.shape': 1, 'filt.cutoff': 300, 'filt.res': 0.92, 'filt.drive': 3.4, 'envA.fall': 0.22, 'lpgA.decay': 0.3, 'crush.bits': 10, 'crush.rate': 26000, 'kick.tune': 46, 'kick.decay': 0.18, 'kick.grit': 0.5, 'snap.tone': 900, 'snap.metal': 0.55, 'snap.decay': 0.05, 'tape.time': 0.245, 'tape.back': 0.5, 'tape.wear': 0.6, 'reson.tune': -1, 'reson.decay': 2.5, 'mix.l1': 0.85, 'mix.l6': 0.55, 'mix.l5': 1.2, 'mix.l4': 0.5, 'mix.space': 0.16, 'mix.size': 1.6, 'mix.drive': 1.3 }),
  P('limp', 'Broken clock', 'Two registers of different lengths fight over the drums. Knocks tear a hit into a roll that becomes a tone. Detuned chords underneath, untroubled.', `
    land.speed > clock.rate 0.4
    clock.x4 > turA.clock 1
    clock.x4 > turB.clock 1
    land.slope > turA.change 0.4
    turA.gate > kick.trig 1
    turA.cv > kick.pitch 0.5
    turB.gate > burst.trig 1
    land.knock > burst.trig 1
    turB.cv > burst.bend 0.5
    burst.out > snap.trig 0.9
    turB.cv > snap.tone 0.8
    kick.out > crush.in 0.8
    snap.out > crush.in 1.1
    land.slope > crush.depth 0.35
    crush.out > ring.a 1
    land.speed > ring.b 1.5
    ring.out > mix.1 1
    crush.out > grain.in 0.6
    turB.cv > grain.place 0.5
    clock.by 5 > grain.hold 1
    grain.left > mix.4 0.7
    grain.right > mix.5 0.7
    lfo.sine > quA.in 0.5
    quA.pitch > swarm.pitch 1
    quA.pitch > oscB.pitch 1
    swarm.out > filt.in 0.7
    land.height > filt.cutoff 0.35
    filt.low > tape.in 0.9
    tape.out > mix.2 1
    oscB.out > lpgB.in 0.8
    clock.by 3 > lpgB.ping 0.8
    lpgB.out > mix.3 0.8
    swarm.sub > ringB.a 1
    lpgB.out > ringB.b 0.4
    ringB.out > mix.6 0.4`,
    { 'clock.bpm': 128, 'clock.limp': 0.22, 'turA.change': 0.05, 'turA.length': 16, 'turA.gates': 0.36, 'turB.change': 0.1, 'turB.length': 13, 'turB.gates': 0.34, 'burst.count': 11, 'burst.gap': 0.055, 'burst.bend': 0.86, 'burst.chance': 0.22, 'kick.tune': 50, 'kick.decay': 0.2, 'kick.grit': 0.55, 'kick.sweep': 0.7, 'snap.tone': 1500, 'snap.decay': 0.09, 'snap.metal': 0.3, 'crush.bits': 8, 'crush.rate': 18000, 'grain.size': 0.05, 'grain.rate': 26, 'grain.back': 0.25, 'lfo.rate': 0.045, 'quA.range': 1, 'quA.scale': 2, 'quA.glide': 0.3, 'swarm.tune': 0, 'swarm.spread': 0.2, 'swarm.shape': 0.55, 'filt.cutoff': 750, 'filt.res': 0.2, 'filt.drive': 1.6, 'tape.time': 0.7, 'tape.back': 0.55, 'tape.wear': 0.65, 'tape.wet': 0.6, 'oscB.tune': 0, 'oscB.ratio': 0.5, 'oscB.index': 0.16, 'lpgB.decay': 0.5, 'mix.l1': 0.95, 'mix.l2': 0.8, 'mix.l3': 0.7, 'mix.l4': 0.8, 'mix.l5': 0.8, 'mix.l6': 0.3, 'mix.space': 0.2, 'mix.size': 2.4, 'mix.drive': 1.4 }),
  P('fret', 'White-out', 'Wind made to ring. Height tunes the resonator, the grains freeze whenever the stone leaves the ground, and it all feeds back on itself.', `
    noise.white > filtB.in 0.8
    noise.drift > filtB.cutoff 0.35
    land.speed > filtB.cutoff 0.35
    filtB.band > reson.in 0.8
    land.height > quA.in 1
    quA.pitch > reson.pitch 1
    reson.out > filt.in 1
    land.slope > filt.cutoff 0.5
    filt.low > grain.in 0.9
    land.air > grain.hold 1
    noise.drift > grain.place 0.8
    land.speed > ring.b 1
    noise.white > ring.a 0.8
    ring.out > reson.in 0.8
    grain.left > mix.4 1
    grain.right > mix.5 1
    mix.return > tape.in 0.5
    tape.out > reson.in 0.12
    tape.out > mix.2 0.6
    quA.moved > lpgA.ping 1
    quA.pitch > oscA.pitch 1
    oscA.out > lpgA.in 0.7
    lpgA.out > mix.3 0.8
    lpgA.out > grain.in 0.5
    swarm.sub > ringB.a 1
    land.slope > ringB.b 1
    ringB.out > mix.6 0.4
    land.contour > snap.trig 0.4
    snap.out > reson.in 0.5`,
    { 'filtB.cutoff': 500, 'filtB.res': 0.6, 'quA.range': 3, 'quA.base': 0, 'quA.scale': 3, 'quA.glide': 0.18, 'reson.decay': 5, 'reson.damp': 0.12, 'reson.fifth': 0.8, 'filt.cutoff': 900, 'filt.res': 0.25, 'filt.drive': 6, 'grain.size': 0.32, 'grain.rate': 24, 'grain.back': 0.9, 'grain.scatter': 0.7, 'noise.drift': 0.16, 'tape.time': 1.3, 'tape.back': 0.6, 'tape.wear': 0.75, 'tape.wet': 0.9, 'oscA.ratio': 2.01, 'oscA.index': 0.2, 'oscA.tune': 0, 'oscA.fold': 0.05, 'lpgA.decay': 1.4, 'swarm.tune': -1, 'snap.decay': 0.02, 'snap.tone': 1200, 'mix.l4': 1, 'mix.l5': 1, 'mix.l2': 0.6, 'mix.l3': 0.4, 'mix.l6': 0.5, 'mix.space': 0.45, 'mix.size': 9 }),
];
export const PLACES = { shore: 'contours', gulf: 'washtub', moss: 'peat', eastwoods: 'limp', paps: 'fret' };
