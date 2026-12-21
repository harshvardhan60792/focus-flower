# Focus Flower 🌸

A study timer that watches your focus through the webcam, suggests breaks when you're tired,
and grows a particle flower whose petals are the points you recall at the end.

## Run
1. Install Node.js 18 or newer.
2. In this folder: `npm start` (installs, then opens http://localhost:5173).
3. Allow the camera when the browser asks. Look at the screen for 3 seconds while it calibrates.

Needs internet the first time it loads the two AI models (face + phone). Nothing is uploaded:
all video is processed in the browser and never saved. Your sessions are stored in this browser only;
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

## Files
- `src/ticker.worker.js`, `src/widget.js`: background ticker and the pop-out widget
- `src/detector.js`: webcam focus detection
- `src/flower.js`: the particle flower
- `src/main.js`: screens, timer, recall, garden
- `src/store.js`: saving and spaced-repetition schedule
- `src/audio.js`: pink noise and chimes
