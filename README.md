# Focus Flower 🌸

A study timer that watches your focus through the webcam, suggests breaks when you're tired,
and grows a particle flower whose petals are the points you recall at the end.

## Run
1. Install Node.js 18 or newer.
2. In this folder: `npm start` (installs, then opens http://localhost:5173).
3. Allow the camera when the browser asks (or pick **⏱ Timer only** above Start: no camera is ever opened). Look at the screen for 3 seconds while it calibrates.

The two AI models (face + phone) are downloaded **once at install** (`npm install` runs `scripts/fetch-models.mjs` into `public/models/`) and served by the app itself, so at run time nothing is requested from other servers.
The production build is an installable, **offline-capable PWA** (`npm run build && npm run preview`): after the first load the app, wasm and models work with no network.
(If the models could not be downloaded at install, the app falls back to Google's storage URLs; run `node scripts/fetch-models.mjs` to fetch them later.)
Nothing is uploaded: all video is processed in the browser and never saved; MediaPipe's built-in usage telemetry is blocked. Your sessions are stored in this browser only;
use **Garden → Export backup** to keep a copy.

## How a session works
1. **Setup:** topic, goal, study type (Screen / Paper / Lecture / Coding), timer (Pomodoro or Flowtime).
2. **Focus:** the flower grows only while you're focused. Distractions grey it out and pause growth.
3. **Breaks:** Pomodoro = fixed; Flowtime = when you choose or when the webcam sees you're tired (break = 1/5 of work time). 20-20-20 eye breaks every 20 min.
4. **Brain dump:** write what you remember, one point per line. Each point becomes a petal.
5. **Reflection:** automatic summary of distractions and one tip.
6. **Garden:** flowers wilt when the topic is due for revision (1, 3, 7, 14, 30, 60 days). Revise = recall again, compare with old points, flower revives.

## What the webcam detects
| Signal | Method | Counts after |
|---|---|---|
| Away from desk | No face (MediaPipe Face Landmarker) | 6 s |
| Looking away | Head turn vs. your calibrated pose | 8-10 s |
| Looking down | Allowed in Paper mode; 15-25 s grace in Lecture / Coding | |
| Eyes closing | Eye Aspect Ratio below 62% of your open-eye value | 1.5 s |
| Tired | % time eyes closed (PERCLOS), yawns, blink rate | sustained 20 s |
| Phone in hand | COCO-SSD "cell phone" in 2 of last 4 checks | 3-4 s |

## Working in the background
- Timing uses real clock time and runs in a Web Worker (`src/ticker.worker.js`), so it stays accurate when the tab is hidden.
- Tab title and icon show the timer and your state. Desktop notifications fire for breaks, eye breaks, tiredness and long distractions (allow them when asked).
- **Pop-out widget** (button or key `W`, Chrome/Edge 116+): small always-on-top window with the flower, timer and Pause / Break / Finish.
- The live session autosaves every 5 s; after a reload you can Resume, Finish & recall, or Discard.
- If another app (Zoom/Meet) takes the camera, time stops counting as focused until you press Retry camera.

## Work mode (Home → Study | Work)
Built to run in the background all day while you code, write, email and attend meetings.
- **Setup:** what you're working on, a quick task list (reorder with ↑ ↓; unfinished tasks from earlier work sessions appear as suggestions, and your "next step" is shown as a reminder). Timer: **Open** (counts up, no forced breaks; gentle suggestion after ~60 min or when tired), Flowtime, or Pomodoro.
- **Detection (multi-monitor friendly):** only "Away from desk" (no face for 30 s, configurable) is flagged. Phone detection is off by default; "looking away" and "eyes closing" are never flagged unless you tick *Single screen* (then looking away counts after 20 s).
- **Meeting (key M / button / widget):** pauses detection and releases the camera, counted as *Meeting* time; the flower neither grows nor greys. If another app takes the camera you're offered meeting mode.
- **Interruption (key I / button / widget):** logs it (optionally colleague / call / chat / other). Not a penalty: for 90 s after, leaving or looking away isn't counted against you.
- **Tasks:** current task in the HUD and widget; click it (or ✓ in the widget) to mark done and move to the next.
- **Wrap-up:** tick tasks, write what you got done (prefilled), set the next step. Petals = done tasks + note lines.
- **Today:** timeline, daily totals, 7-day chart, *Copy as Markdown*, *Export CSV*, and a Yesterday / Today / Blockers standup draft. Work flowers live here and never wilt; the Garden is for study only.
- Yawn detection (both modes) ignores talking/eating: it needs a long open mouth (>2.5 s, or >1.5 s with narrowed eyes) and no rapid open/close.

## Performance
Options → **Performance**: Auto (default) / High / Balanced / Battery saver (potato). Replaces the old "Low power" switch (it becomes Battery saver).
Auto picks a level (Ultra, High, Medium, Low, Potato) from cores, memory and a short benchmark, drops it when drawing gets expensive or the page stalls, and raises it again slowly, never above where it started (`src/app/quality.js`).
Lower levels draw fewer, bigger particles at a lower frame rate and resolution (Potato: a still flower refreshed every couple of seconds), check the camera less often on smaller frames, switch off the mirror, blur and transitions, and at Low / Potato **do not run phone detection**.
Benchmark against the production build: `npx vite build && npx vite preview --port 5190`, then `npm run perf` (see the top of `tests/perf.cjs`).

## Data safety
- Unreadable saved data is never silently overwritten: the raw text is kept as `focusflower.sessions.v1.corrupt.<time>` and you get a toast.
- Failed saves (e.g. storage full) show a toast. A copy of your sessions is kept automatically once a day (last 3 days): **Garden → Restore from automatic backup**.
- Home reminds you once a week to export a backup (dismissable). CSV export includes a UTF-8 BOM so Excel shows accents correctly.
- Streak: a day counts only with at least 5 focused minutes (study + work combined). Durations under a minute show seconds.

## Tests
- `node tests/unit.mjs`: pure functions (durations, streak).
- `BASE_URL=http://localhost:5182 npm run e2e`: Playwright regression (study / work / resume / gap / away / data safety; `OFFLINE=1` against `vite preview` adds the offline test). Uses a fake webcam clip (`FACE_Y4M`, `EMPTY_Y4M`, or `CLIP_DIR`). Open the app with `?debug` to get `window.__ff` (always on in dev).

## Files
- `src/main.js`: bootstrap only; the app lives in `src/app/` (`state` shared state + settings, `session` timer engine, `setup` home forms, `study` recall / reflect / bloom / revise, `work` tasks + wrap-up, `today`, `garden`, `render` canvas loop + mirror, `ui` helpers, `chrome` title / favicon / notifications, `breaks`, `gap`, `widgetui`, `backup`, `nav`)
- `vite.config.js` + `sw/sw.template.js`: build step that writes `dist/sw.js` with the precache list
- `scripts/`: `copy-wasm`, `fetch-models`, `make-icons` (draws the PNG icons, no dependencies)
- `src/worklog.js`: work-log maths, Markdown, CSV, standup text
- `src/ticker.worker.js`, `src/widget.js`: background ticker and the pop-out widget
- `src/detector.js`: webcam focus detection state machine (main thread)
- `src/vision.worker.js`, `src/vision-shared.js`: face landmarks + phone model in a Web Worker (falls back to the main thread if workers / `createImageBitmap` are missing)
- `src/flower.js`: the particle flower
- `src/app/quality.js`: performance levels and the adaptive quality manager
- `src/store.js`: saving and spaced-repetition schedule
- `src/audio.js`: white / pink / brown noise and chimes
- `src/music/`: player, Music sheet and your own files; `src/config.js` sets `MUSIC_BASE`; `src/app/tutorial.js`: first-run tutorial

## Round 3 additions
- **Away / Lunch** (button or `L`, HUD + widget): releases the camera, logged as away time, the flower neither grows nor greys and the phase clock holds still.
- **Sleep / long gaps:** if the computer sleeps (or no usable camera frames arrive for 10 min) you get "You were away 2h 03m: Count as break / Discard / Keep as focused". Default is discard.
- Sessions crossing midnight are split across days by wall-clock overlap (Today, 7-day chart, standup, weekly report). The day streak counts study and work days.
- **Daily focus goals** (Today → Daily focus goal, default 4 h work / 2 h study): ring on Today, line on the 7-day chart, "2h 10m / 4h" in the widget.
- **Copy weekly report (Markdown)** on Today. CSV cells starting with `= + - @` are quoted with `'`.
- **More options** hides advanced toggles; **Low power** = 2 Hz detection, no mirror, lighter flower. Detection and the phone check also stretch themselves on slow CPUs so they stay near 10% / 4% of one core.
- Start again chip per mode, remembered mode/settings, notification explainer, first-run widget tip.

## Round 4 additions
- Face + phone inference runs in a Web Worker on 320px frames; main-thread CPU roughly halved. The worker switches from the GPU to the CPU delegate if the GPU is slow.
- Pop-out widget redesigned: scales from 200x260 to 360x480+, icon buttons with tooltips, daily-goal bar.
- New seedling look (two seed leaves and a glowing bud) before the flower grows; work-mode home flower uses work words.
- Session flower draws at ~12 fps (10 in Work) and the webcam ASCII mirror uses a glyph atlas, to save CPU.

## Round 5b: design + daily-use features
- **Session:** the flower is the hero (~half the viewport height, centred); the HUD is a slim bar underneath (48 px clock, three stats, icon buttons with tooltips: Break, Away, Meeting, Interruption, Noise, Pop-out, Pause). The ASCII camera mirror is **off by default** (Options → *Show camera mirror*, or key `C`); when on it is a small rounded card whose edge takes the status colour.
- **Seedling:** finer, softer particles while young; two small seed leaves low on the stem that fade out as true leaves appear; bud with a soft glow.
- **First run:** 3-step walkthrough (Study/Work + what you're doing; private on-device webcam + widget; write what you remember → petals). Skippable, remembered. The home form shows only the mode switch, the main field, tasks (Work) and Start; everything else sits under **Options** with a one-line summary ("Pomodoro 25/5 ×2 · screen · webcam on"). All choices are remembered.
- **Keys:** `N` new session (last intent prefilled, not during a running session), `?` shortcuts sheet, `Esc` closes dialogs, `Enter` in the main field starts. In a session: `Space` pause, `B` break, `L` away, `W` widget, `C` mirror, Work: `M` meeting, `I` interruption, `D` task done.
- **Break overlay:** *Back to focus* (primary) and *Finish session* (finishes straight to recall / wrap-up).
- **End of day:** Today → **Done for today** (also offered once per day by a toast after a session that ends after 17:00): totals, everything you completed, pick up to 3 highlights, *Tomorrow's first task* (prefills the next Work session), Copy standup. Saved per day (`focusflower.reviews.v1`) and listed in the weekly report.
- **Save image:** bloom screen and garden cards export a 1080×1350 PNG (flower with petal words, topic, date, focused time, small mark), rendered offscreen at high particle density.
- **Streak freeze:** one automatic freeze per Monday–Sunday week bridges a single missed day (shown as ❄). Optional **evening reminder** (Options): one notification/toast at your chosen time if under 5 focused minutes today (works while the app / PWA is open).
- Toasts disappear after at most 4 s and never follow you to another screen.

## Round 6: CPU + prettier flower
- **CPU:** the flower canvas now covers only the box the flower occupies (not the whole window) and is drawn at half internal resolution (the browser smooths it up, which also makes each particle a soft dot). A software canvas is copied to the compositor every frame ("Commit" on the main thread), so its area was the main cost. Main thread on the session screen dropped from ~19% to ~12% (half-grown flower, 1440x900) and total Chromium CPU from ~47% to ~33%.
- **Look:** petal edges and the core get a soft round glow sprite; particles are brighter; denser renders (share image) are dimmed so they do not white out.
- **Words:** one phrase per outer petal, written glyph by glyph along the petal's centre line continued past the tip, so text never sits on the particles. Back-facing petals fade; long phrases end in an ellipsis; a bounding-circle collision check shortens, pushes outward or drops a phrase into a legend line under the flower (bloom screen) or under the image (share). Words show only once growth is at least 60%. The bloom screen lifts the camera a little and slows the spin while words show; the share image uses a fixed front-facing view. Reduced motion: no spin or sway, as before.

## Round 7: honest numbers + quieter reminders
- **Next step** is the newest *unacknowledged* next step across all work sessions (a later session without one no longer hides it). "Add as task" / "Got it" acknowledge it; starting a session does not.
- **Break reminders (Work, Open / Flowtime):** one desktop notification per focus stretch; repeats are quiet in-app cards (after 60, then +90, then every +120 min) that say how long you have really been going. Actions: *Take break*, *Snooze 30 min*, *Not today* (off until tomorrow). A break or time away starts a new stretch.
- **Camera coverage:** seconds where the camera was on but gave no reading (calibrating, not responding, busy) are tracked. Below 90% the reflect / wrap-up / bloom / Today timeline say "Camera tracked 62% of this session"; below 50% there is no "Strong session", only a neutral note to check the camera. The focus score is over tracked time and says so.
- **Meeting and Away** both freeze the focus clock; the HUD, tab title and widget show a separate timer ("📞 Meeting 23:10", "🍴 Away 41:02") and where the focus clock is paused.
- **Reconciliation:** every session line shows where the wall clock went (focused + meetings + away + breaks + not counted = on the clock). Discarded sleep gaps appear in Today as a muted "Away (not counted) 40m" row.
- Streak freeze also bridges *yesterday* while today is still empty. Loading says "Preparing camera…"; "Camera not responding" only appears after the models loaded and the session is past its first 20 s.
- Focus returns to the opener after closing ?, break, gap card, end-of-day; Study / Work tabs use a roving tabindex (arrows, Home, End).
- One duration format (`40s`, `45m`, `3h 15m`) and one locale-aware date format ("Mon, 21 Dec"). Widget: *Back to focus* during a break. After 17:00 the wrap-up and bloom offer *Done for today*.
- Tests: `node tests/unit.mjs`, `npm run e2e` (new flows `round7`, `meeting`, `nextstep`), `npm run sim` (time-simulated work day + low camera coverage; needs `?debug` and a server).

## Round 8: camera is a choice
- **Home (Study and Work):** above Start, a 2-option control: **📷 Focus check (camera)** | **⏱ Timer only**, remembered per mode, with a one-line explanation. Timer only never calls `getUserMedia`; focus time is counted on trust. The Start button reads "Start timer".
- **Mid-session switch:** camera icon in the HUD and in the pop-out widget, key **K** (listed in `?`). Off releases the webcam immediately (status "Timer only", grey dot); on runs "Preparing camera…" and calibration again. Camera coverage only counts time the camera was meant to be on, so switching to timer only adds no low-coverage warning.
- In timer-only mode the ASCII mirror and energy meter are hidden, and break suggestions are time-based only.
- First-run step 2 mentions Timer only.

## Round 10: music + interactive tutorial
- **Music** (top bar, session bar, pop-out widget; key `P`): categories, shuffle, loop, volume, sleep timer, fade during breaks, white / pink / brown noise mixed with a track, your own files (IndexedDB) and playlists, ⬇ per-track offline copies (Cache API), lock-screen controls (Media Session), and a Credits list (required by the CC-BY / BY-SA licences).
- **Track files are not in the app or in git.** Put them in `music/tracks/`; dev and preview serve them at `/music/tracks/`. A deployed `dist/` has no tracks: host a `tracks/` folder elsewhere (e.g. a separate GitHub Pages repo, with `music/CREDITS.md`) and build with `VITE_MUSIC_BASE=<its URL ending in />` (`src/config.js`). The list itself is `music/library.json`.
- The files are Ogg Opus: older iPhones / Safari may not play them.
- **Tutorial:** replaces the 3-step walkthrough. Spotlight on the real controls with a fast-forwarded demo session; nothing from it is saved. Skip or `Esc` at any time; replay from Options or the `?` sheet.
