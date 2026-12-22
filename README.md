# Focus Flower 🌸

A study and work timer that can watch your focus through the webcam, suggests breaks, and grows a
particle flower whose petals are the points you recall (or the tasks you finish).

## Run it
1. Install [Node.js](https://nodejs.org) 20.19 or newer (22.12+ if you use 22).
2. In this folder, run `npm start`. It installs everything and opens http://localhost:5173.

The first run shows a short tutorial (nothing in it is saved). Pick **📷 Focus check (camera)** and allow the camera, or **⏱ Timer only**, which never opens it.

## Privacy
Video is processed in the browser and never saved or uploaded. The two AI models (face and phone) are downloaded once by `npm start` and served by the app itself
(if that download fails, the app loads them from Google's storage; `node scripts/fetch-models.mjs` retries). MediaPipe's usage telemetry is blocked.
Sessions are stored in this browser only: use **Garden → Export backup** to keep a copy.

## Study
- Type a topic, pick Screen / Paper / Lecture / Coding and Pomodoro or Flowtime (under **Options**).
- The flower grows while you focus and greys when you drift. Eye breaks every 20 minutes; Flowtime suggests a break when you look tired.
- At the end, write what you remember, one point per line. Each point becomes a petal.
- The **Garden** flowers wilt when a topic is due for revision (1, 3, 7, 14, 30, 60 days). Revise to revive them.

## Work
- Type what you're working on, add tasks, start. Open timer, Flowtime or Pomodoro.
- Only leaving your desk is flagged (tick *Single screen* to flag looking away too; phone detection is off by default).
- **Meeting** and **Away** release the camera and pause the focus clock. **Interruption** logs who broke your flow, without penalty.
- Wrap up, then see **Today**: timeline, 7-day chart, goals, standup draft, Markdown / CSV export and **Done for today**.

## What the camera notices
| Signal | How | Counts after |
|---|---|---|
| Away from desk | no face | 6 s (Work: 30 s, adjustable) |
| Looking away (Study) | head turn from your calibrated pose | 8-10 s; 15-25 s in Lecture / Coding |
| Looking down | allowed in Paper mode | |
| Eyes closing | eyes under 62% of your open value | 1.5 s |
| Tired | time with eyes closed, yawns, blink rate | 20 s |
| Phone in hand | object detection, 2 of the last 4 checks | 3-4 s |

## Good to know
- Keys: press `?`. Timing keeps running accurately in a background tab, and a reload lets you resume.
- **Pop-out widget** (`W`, Chrome / Edge 116+): a small always-on-top timer.
- **Slow laptop?** Options → Performance is *Auto*: it lowers flower detail and camera checks as needed. At the lowest two levels phone detection is off. *Battery saver* forces the lightest one.

## Music
Press `P`. Built-in white / pink / brown noise and your own files always work. The bundled track list (`music/library.json`, credits in `music/CREDITS.md`)
needs the audio files in `music/tracks/`, which are not in git. They are Ogg Opus, which older iPhones and Safari may not play.

## Build and publish
`npm run build` writes an installable, offline-capable app to `dist/`; `npm run preview` serves it.
`dist/` has no music tracks: host a `tracks/` folder (with `music/CREDITS.md`) somewhere else and build with `VITE_MUSIC_BASE=<its URL ending in />`.

## Tests
- `npm test`: unit tests, no browser.
- The browser tests need Playwright installed globally (`NODE_PATH=$(npm root -g)`), a server (`BASE_URL=http://localhost:5173`) and, for `e2e`, fake webcam clips (`FACE_Y4M` and `EMPTY_Y4M`, or `CLIP_DIR`).
- `npm run e2e` (add `OFFLINE=1` against `npm run preview`), `npm run sim` (a simulated work day), `npm run perf` (see the top of `tests/perf.cjs`).
- `?debug` exposes `window.__ff` for the tests (always on in dev).

## Code map
`src/main.js` boots; screens and the timer engine are in `src/app/`. `src/flower.js` draws the flower, `src/detector.js` + `src/vision.worker.js` do the camera,
`src/music/` the player, `src/worklog.js` the work-log maths, `src/store.js` saving. `sw/sw.template.js` + `vite.config.js` build the service worker.
