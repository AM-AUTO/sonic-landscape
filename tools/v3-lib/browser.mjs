// Playwright + Chromium discovery shared by the v3 tools.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

export async function launch(args = []) {
  let pw;
  try { pw = await import('playwright'); } catch (e) {
    const g = execSync('npm root -g').toString().trim();
    pw = createRequire(path.join(g, 'playwright', 'package.json'))(path.join(g, 'playwright'));
  }
  const chromium = pw.chromium || pw.default.chromium;
  const base = '/opt/pw-browsers';
  let exe;
  if (fs.existsSync(base)) for (const d of fs.readdirSync(base).filter((x) => x.startsWith('chromium-'))) {
    const p = path.join(base, d, 'chrome-linux', 'chrome'), p64 = path.join(base, d, 'chrome-linux64', 'chrome');
    if (fs.existsSync(p)) exe = p; else if (fs.existsSync(p64)) exe = p64;
  }
  return chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox', ...args] });
}
