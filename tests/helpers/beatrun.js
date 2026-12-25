/**
 * Real play hears the music, so the beat reaches the physics (climbing surges, hop kicks): every glen has to finish
 * with it at the track's tempo, whatever its phase. One file per phase, so the suite runs them side by side.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../../src/world/levels/index.js';
import { LEVEL_BPM, resonanceSeconds } from '../../src/world/codes.js';
import { buildWorld } from '../../src/world/terrain.js';
import { Game } from '../../src/game/sim.js';
import { Autopilot, planChainRoute } from '../../src/game/autopilot.js';

export function completesWithBeat(phase) {
  const ids = LEVELS.map((l) => l.id);
  LEVELS.forEach((level, n) => {
    test(`${level.id} finishes with a beat at phase ${phase}`, () => {
      const game = new Game({ levels: LEVELS, buildWorld, progress: { unlocked: ids, completed: ids.slice(0, n), fragments: [], notes: [] } });
      game.loadLevel(n);
      const pilot = new Autopilot(game.world, planChainRoute(game.world, game.level));
      const bps = LEVEL_BPM[level.id] / 60;
      let t = 0, woke = null, leg = 0;
      for (; t < 320 && !game.state.levelComplete && !pilot.done; t += 1 / 60) {
        const input = pilot.input(game.state);
        input.beat = (t * bps + phase) % 1;
        game.step(input, 1 / 60);
        for (const e of game.state.events) {
          if (e.type !== 'poi' || !e.full || !game.world.gate.chain.includes(e.poi.type)) continue;
          if (woke !== null) leg = Math.max(leg, t - woke);
          woke = t;
        }
      }
      assert.ok(game.state.levelComplete, `stuck after ${t.toFixed(0)} s at ${game.player.x.toFixed(0)},${game.player.y.toFixed(0)}, waypoint ${pilot.waypointIndex}`);
      // someone who does not know the way gets four times as long as the autopilot, between one wake and the next
      assert.ok(resonanceSeconds(level) >= 4 * leg, `a leg of ${leg.toFixed(0)} s against ${resonanceSeconds(level)} s`);
    });
  });
}
