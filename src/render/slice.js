/** Long work written as a generator: run it to the end at once, or a few milliseconds at a time. Same code, same result. */
export function drain(gen) {
  for (;;) { const r = gen.next(); if (r.done) return r.value; }
}
