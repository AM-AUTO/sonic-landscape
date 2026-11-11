# dig-fetch

A Playwright fetch queue for the Dirt Is Good research. Drop `.txt` jobs into a queue folder and it fetches each line in a visible Chromium window, then saves the results.

```
/Users/pete/Downloads/Dirt is Good /fetch/      ← note the space after "Good"
├── queue/      put job .txt files here
├── out/        results: out/<jobname>/…  (and out/CAPTCHA.flag if it stops)
├── done/       finished job files are moved here
└── watcher.log
```

The folders are created on first start.

## Start

You need Node 18 or newer (`brew install node`). To start the watcher:

```bash
"/path/to/tools/dig-fetch/start.sh"
```

The first time, this installs Playwright and Chromium. Then it opens Google so you can accept the cookie banner. It carries on by itself once the choice is made, or you can press Enter. After that it polls `queue/` every 10 seconds. Press Ctrl-C (or close the browser window) to stop it.

`node dig-fetch.mjs --setup` opens the same browser profile without fetching anything. Use it to accept news-site cookie banners or log in to subscriptions (Times, FT, Telegraph…). Logins are kept in `~/.dig-fetch-profile`.

## Jobs

Put one item per line in a `.txt` file. Blank lines and lines starting with `#` are ignored.

```
g: "dirt is good" persil campaign
g: site:theguardian.com messy play
https://www.bbc.co.uk/news/articles/...
www.reddit.com/r/Parenting/comments/...
```

Item `n` is the nth non-blank, non-comment line. Results for `queue/foo.txt` go in `out/foo/`:

| Item | Files |
|---|---|
| `g: terms` | `n.json` (title, url, source, date, snippet, position, key_source for each organic result, plus `other_links` from top-stories/discussion boxes) and `n.md` (readable; ★ marks key sources) |
| URL | `n.md` (visible `innerText` with a header) and `n.png` (full-page screenshot) |
| key-source URL that comes back weak | also `n.backup.json` / `n.backup.md` (see below) |
| every job | `index.md` (status of each item) and `_progress.json` |

**Key sources** are theguardian.com, bbc.co.uk, bbc.com, thetimes.com, thetimes.co.uk, telegraph.co.uk, dailymail.co.uk, ft.com, inews.co.uk, independent.co.uk and reddit.com. The page itself is always the main capture. A Google results page is fetched only as a **backup**, and only when a key-source URL fails, returns an HTTP error, shows paywall or block text, or has almost no text. The backup search is `site:<domain> <words from the URL slug>`, or the URL itself when the slug has no words.

**Pacing and politeness.** There is a random 8–15 s gap between every page load, including backup searches. The watcher clicks "Accept all" on news-site cookie banners (turn this off with `--no-auto-consent`). It never touches Google's banner, which you choose yourself.

**CAPTCHA.** If one appears (Google `/sorry/`, reCAPTCHA, hCaptcha, Cloudflare, DataDome…), the watcher writes `out/CAPTCHA.flag` with the details and stops, leaving the page open. Solve it or wait, then delete the flag. It resumes from the same item. If you re-queue a job file with the same name, items already marked ok are skipped and errors are retried.

**Google `num=20`.** Google has largely stopped honouring `num`, so you may get about 10 results per search.

## Start at login (launchd)

```bash
"/path/to/tools/dig-fetch/launchd.sh" install
```

This installs `~/Library/LaunchAgents/local.dig-fetch.plist`, which starts the watcher at login and restarts it if it crashes, but not after a clean stop. Logs go to `~/Library/Logs/dig-fetch.log`. You can also use `launchd.sh status` and `launchd.sh uninstall`.

- **Run it once from Terminal first** so you can accept the Google cookie banner. Under launchd there is no Terminal to press Enter in. It still waits for the banner choice, though.
- **macOS privacy:** `~/Downloads` is protected. Started by launchd, `node` may be refused access (`EPERM` / "Operation not permitted" in the log). If so, open System Settings → Privacy & Security → Full Disk Access, click +, and add the real node binary (`realpath "$(which node)"`, e.g. `/opt/homebrew/Cellar/node/<ver>/bin/node`). Then run `launchd.sh install` again.
- Only one copy can run at a time (it shares the browser profile). Stop the agent before running it by hand.

## Options

```
--root DIR          fetch folder (default "/Users/pete/Downloads/Dirt is Good /fetch")
--profile DIR       browser profile (default ~/.dig-fetch-profile)
--no-auto-consent   don't click news-site cookie banners
--once              process what's queued, then exit
--delay MIN-MAX     seconds between page loads (default 8-15)
--setup             open the profile for manual logins / banners, then exit
```

`DIG_FETCH_ROOT` and `DIG_FETCH_PROFILE` environment variables work too.
