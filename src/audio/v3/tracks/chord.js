import { chordNotes, midi } from '../notation.js';

/** one chord of a loop: symbol, bars, pad voicing, bass root, upper stab voicing */
export const chord = (sym, bars, pad, bass, stab, extra = {}) => ({ sym, bars, pad: chordNotes(pad), bass: midi(bass), stab: chordNotes(stab), ...extra });
