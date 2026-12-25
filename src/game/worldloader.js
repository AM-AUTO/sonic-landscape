/**
 * Every sheet the page needs, built without holding the page up: in worldworker.js when there is one, otherwise a
 * slice at a time on the main thread. A worker that is missing, blocked, silent or failing is given up on for good
 * and whatever it owed is built in slices. Built worlds are kept (nothing in play writes to them).
 */
import { buildWorldSteps, worldFromData } from '../world/terrain.js';

const WATCHDOG_MS = 8000;       // a worker that says nothing for this long is not coming back
const SLICE_URGENT = 14;        // ms of building per slice while someone waits
const SLICE_IDLE = 6;           // ... and when no one does
const IDLE_GAP = 24;            // ms between idle slices

export function createWorldLoader({
  makeWorker = null,            // () => Worker, or null when there are none
  buildSteps = buildWorldSteps,
  fromData = worldFromData,
  watchdogMs = WATCHDOG_MS,
  warn = (...a) => console.warn(...a),
} = {}) {
  const worlds = new Map();     // level id -> World
  const jobs = new Map();       // level id -> job, in the order asked for
  let worker = null, broken = !makeWorker;
  let busy = null;              // the job the worker is on
  let dog = null;
  let slicing = null;           // timer of the next slice
  let background = true;        // may idle work use the main thread now (sliced builds only)

  /** the job to do next: one someone is waiting for, else the oldest */
  function nextJob() {
    let first = null;
    for (const job of jobs.values()) {
      if (job.urgent) return job;
      if (!first) first = job;
    }
    return first;
  }

  function progress(job, p) {
    if (!(p > job.progress)) return;
    job.progress = p;
    for (const f of job.listeners) f(p);
  }
  function finish(job, world) {
    jobs.delete(job.level.id);
    worlds.set(job.level.id, world);
    progress(job, 1);
    job.resolve(world);
  }

  function hush() { if (dog !== null) { clearTimeout(dog); dog = null; } }
  function listen() { hush(); dog = setTimeout(() => giveUp('the world worker went quiet'), watchdogMs); }
  function drop() {
    hush();
    if (worker) { try { worker.terminate(); } catch { /* already gone */ } }
    worker = null; busy = null;
  }
  function giveUp(why) {
    if (broken) return;
    broken = true;
    drop();
    warn('building sheets on the page:', why);
    pump();
  }
  function hear(msg) {
    if (!msg || msg.ready) { if (busy) listen(); return; }
    const job = jobs.get(msg.id);
    if (msg.error) { giveUp(msg.error); return; }
    if (!job || job !== busy) return;
    if (msg.data) {
      hush();
      busy = null;
      finish(job, fromData(job.level, msg.data));
      pump();
    } else { listen(); progress(job, msg.progress); }
  }

  function pumpWorker() {
    const job = nextJob();
    if (!job || job === busy) return;
    if (busy) {
      // someone is waiting and the worker is early in a job no one is waiting for: start afresh on theirs
      if (!(job.urgent && !busy.urgent && busy.progress < 0.6)) return;
      busy.progress = 0;
      drop();
    }
    try {
      if (!worker) {
        const w = makeWorker();
        w.onmessage = (e) => { if (w === worker) hear(e.data); };
        w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); if (w === worker) giveUp((e && e.message) || 'the world worker failed to start'); };
        w.onmessageerror = () => { if (w === worker) giveUp('the world worker sent something unreadable'); };
        worker = w;
      }
      busy = job;
      listen();
      worker.postMessage(job.level.id);
    } catch (err) { giveUp(err); }
  }

  function slice() {
    slicing = null;
    const job = nextJob();
    if (!job || (!job.urgent && !background)) return;
    try {
      if (!job.gen) job.gen = buildSteps(job.level);
      const budget = job.urgent ? SLICE_URGENT : SLICE_IDLE, t0 = performance.now();
      do {
        const r = job.gen.next();
        if (r.done) { finish(job, r.value); break; }
        if (r.value !== undefined) progress(job, r.value);
      } while (performance.now() - t0 < budget);
    } catch (err) {
      jobs.delete(job.level.id);
      job.reject(err);
    }
    pump();
  }

  function pump() {
    if (!broken) { pumpWorker(); return; }
    const job = nextJob();
    if (!job || (!job.urgent && !background)) return;
    if (slicing !== null) {
      if (!(job.urgent && slicing.idle)) return;
      clearTimeout(slicing.id);
    }
    slicing = { idle: !job.urgent, id: setTimeout(slice, job.urgent ? 0 : IDLE_GAP) };
  }

  return {
    /** the World of a level, already built, or null */
    get(level) { return worlds.get(level.id) || null; },
    has(level) { return worlds.has(level.id); },
    /** @returns {Promise<World>} the same object every time for a level */
    request(level, { urgent = false, onProgress = null } = {}) {
      const done = worlds.get(level.id);
      if (done) { if (onProgress) onProgress(1); return Promise.resolve(done); }
      let job = jobs.get(level.id);
      if (!job) {
        job = { level, urgent: false, progress: 0, listeners: [], gen: null };
        job.promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
        jobs.set(level.id, job);
      }
      if (urgent) {
        for (const other of jobs.values()) other.urgent = false;     // only the latest wait counts
        job.urgent = true;
      }
      if (onProgress) { job.listeners.push(onProgress); if (job.progress) onProgress(job.progress); }
      pump();
      return job.promise;
    },
    /** false while a track is being played: sliced idle builds wait for the menus */
    setBackground(on) {
      if (background === !!on) return;
      background = !!on;
      if (background) pump();
    },
    get workerGivenUp() { return broken; },
  };
}
