#!/usr/bin/env node
// dig-fetch — a Playwright "fetch queue" for the Dirt Is Good research.
//
// Watches <root>/queue/ for .txt jobs (one item per line: a URL, or "g: <search terms>"),
// fetches each item in a headed Chromium with a persistent profile, writes results to
// <root>/out/<jobname>/ and moves the finished job file to <root>/done/.
//
// Usage:  node dig-fetch.mjs [--root DIR] [--profile DIR] [--setup] [--once] [--help]
// See README.md in this folder.

import { chromium } from 'playwright';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- configuration

const args = parseArgs(process.argv.slice(2));

// NB: "Dirt is Good " has a trailing space — keep it.
const DEFAULT_ROOT = '/Users/pete/Downloads/Dirt is Good /fetch';
const ROOT = expandHome(args.root ?? process.env.DIG_FETCH_ROOT ?? DEFAULT_ROOT);
const PROFILE = expandHome(args.profile ?? process.env.DIG_FETCH_PROFILE ?? '~/.dig-fetch-profile');

const QUEUE = path.join(ROOT, 'queue');
const OUT = path.join(ROOT, 'out');
const DONE = path.join(ROOT, 'done');
const CAPTCHA_FLAG = path.join(OUT, 'CAPTCHA.flag');
const LOG_FILE = path.join(ROOT, 'watcher.log');
const LOCK_FILE = path.join(ROOT, '.watcher.lock');
const CONSENT_MARKER = path.join(PROFILE, '.dig-fetch-google-consent-done');

const POLL_MS = 10_000;
const [DELAY_MIN_S, DELAY_MAX_S] = String(args.delay ?? '8-15').split('-').map(Number);
const HEADLESS = Boolean(args.headless); // for testing only; normal use is headed
const ONCE = Boolean(args.once); // process what is queued, then exit
const AUTO_CONSENT = !args['no-auto-consent']; // click "Accept all" on news-site cookie banners

const GOOGLE_HOME = 'https://www.google.com/?hl=en-GB&gl=uk';
const googleUrl = (terms) =>
  `https://www.google.com/search?q=${encodeURIComponent(terms)}&hl=en-GB&gl=uk&num=20`;

// Key sources. A URL on one of these that can't be captured properly (error, paywall,
// block, almost no text) gets a Google results page as backup.
export const KEY_DOMAINS = [
  'theguardian.com', 'bbc.co.uk', 'bbc.com', 'thetimes.com', 'thetimes.co.uk',
  'telegraph.co.uk', 'dailymail.co.uk', 'ft.com', 'inews.co.uk', 'independent.co.uk',
  'reddit.com',
];

// ---------------------------------------------------------------- small helpers

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const eq = k.indexOf('=');
    if (eq >= 0) o[k.slice(0, eq)] = k.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o[k] = argv[++i];
    else o[k] = true;
  }
  return o;
}

function expandHome(p) {
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleString('sv-SE'); // local "YYYY-MM-DD HH:MM:SS"

function log(...msg) {
  const line = `[${stamp()}] ${msg.join(' ')}`;
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch { /* ignore */ }
}

function notify(message) {
  if (process.platform !== 'darwin') return;
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  execFile('osascript', ['-e', `display notification "${esc(message)}" with title "dig-fetch"`], () => {});
}

const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };
export const keyDomainOf = (host) =>
  KEY_DOMAINS.find((d) => host === d || host.endsWith('.' + d)) ?? null;

const mdEsc = (s) => String(s ?? '').replace(/([\[\]])/g, '\\$1');
const cellEsc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

// ---------------------------------------------------------------- job parsing

export function parseItems(text) {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((line) => {
      const g = line.match(/^g:\s*(.+)$/i);
      if (g) return { kind: 'google', terms: g[1].trim(), raw: line };
      if (/^https?:\/\//i.test(line)) return { kind: 'url', url: line, raw: line };
      if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(line)) {
        return { kind: 'url', url: 'https://' + line, raw: line };
      }
      return { kind: 'invalid', raw: line };
    });
}

// Search terms for the "backup" Google lookup of a key-source URL.
export function backupQuery(url) {
  let u;
  try { u = new URL(url); } catch { return url; }
  const domain = keyDomainOf(u.hostname.toLowerCase()) ?? u.hostname;
  const segs = u.pathname.split('/').filter((s) => /[a-z]/i.test(s));
  const slug = segs.sort((a, b) => (b.match(/[-_]/g) || []).length - (a.match(/[-_]/g) || []).length)[0] || '';
  const words = slug
    .replace(/\.[a-z0-9]+$/i, '')
    .split(/[-_+]+/)
    .filter((w) => w && !/^\d+$/.test(w) && !(/\d/.test(w) && /[a-z]/i.test(w) && w.length >= 6));
  return words.length >= 2 ? `site:${domain} ${words.slice(0, 12).join(' ')}` : url;
}

// ---------------------------------------------------------------- browser state

let ctx = null;
let page = null;
let shuttingDown = false;
let lastNav = 0;

async function getPage() {
  if (!page || page.isClosed()) {
    page = ctx.pages().find((p) => !p.isClosed()) ?? (await ctx.newPage());
  }
  return page;
}

// Random 8–15 s gap between page loads (items, and backup searches).
async function politePause() {
  if (!lastNav) return;
  const gap = (DELAY_MIN_S + Math.random() * (DELAY_MAX_S - DELAY_MIN_S)) * 1000;
  const wait = lastNav + gap - Date.now();
  if (wait > 0) {
    log(`  waiting ${(wait / 1000).toFixed(1)}s`);
    await sleep(wait);
  }
}
const markNav = () => { lastNav = Date.now(); };

async function settle(p, idleMs = 10_000) {
  await p.waitForLoadState('load', { timeout: 20_000 }).catch(() => {});
  await p.waitForLoadState('networkidle', { timeout: idleMs }).catch(() => {});
  await sleep(1000);
}

async function autoScroll(p) {
  // Scroll down to trigger lazy-loaded content, then back to the top.
  await p.evaluate(async () => {
    const step = Math.max(400, window.innerHeight * 0.9);
    for (let i = 0, y = 0; i < 30; i++) {
      y += step;
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 250));
      if (y >= document.documentElement.scrollHeight) break;
    }
    window.scrollTo(0, 0);
  }).catch(() => {});
}

function enterKey() {
  if (!process.stdin.isTTY) return { pressed: () => false, close() {} };
  let pressed = false;
  const rl = readline.createInterface({ input: process.stdin });
  rl.once('line', () => { pressed = true; });
  return { pressed: () => pressed, close: () => rl.close() };
}

// ---------------------------------------------------------------- Google cookie consent

async function hasGoogleConsentCookie() {
  const cs = await ctx.cookies(['https://www.google.com', 'https://www.google.co.uk']);
  return cs.some((c) => c.name === 'SOCS' || (c.name === 'CONSENT' && c.value.startsWith('YES')));
}

async function consentDialogPresent(p) {
  if (/^consent\.google\./.test(hostOf(p.url()))) return true;
  return p.evaluate(() =>
    Boolean(document.querySelector('form[action*="consent.google"]')) ||
    /Before you continue to Google/i.test((document.body?.innerText || '').slice(0, 3000)),
  ).catch(() => false);
}

async function waitForGoogleConsent(p, why) {
  log(`${why}: please accept (or reject) Google's cookie banner in the browser window.`);
  if (process.stdin.isTTY) log('  …then it continues by itself (or press Enter here).');
  notify("Please choose on Google's cookie banner in the dig-fetch window");
  const key = enterKey();
  try {
    for (let t = 1; ; t++) {
      if (key.pressed()) break;
      if ((await hasGoogleConsentCookie()) && !(await consentDialogPresent(p))) break;
      if (t % 60 === 0) log('  still waiting for the Google cookie choice…');
      await sleep(1000);
    }
  } finally {
    key.close();
  }
  fs.writeFileSync(CONSENT_MARKER, new Date().toISOString() + '\n');
  log('Google cookie choice recorded — carrying on.');
}

async function firstRunConsent() {
  const p = await getPage();
  await p.goto(GOOGLE_HOME, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    .catch((e) => log('  could not open Google:', e.message));
  await settle(p, 3000);
  if ((await hasGoogleConsentCookie()) && !(await consentDialogPresent(p))) {
    fs.writeFileSync(CONSENT_MARKER, new Date().toISOString() + '\n');
    log('Google cookie choice already stored in the profile.');
  } else {
    await waitForGoogleConsent(p, 'First run');
  }
  markNav();
}

// Best-effort click on news-site cookie banners (Sourcepoint, OneTrust, BBC, Reddit…).
const CONSENT_BUTTON = /^\s*(accept all( cookies)?|accept (additional |all )?cookies|accept (&|and) (close|continue)|yes,? i(['’]m happy| agree)|i agree|i accept|agree( (and|&) (close|continue|proceed))?|accept|allow all( cookies)?|ok,? got it)\s*$/i;

async function dismissConsent(p) {
  for (const f of p.frames()) {
    try {
      const btn = f.getByRole('button', { name: CONSENT_BUTTON }).first();
      if (await btn.isVisible()) {
        const label = ((await btn.textContent({ timeout: 1000 }).catch(() => '')) || '').trim();
        await btn.click({ timeout: 2000 });
        log(`  clicked cookie banner button "${label}"`);
        return true;
      }
    } catch { /* detached frame, etc. */ }
  }
  return false;
}

// ---------------------------------------------------------------- CAPTCHA handling

class CaptchaError extends Error {}

export async function detectCaptcha(p) {
  const url = p.url();
  if (/^https?:\/\/[^/]*google\.[^/]+\/sorry\//.test(url)) return 'Google "unusual traffic" (/sorry/) page';
  return p.evaluate(() => {
    if (document.querySelector('#captcha-form')) return 'Google CAPTCHA form';
    for (const f of document.querySelectorAll('iframe[src]')) {
      const s = f.src;
      const r = f.getBoundingClientRect();
      if (r.width < 50 || r.height < 50) continue; // invisible badges etc.
      if (/recaptcha\/(api2|enterprise)\/(anchor|bframe)/.test(s) && !/size=invisible/.test(s)) return 'reCAPTCHA';
      if (/hcaptcha\.com/.test(s)) return 'hCaptcha';
      if (/challenges\.cloudflare\.com/.test(s)) return 'Cloudflare challenge';
      if (/captcha-delivery\.com/.test(s)) return 'DataDome CAPTCHA';
    }
    if (document.querySelector('#challenge-form, #cf-challenge-running, #challenge-running, #px-captcha')) {
      return 'bot-check challenge page';
    }
    if (/^just a moment/i.test(document.title)) return 'Cloudflare "Just a moment" page';
    const t = (document.body?.innerText || '').slice(0, 4000);
    if (t.length < 2500 && /unusual traffic from your computer network|verify (that )?you are (a )?human|are you a robot|press (&|and) hold|complete the security check|checking your browser/i.test(t)) {
      return 'CAPTCHA / human-verification page';
    }
    return null;
  }).catch(() => null);
}

async function checkCaptcha(p, info) {
  let reason = await detectCaptcha(p);
  if (reason && /cloudflare|just a moment|bot-check/i.test(reason)) {
    await sleep(8000); // these often clear by themselves
    reason = await detectCaptcha(p);
  }
  if (!reason) return;
  const body = [
    `CAPTCHA detected: ${reason}`,
    `time: ${stamp()}`,
    `job:  ${info.job}`,
    `item: ${info.n} — ${info.raw}`,
    `page: ${p.url()}`,
    '',
    'dig-fetch has stopped. Solve the CAPTCHA in the dig-fetch browser window (or leave it',
    'a while), then delete this file. The watcher resumes from this item.',
    '',
  ].join('\n');
  fs.writeFileSync(CAPTCHA_FLAG, body);
  log(`CAPTCHA (${reason}) on ${p.url()} — stopped; wrote ${CAPTCHA_FLAG}`);
  notify('CAPTCHA — dig-fetch stopped. Delete out/CAPTCHA.flag to resume.');
  throw new CaptchaError(reason);
}

async function waitWhileCaptchaFlag() {
  if (!fs.existsSync(CAPTCHA_FLAG)) return;
  log('Stopped: out/CAPTCHA.flag exists. Delete it to resume.');
  while (fs.existsSync(CAPTCHA_FLAG) && !shuttingDown) await sleep(POLL_MS);
  log('CAPTCHA.flag removed — resuming.');
  markNav(); // and still wait the usual gap before the next request
}

// ---------------------------------------------------------------- Google results

// Runs inside the results page. Google's markup changes often, so this leans on
// structure (links that contain a heading) more than on class names.
export function extractSerp() {
  const root = document.querySelector('#rso') || document.querySelector('#search') || document.body;
  const HEAD = 'a[href] h3, a[href] [role="heading"]';
  const AD = '#tads, #tadsb, #bottomads, [data-text-ad], [aria-label="Ads"], [aria-label="Sponsored"]';
  const FEATURE = 'g-scrolling-carousel, g-section-with-header, .related-question-pair, [data-initq], g-accordion-expander';
  const DATE_RE = /^((?:\d{1,2} [A-Z][a-z]{2,8}\.? \d{4})|(?:[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})|(?:\d+ (?:secs?|seconds?|mins?|minutes?|hours?|days?|weeks?|months?|years?) ago))\s*[—–-]\s*/;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  const organic = [];
  const other = [];
  const seen = new Set();
  for (const h of root.querySelectorAll(HEAD)) {
    if (h.closest(AD)) continue;
    const a = h.closest('a[href]');
    let u;
    try { u = new URL(a.getAttribute('href'), location.protocol.startsWith('http') ? location.href : 'https://www.google.com/'); } catch { continue; }
    let href = u.href;
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') {
      href = u.searchParams.get('q') || u.searchParams.get('url') || href;
      try { u = new URL(href); } catch { continue; }
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    if (/^((www|maps|images|news|translate)\.)?google\.[a-z.]+$/.test(u.hostname)) continue;
    if (seen.has(href)) continue;
    const title = clean(h.innerText);
    if (!title) continue;
    seen.add(href);

    // Grow outwards to the largest box that still holds only this one result.
    let box = a;
    while (box.parentElement && box.parentElement !== root &&
           box.parentElement.querySelectorAll(HEAD).length <= 1) box = box.parentElement;

    const source = clean(box.querySelector('.VuuXrf')?.innerText) || u.hostname.replace(/^www\./, '');
    let snippet = clean(box.querySelector('.VwiC3b, [data-sncf], .ITZIwc, div[style*="-webkit-line-clamp"]')?.innerText);
    if (!snippet) {
      const skip = new Set([title, source]);
      snippet = (box.innerText || '').split('\n').map(clean)
        .filter((l) => l && !skip.has(l) && !l.includes('›') && !/^https?:\/\//.test(l))
        .sort((x, y) => y.length - x.length)[0] || '';
    }
    let date = clean(box.querySelector('.LEwnzc, .YrbPuc, .OSrXXb')?.innerText).replace(/\s*[—–-]\s*$/, '');
    if (date && (!/\d/.test(date) || date.length > 30)) date = '';
    const m = snippet.match(DATE_RE);
    if (m) {
      if (!date) date = m[1];
      snippet = snippet.slice(m[0].length);
    } else if (date && snippet.startsWith(date)) {
      snippet = snippet.slice(date.length).replace(/^\s*[—–-]\s*/, '');
    }
    (h.closest(FEATURE) ? other : organic).push({ title, url: href, source, date: date || null, snippet });
  }
  organic.forEach((r, i) => { r.position = i + 1; });
  return { organic, other, stats: clean(document.querySelector('#result-stats')?.innerText) || null };
}

function resultMd(r, bullet) {
  const meta = [r.source, r.date].filter(Boolean).join(' · ');
  const lines = [`${bullet} ${r.key_source ? '★ ' : ''}**[${mdEsc(r.title)}](<${r.url}>)**`];
  if (meta) lines.push(`   ${meta}`);
  if (r.snippet) lines.push(`   > ${r.snippet}`);
  lines.push('');
  return lines;
}

function serpMarkdown(d, heading) {
  const L = [
    `# ${heading}`, '',
    `- Search: \`${d.query}\``,
    `- URL: <${d.search_url}>`,
    `- Fetched: ${d.fetched_at}`,
    `- Organic results: ${d.results.length} (★ key sources: ${d.key_source_count})`,
  ];
  if (d.result_stats) L.push(`- Google: ${d.result_stats}`);
  if (d.backup_for) L.push(`- Backup for: <${d.backup_for}>`);
  L.push('');
  if (!d.results.length) L.push('_No organic results parsed — see the .serp.png / .serp.html saved alongside._', '');
  d.results.forEach((r) => L.push(...resultMd(r, `${r.position}.`)));
  if (d.other_links.length) {
    L.push('## Also on the page (top stories, discussions, videos…)', '');
    d.other_links.forEach((r) => L.push(...resultMd(r, '-')));
  }
  return L.join('\n');
}

async function googleSearch(terms, base, info, opts = {}) {
  const url = googleUrl(terms);
  await politePause();
  const p = await getPage();
  try {
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await settle(p, 5000);
    await checkCaptcha(p, info);
    if (await consentDialogPresent(p)) {
      await waitForGoogleConsent(p, 'Google is showing its cookie banner');
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await settle(p, 5000);
      await checkCaptcha(p, info);
    }
    const parsed = await p.evaluate(extractSerp);
    const tag = (r) => ({ ...r, key_source: Boolean(keyDomainOf(hostOf(r.url))) });
    const results = parsed.organic.map(tag);
    const data = {
      query: terms,
      search_url: url,
      fetched_at: new Date().toISOString(),
      ...(opts.backupFor ? { backup_for: opts.backupFor } : {}),
      result_stats: parsed.stats,
      count: results.length,
      key_source_count: results.filter((r) => r.key_source).length,
      results,
      other_links: parsed.other.map(tag),
    };
    await fsp.writeFile(base + '.json', JSON.stringify(data, null, 2));
    await fsp.writeFile(base + '.md', serpMarkdown(data, opts.heading ?? `g: ${terms}`));
    if (!results.length) {
      log('  no organic results parsed — saving the raw page for a look');
      await p.screenshot({ path: base + '.serp.png', fullPage: true }).catch(() => {});
      await fsp.writeFile(base + '.serp.html', await p.content()).catch(() => {});
    }
    return data;
  } finally {
    markNav();
  }
}

// ---------------------------------------------------------------- page capture

const BLOCKED_TEXT = /subscribe to (read|unlock|continue reading)|this article is (only )?(available )?(for|to) subscribers|you['’]ve been blocked by network security|^access denied/im;

function weakCapture(r) {
  if (r.error) return `failed to load (${r.error})`;
  if (r.status >= 400) return `HTTP ${r.status}`;
  const len = r.text.trim().length;
  if (len < 1500) return `very little text (${len} chars)`;
  if (BLOCKED_TEXT.test(r.text)) return 'paywall / block text on page';
  return null;
}

async function fetchPage(url, base, info) {
  await politePause();
  const p = await getPage();
  try {
    let resp = null;
    try {
      resp = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    } catch (e) {
      if (e.name !== 'TimeoutError') throw e; // slow page: capture whatever has loaded
      log('  page slow to load — capturing what is there');
    }
    await settle(p);
    await checkCaptcha(p, info);
    if (AUTO_CONSENT && (await dismissConsent(p))) await settle(p, 3000);
    await autoScroll(p);
    await settle(p, 5000);

    const title = await p.title().catch(() => '');
    const text = await p.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
    let shot = `${path.basename(base)}.png`;
    try {
      await p.screenshot({ path: base + '.png', fullPage: true, timeout: 90_000 });
    } catch {
      try {
        await p.screenshot({ path: base + '.png', timeout: 30_000 });
        shot += ' (visible area only — full-page capture failed)';
      } catch (e) {
        shot = `none (screenshot failed: ${e.message.split('\n')[0]})`;
      }
    }
    return { status: resp?.status() ?? null, finalUrl: p.url(), title, text, shot };
  } finally {
    markNav();
  }
}

function pageMarkdown(r, item, n, extra) {
  const L = [
    `# ${r.title || item.url}`, '',
    `- Item: ${n}`,
    `- Requested: <${item.url}>`,
  ];
  if (r.finalUrl && r.finalUrl !== item.url) L.push(`- Final URL: <${r.finalUrl}>`);
  if (r.status) L.push(`- HTTP status: ${r.status}`);
  L.push(`- Fetched: ${new Date().toISOString()}`);
  if (r.shot) L.push(`- Screenshot: ${r.shot}`);
  if (extra.key) L.push(`- Key source: ${extra.key}`);
  if (extra.weak) L.push(`- ⚠ Weak capture: ${extra.weak}`);
  if (extra.backup) L.push(`- Backup Google results: ${n}.backup.md / ${n}.backup.json`);
  if (r.error) L.push(`- Error: ${r.error}`);
  L.push('', '---', '', r.text || '');
  return L.join('\n');
}

// ---------------------------------------------------------------- items & jobs

async function runItem(item, n, jobDir, info) {
  const base = path.join(jobDir, String(n));

  if (item.kind === 'google') {
    const d = await googleSearch(item.terms, base, info);
    return { status: 'ok', files: [`${n}.json`, `${n}.md`], note: `${d.count} results, ${d.key_source_count} ★` };
  }

  if (item.kind === 'url') {
    let r;
    try {
      r = await fetchPage(item.url, base, info);
    } catch (e) {
      if (e instanceof CaptchaError) throw e;
      r = { error: e.message.split('\n')[0], text: '', status: null, finalUrl: item.url, title: '' };
    }
    const key = keyDomainOf(hostOf(item.url));
    const weak = weakCapture(r);
    let backup = null;
    if (key && weak) {
      log(`  key source but ${weak} — backup Google lookup`);
      try {
        backup = await googleSearch(backupQuery(item.url), base + '.backup', info, {
          backupFor: item.url,
          heading: `Backup results for ${item.url}`,
        });
      } catch (e) {
        if (e instanceof CaptchaError) throw e;
        log('  backup lookup failed:', e.message.split('\n')[0]);
      }
    }
    await fsp.writeFile(base + '.md', pageMarkdown(r, item, n, { key, weak, backup }));
    const files = [`${n}.md`];
    if (fs.existsSync(base + '.png')) files.push(`${n}.png`);
    if (backup) files.push(`${n}.backup.md`, `${n}.backup.json`);
    const status = r.error ? (backup ? 'backup-only' : 'error') : 'ok';
    return { status, files, note: weak ?? `${r.text.length} chars`, ...(r.error ? { error: r.error } : {}) };
  }

  return { status: 'skipped', files: [], note: 'not a URL or "g:" line' };
}

async function writeIndex(jobDir, jobName, items, progress) {
  const L = [`# ${jobName}`, '', `Updated: ${stamp()}`, '', '| # | Item | Status | Files | Notes |', '|---|---|---|---|---|'];
  items.forEach((it, i) => {
    const p = progress.items[i + 1];
    L.push(`| ${i + 1} | ${cellEsc(it.raw)} | ${p?.status ?? 'pending'} | ${cellEsc((p?.files ?? []).join(', '))} | ${cellEsc(p?.error ?? p?.note ?? '')} |`);
  });
  await fsp.writeFile(path.join(jobDir, 'index.md'), L.join('\n') + '\n');
}

async function uniquePath(dir, name) {
  let dest = path.join(dir, name);
  if (!fs.existsSync(dest)) return dest;
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  dest = path.join(dir, `${stem}.${stamp().replace(/[: ]/g, '-')}${ext}`);
  return dest;
}

async function processJob(job) {
  const jobName = path.basename(job.name, path.extname(job.name));
  const jobDir = path.join(OUT, jobName);
  await fsp.mkdir(jobDir, { recursive: true });
  const items = parseItems(await fsp.readFile(job.full, 'utf8'));
  const progressFile = path.join(jobDir, '_progress.json');
  let progress = { job: jobName, items: {} };
  try { progress = JSON.parse(await fsp.readFile(progressFile, 'utf8')); } catch { /* new job */ }

  log(`Job "${jobName}": ${items.length} item(s)`);
  for (let i = 0; i < items.length && !shuttingDown; i++) {
    const n = i + 1;
    const item = items[i];
    const prev = progress.items[n];
    if (prev && prev.item === item.raw && (prev.status === 'ok' || prev.status === 'skipped')) continue;

    log(`[${jobName} ${n}/${items.length}] ${item.raw}`);
    const info = { job: jobName, n, raw: item.raw };
    let res;
    for (;;) {
      try {
        res = await runItem(item, n, jobDir, info);
        break;
      } catch (e) {
        if (e instanceof CaptchaError) {
          await waitWhileCaptchaFlag(); // then retry this same item
          if (shuttingDown) return;
          continue;
        }
        res = { status: 'error', files: [], error: e.message.split('\n')[0] };
        break;
      }
    }
    log(`  → ${res.status}${res.error ? ': ' + res.error : res.note ? ' (' + res.note + ')' : ''}`);
    progress.items[n] = { item: item.raw, ...res, finished_at: new Date().toISOString() };
    await fsp.writeFile(progressFile, JSON.stringify(progress, null, 2));
    await writeIndex(jobDir, jobName, items, progress);
  }
  if (shuttingDown) return;

  await writeIndex(jobDir, jobName, items, progress);
  const dest = await uniquePath(DONE, job.name);
  await fsp.rename(job.full, dest);
  const failed = Object.values(progress.items).filter((p) => p.status === 'error').length;
  log(`Job "${jobName}" finished${failed ? ` (${failed} error(s))` : ''} → ${path.relative(ROOT, dest)}`);
  notify(`Job "${jobName}" finished${failed ? ` with ${failed} error(s)` : ''}`);
}

async function listQueue() {
  const names = await fsp.readdir(QUEUE).catch(() => []);
  const now = Date.now();
  const jobs = [];
  for (const name of names) {
    if (name.startsWith('.') || !name.toLowerCase().endsWith('.txt')) continue;
    const full = path.join(QUEUE, name);
    const st = await fsp.stat(full).catch(() => null);
    if (!st?.isFile() || now - st.mtimeMs < 2000) continue; // still being written
    jobs.push({ name, full, mtime: st.mtimeMs });
  }
  return jobs.sort((a, b) => a.mtime - b.mtime);
}

// ---------------------------------------------------------------- lifecycle

function acquireLock() {
  try {
    const pid = Number(fs.readFileSync(LOCK_FILE, 'utf8'));
    if (pid && pid !== process.pid) {
      try {
        process.kill(pid, 0);
        console.error(`dig-fetch is already running (pid ${pid}). Stop it first (or remove ${LOCK_FILE} if stale).`);
        process.exit(1);
      } catch (e) {
        if (e.code === 'EPERM') { console.error(`dig-fetch is already running (pid ${pid}).`); process.exit(1); }
      }
    }
  } catch { /* no lock */ }
  fs.writeFileSync(LOCK_FILE, String(process.pid));
}

function releaseLock() {
  try { if (fs.readFileSync(LOCK_FILE, 'utf8') === String(process.pid)) fs.unlinkSync(LOCK_FILE); } catch { /* ignore */ }
}

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('dig-fetch stopping.');
  try { await ctx?.close(); } catch { /* ignore */ }
  releaseLock();
  process.exit(code);
}

const HELP = `dig-fetch — Playwright fetch queue

  node dig-fetch.mjs              start the watcher (polls queue/ every 10 s)
  node dig-fetch.mjs --setup      open the browser to accept cookie banners / log in, then exit

Options:
  --root DIR          fetch folder (default: "${DEFAULT_ROOT}")
  --profile DIR       browser profile (default: ~/.dig-fetch-profile)
  --no-auto-consent   don't click "Accept all" on news-site cookie banners
  --once              process whatever is queued, then exit
  --delay MIN-MAX     seconds between page loads (default 8-15)
  --headless          run without a window (testing only)
`;

async function main() {
  if (args.help) { console.log(HELP); return; }
  for (const d of [ROOT, QUEUE, OUT, DONE, PROFILE]) fs.mkdirSync(d, { recursive: true });
  acquireLock();
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  log(`dig-fetch starting — watching ${QUEUE}`);
  ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: HEADLESS,
    viewport: { width: 1366, height: 900 },
    locale: 'en-GB',
  });
  ctx.on('close', () => { if (!shuttingDown) { log('Browser was closed.'); shutdown(0); } });

  if (args.setup) {
    const p = await getPage();
    await p.goto(GOOGLE_HOME, { waitUntil: 'domcontentloaded' }).catch(() => {});
    log('Setup: accept cookie banners and log in to any subscriptions in this window.');
    log('Press Enter here (or close the browser) when done.');
    const key = enterKey();
    while (!key.pressed()) await sleep(500);
    key.close();
    if (await hasGoogleConsentCookie()) fs.writeFileSync(CONSENT_MARKER, new Date().toISOString() + '\n');
    return shutdown(0);
  }

  if (!fs.existsSync(CONSENT_MARKER)) await firstRunConsent();

  const broken = new Set();
  while (!shuttingDown) {
    await waitWhileCaptchaFlag();
    const jobs = (await listQueue()).filter((j) => !broken.has(j.name));
    for (const job of jobs) {
      if (shuttingDown) break;
      try {
        await processJob(job);
      } catch (e) {
        log(`Job ${job.name} failed: ${e.message} (skipped until restart)`);
        broken.add(job.name);
      }
    }
    if (ONCE) { if (!jobs.length) break; continue; }
    await sleep(POLL_MS);
  }
  return shutdown(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main().catch((e) => {
    log('Fatal:', e.stack || e.message);
    releaseLock();
    process.exit(1);
  });
}
