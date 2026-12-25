/**
 * Work that can be run straight through or a slice at a time: a generator whose `yield`s mark the places the main
 * thread may breathe. Used when a sheet has to be built without a worker.
 */

/** Run a generator straight through and hand back what it returns. */
export function runSync(gen) {
  let r;
  while (!(r = gen.next()).done) { /* no one is waiting */ }
  return r.value;
}

/** A sculpt written as a generator. Called like any sculpt it runs straight through; `.steps` slices it. */
export function slicedSculpt(steps) {
  const sculpt = (T) => { runSync(steps(T)); };
  sculpt.steps = steps;
  return sculpt;
}
