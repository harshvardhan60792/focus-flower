// Webcam focus detector. Everything runs in the browser; no frame leaves the laptop.
//
// Signals:
//   face present       -> MediaPipe Face Landmarker
//   head turned        -> nose position between cheeks / forehead-chin (calibrated)
//   eyes closed        -> Eye Aspect Ratio (EAR), calibrated to your open-eye value
//   blinks, PERCLOS    -> tiredness (PERCLOS = % of time eyes are closed)
//   yawns              -> mouth opening ratio
//   phone in hand      -> COCO-SSD "cell phone" class
// Smoothing: an event only counts after it lasts a few seconds.
// The models run in a Web Worker (src/vision.worker.js) so the page stays smooth; if workers / createImageBitmap
// are unavailable (or the worker fails) the same models run on the main thread (loaded lazily).
import { L_EYE, R_EYE, LM_POS, FRAME_W, FRAME_H, modelsBase, faceModelUrls, cocoModelUrls, firstWorking, blockTelemetry } from './vision-shared.js';

const workerSupported = () => typeof Worker !== 'undefined' && typeof createImageBitmap === 'function';

// How long (seconds) something must last before it counts, per study type.
export const PROFILES = {
  screen:  { away: 6, look: 8,  allowDown: 0,   phone: 3, sleepy: 1.5 },
  coding:  { away: 6, look: 10, allowDown: 25,  phone: 3, sleepy: 1.5 }, // glancing at keyboard / notes is fine
  lecture: { away: 6, look: 10, allowDown: 15,  phone: 3, sleepy: 1.5 },
  paper:   { away: 6, look: 10, allowDown: 1e9, phone: 4, sleepy: 1.5 }, // looking down is the whole point
};

// Work profile: built for multi-monitor desks and office life. By default only "away from desk"
// is flagged. Looking away / down and eyes-closing are never flagged (fatigue is still measured
// so we can suggest a break). With `single` (one screen) looking away is flagged, generously.
export function workProfile({ awaySec = 30, single = false } = {}) {
  return {
    away: Math.max(5, awaySec),
    look: single ? 20 : Infinity,
    allowDown: single ? 40 : Infinity,
    phone: 3,
    sleepy: Infinity,
  };
}

// Yawn gate. A yawn is a LONG, slow mouth opening, so talking / eating / laughing must not count.
//   - mouth must be open (ratio > OPEN) for > 2.5 s, or > 1.5 s with the eyes partly narrowed
//   - if the mouth keeps opening and closing (>= 4 open/close flips in 4 s) you are talking: ignore
export class YawnGate {
  constructor() { this.reset(); }
  reset() { this.openFor = 0; this.counted = false; this.isOpen = false; this.flips = []; this.talking = false; }
  // now: ms, dt: s, mouth: ratio, eyeRatio: current EAR / calibrated EAR (1 = wide open eyes)
  // returns true once at the moment a yawn is recognised
  update(now, dt, mouth, eyeRatio = 1) {
    const open = this.isOpen ? mouth > 0.3 : mouth > 0.45;           // hysteresis for flip counting
    if (open !== this.isOpen) { this.isOpen = open; this.flips.push(now); }
    while (this.flips.length && this.flips[0] < now - 4000) this.flips.shift();
    this.talking = this.flips.length >= 4;
    if (mouth > 0.55 && !this.talking) this.openFor += dt; else this.openFor = 0;
    if (mouth <= 0.3) this.counted = false;
    if (this.counted || this.talking) return false;
    const narrowed = eyeRatio < 0.85;
    if (this.openFor > 2.5 || (this.openFor > 1.5 && narrowed)) { this.counted = true; return true; }
    return false;
  }
}

export class FocusDetector {
  constructor(video) {
    this.video = video;
    this.profile = PROFILES.screen;
    this.modelsReady = false;   // face (and phone) models loaded; kept across sessions
    this.camOn = false;         // camera stream currently live
    this.camError = null;       // 'busy' | 'ended' when the camera is unusable (e.g. a meeting app has it)
    this.phoneEnabled = true;
    this.onCamLost = null;
    this.minGap = 220;          // ms between detection runs (when no gapFn is set)
    this.gapFn = null;          // () => ms, from the quality tier
    this.frameW = FRAME_W;      // width of the frame handed to the model
    this.camSize = [640, 480];  // capture size asked from the camera (applies at the next open)
    this.worker = null;         // vision worker (null = main-thread inference)
    this.gen = 0;               // bumped by reset(); results of older frames are dropped
    this.inflight = false;
    this.reset();
  }

  // True when we can actually run detection on fresh frames.
  get ready() { return this.modelsReady && this.camOn && !this.camError; }

  reset() {
    this.calib = { n: 0, t: 0, ear: 0, yaw: 0, pitch: 0, done: false };
    this.timers = { away: 0, look: 0, down: 0, phone: 0, closed: 0 };
    this.yawnGate = new YawnGate();
    this.closedHist = [];   // [time, closed] for PERCLOS over last 60 s
    this.blinks = [];       // blink timestamps
    this.yawns = [];
    this.phoneHits = [];
    this.eyeWasClosed = false;
    this.eyeClosedAt = 0;
    this.last = performance.now();
    this.gen++; this.lastSent = 0; this.resultAt = performance.now();
    this.lastVT = -1; this.vtAt = performance.now();
    this.state = 'calibrating';
    this.metrics = {};
  }

  // name: a study type, or 'work' (then opts = { awaySec, single })
  setProfile(name, opts) { this.profile = name === 'work' ? workProfile(opts) : (PROFILES[name] || PROFILES.screen); }

  // Forget running timers (not the calibration), e.g. after a meeting or a break.
  clearTimers() {
    this.timers = { away: 0, look: 0, down: 0, phone: 0, closed: 0 };
    this.yawnGate.reset(); this.phoneHits = [];
    this.last = performance.now(); this.lastVT = -1; this.vtAt = performance.now();
    this.gen++; this.resultAt = performance.now();
  }

  setMinGap(ms) { this.minGap = ms; }

  setPhone(on) { this.phoneEnabled = !!on; if (on) this.loadPhone(); }

  // Opens the camera (if needed) and loads models (only once). Safe to call every session.
  async start({ phone = true, onStatus = () => {} } = {}) {
    this.phoneEnabled = phone;
    await this.openCamera(onStatus);
    await this.loadModels(onStatus);
    onStatus('');
    this.loadPhone();                                   // phone model loads in the background
  }

  async openCamera(onStatus = () => {}) {
    this.camError = null;
    if (this.camOn && this.stream?.getVideoTracks().some((t) => t.readyState === 'live')) return;
    onStatus('Opening camera…', 1);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: this.camSize[0], height: this.camSize[1], facingMode: 'user', frameRate: { ideal: 15 } }, audio: false,
      });
    } catch (err) {
      // Camera held by another app (Zoom, Meet, ...)
      this.camError = ['NotReadableError', 'TrackStartError', 'AbortError'].includes(err.name) ? 'busy' : 'missing';
      throw err;
    }
    this.stream = stream;
    this.track = stream.getVideoTracks()[0];
    this.track.addEventListener('ended', () => {
      this.camOn = false; this.camError = 'ended';
      this.onCamLost?.();
    });
    this.video.srcObject = stream;
    await this.video.play();
    this.camOn = true;
    this.lastVT = -1; this.vtAt = performance.now();
  }

  async loadModels(onStatus = () => {}) {
    if (this.modelsReady) return;
    onStatus('Loading face model…', 2);
    if (!this.worker && !this.forceMain && workerSupported()) {
      try { await this.startWorker(); } catch (e) { console.warn('Vision worker unavailable, using main thread', e); this.stopWorker(); }
    }
    if (!this.worker) await this.loadFaceMain();
    this.modelsReady = true;
  }

  startWorker() {
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL('./vision.worker.js', import.meta.url), { type: 'module' });
      let settled = false;
      const fail = (err) => {
        if (!settled) { settled = true; reject(err); }
        else if (this.worker === w) { console.warn('Vision worker died, falling back to main thread', err); this.stopWorker(); this.forceMain = true; this.modelsReady = false; this.loadModels().catch(() => {}); }
      };
      w.onerror = (e) => fail(new Error(e.message || 'worker error'));
      w.onmessageerror = () => fail(new Error('worker message error'));
      w.onmessage = (ev) => {
        const d = ev.data;
        if (d.type === 'ready') { settled = true; this.worker = w; this.delegate = d.delegate; resolve(); }
        else if (d.type === 'fatal') fail(new Error(d.message));
        else this.onWorkerMsg(d);
      };
      w.postMessage({ type: 'init', wasmBase: new URL('wasm', document.baseURI).href, modelsBase: modelsBase(), phone: false });
    });
  }

  stopWorker() { try { this.worker?.terminate(); } catch { /* ignore */ } this.worker = null; this.inflight = false; this.phoneBusy = false; this.phoneReady = false; this.phoneLoading = false; }

  onWorkerMsg(d) {
    if (d.type === 'result') {
      this.inflight = false;
      if (this.inflightGen !== this.gen) return;           // frame was captured before a reset(): ignore it
      this.onResult(d.lm, d.ms);
    } else if (d.type === 'phone') {
      this.phoneBusy = false;
      if (d.skipped) return;
      this.phoneMs = this.phoneMs ? this.phoneMs * 0.7 + d.ms * 0.3 : d.ms;
      this.pushPhone(d.bbox ? [d.bbox[0] * this.video.videoWidth / d.w, d.bbox[1] * this.video.videoHeight / d.h, d.bbox[2] * this.video.videoWidth / d.w, d.bbox[3] * this.video.videoHeight / d.h] : null);
    } else if (d.type === 'delegate') { this.delegate = d.delegate; this.runMs = 0; }
    else if (d.type === 'phoneReady') { this.phoneReady = true; this.phoneLoading = false; }
    else if (d.type === 'phoneFailed') { this.phoneFailed = true; this.phoneLoading = false; console.warn('Phone detection unavailable', d.message); }
  }

  async loadFaceMain() {
    if (this.face) return;
    blockTelemetry();
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
    const make = (delegate) => firstWorking(faceModelUrls(modelsBase()), (u) =>
      FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: u, delegate }, runningMode: 'VIDEO', numFaces: 1 }));
    try { this.face = await make('GPU'); }
    catch { this.face = await make('CPU'); }
  }

  // The phone model is big; it must never delay calibration, so it loads in the background.
  loadPhone() {
    if (!this.phoneEnabled || this.phoneModel || this.phoneReady || this.phoneFailed || this.phoneLoading) return;
    this.phoneLoading = true;
    if (this.worker) { this.worker.postMessage({ type: 'phone', on: true }); return; }
    (async () => {
      try {
        const tf = await import('@tensorflow/tfjs');
        const cocoSsd = await import('@tensorflow-models/coco-ssd');
        await tf.ready();
        this.phoneModel = await firstWorking(cocoModelUrls(modelsBase()), (u) => cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: u }));
      } catch (e) {
        this.phoneFailed = true;
        console.warn('Phone detection unavailable', e);
      }
      this.phoneLoading = false;
    })();
  }

  get phoneAvail() { return !!(this.phoneModel || this.phoneReady); }

  // Stops the camera only. Models stay loaded so the next session starts fast.
  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.track = null;
    this.camOn = false; this.inflight = false;
  }

  // Call from the ticker (~5 Hz is enough). Returns { state, fatigue, metrics }.
  // With the worker, this only requests a frame when one is due; the state machine runs when the result arrives.
  update() {
    const now = performance.now();
    if (this.camError || (this.camOn && this.track && (this.track.readyState === 'ended' || this.track.muted))) {
      // Camera taken by another app: don't pretend we can see you.
      if (!this.camError && this.track?.readyState === 'ended') this.camError = 'ended';
      this.state = this.camError ? 'camBusy' : 'unknown';
      this.last = now;
      return this.snapshot();
    }
    if (!this.ready) return this.snapshot();
    if (this.worker && now - this.resultAt > 6000 && this.state !== 'unknown') this.state = 'unknown';   // worker silent
    // Up to ~5 runs per second (fewer on weak machines, hidden pages or under load: see quality.js). On a slow CPU (no GPU
    // delegate) the gap also stretches so detection never uses more than ~10% of one core. Calibration stays brisk.
    let base = this.gapFn ? this.gapFn() : this.minGap;
    if (!this.calib.done) base = Math.min(base, 350);
    const gap = Math.max(base, Math.min(1000, (this.runMs || 0) / 0.10));
    const since = this.worker ? now - this.lastSent : now - this.last;
    if (since < gap - 40) return this.snapshot();           // the ticker runs at about this period: allow for its jitter
    if (this.worker && this.inflight) {
      if (now - this.lastSent > 8000) { this.inflight = false; }   // lost frame: don't stall forever
      else return this.snapshot();
    }

    // Frozen frames (stream stalled): never count them as "focused".
    const vt = this.video.currentTime;
    if (vt !== this.lastVT) { this.lastVT = vt; this.vtAt = now; }
    if (this.video.readyState < 2 || now - this.vtAt > 2500) {
      this.state = 'unknown';
      if (this.worker) this.last = now;
      return this.snapshot();
    }

    if (this.worker) { this.sendFrame(now); return this.snapshot(); }

    const t0 = performance.now();
    const res = this.face.detectForVideo(this.video, now);
    const took = performance.now() - t0;
    const lm = res.faceLandmarks?.[0];
    let packed = null;
    if (lm) { packed = new Float32Array(Object.keys(LM_POS).length * 2); for (const id in LM_POS) { const i = LM_POS[id]; packed[2 * i] = lm[id].x; packed[2 * i + 1] = lm[id].y; } }
    this.onResult(packed, took);
    // Phone check on the main thread (fallback): budgeted below
    if (this.phoneDue(now)) {
      this.phoneBusy = true; this.phoneAt = now;
      const p0 = performance.now();
      this.phoneModel.detect(this.video, 6, 0.45).then((preds) => {
        this.phoneMs = this.phoneMs ? this.phoneMs * 0.7 + (performance.now() - p0) * 0.3 : performance.now() - p0;
        const p = preds.find((x) => x.class === 'cell phone');
        this.pushPhone(p ? p.bbox : null);
      }).catch(() => {}).finally(() => { this.phoneBusy = false; });
    }
    return this.snapshot();
  }

  // The phone model is heavy: every 3 s on a fast machine, stretched so it stays under ~4% of one core (2% low power).
  phoneDue(now) {
    if (!this.phoneEnabled || !this.phoneAvail || this.phoneBusy || !this.metrics.face) return false;
    const phoneGap = Math.max(3000, Math.min(9000, (this.phoneMs || 0) / 0.04));
    return now - (this.phoneAt || 0) > phoneGap;
  }

  pushPhone(bbox) {
    this.phoneHits.push(bbox ? 1 : 0);
    if (this.phoneHits.length > 3) this.phoneHits.shift();
    this.metrics.phoneBox = bbox;
  }

  // Grab a small copy of the current video frame and hand it (transferred, not copied) to the worker.
  sendFrame(now) {
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    if (!vw || !vh) return;
    const rw = Math.min(this.frameW, vw), rh = Math.round(rw * vh / vw);
    const phone = this.phoneDue(now);
    if (phone) { this.phoneBusy = true; this.phoneAt = now; }
    this.inflight = true; this.lastSent = now; this.inflightGen = this.gen;
    createImageBitmap(this.video, { resizeWidth: rw, resizeHeight: rh, resizeQuality: 'low' }).then((bitmap) => {
      this.bitmapFails = 0;
      if (!this.worker) { bitmap.close(); return; }
      this.worker.postMessage({ type: 'frame', ts: now, bitmap, phone }, [bitmap]);
    }).catch(() => {
      this.inflight = false; if (phone) this.phoneBusy = false;
      if (++this.bitmapFails >= 3) {                       // createImageBitmap(video) not working here: do it on the main thread
        console.warn('createImageBitmap failed, using main-thread inference');
        this.stopWorker(); this.forceMain = true; this.modelsReady = false; this.loadModels().catch(() => {});
      }
    });
  }

  // Runs the state machine on one set of landmarks (packed x,y pairs in LM order, or null = no face).
  onResult(packed, took) {
    const now = performance.now();
    this.resultAt = now;
    const dt = Math.min(3, (now - this.last) / 1000);    // real elapsed time, robust from 5 Hz down to <1 Hz
    this.last = now;
    this.runMs = this.runMs ? this.runMs * 0.85 + took * 0.15 : took;
    const w = this.video.videoWidth, h = this.video.videoHeight;
    const T = this.timers;
    const m = this.metrics;
    m.face = !!packed;

    if (packed) {
      const P = (i) => { const k = LM_POS[i]; return { x: packed[2 * k] * w, y: packed[2 * k + 1] * h }; };
      const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const ear = (idx) => {
        const [p1, p2, p3, p4, p5, p6] = idx.map(P);
        return (d(p2, p6) + d(p3, p5)) / (2 * d(p1, p4));
      };
      const e = (ear(L_EYE) + ear(R_EYE)) / 2;
      const nose = P(1), lc = P(234), rc = P(454), top = P(10), chin = P(152);
      const yaw = (nose.x - lc.x) / (rc.x - lc.x) - 0.5;     // 0 = facing camera
      const pitch = (nose.y - top.y) / (chin.y - top.y);      // bigger = looking down
      const mouth = d(P(13), P(14)) / d(P(78), P(308));

      // Calibration: first ~3 s of looking at the screen sets your personal baseline.
      const C = this.calib;
      if (!C.done) {
        C.n++; C.t += Math.min(dt, 1); C.ear += e; C.yaw += yaw; C.pitch += pitch;
        if (C.t >= 3 && C.n >= 8) {
          C.ear /= C.n; C.yaw /= C.n; C.pitch /= C.n; C.done = true;
        }
        this.state = 'calibrating';
        Object.assign(m, { ear: e, yaw, pitch, mouth });
        return;
      }

      const dYaw = yaw - C.yaw, dPitch = pitch - C.pitch;
      const closed = e < C.ear * 0.62;
      const turned = Math.abs(dYaw) > 0.17 || dPitch < -0.09;  // sideways or up
      const down = dPitch > 0.08;
      Object.assign(m, { ear: e, earBase: C.ear, dYaw, dPitch, mouth, closed });

      // Blinks vs. long closures
      if (closed && !this.eyeWasClosed) this.eyeClosedAt = now;
      if (!closed && this.eyeWasClosed && now - this.eyeClosedAt < 400) this.blinks.push(now);
      this.eyeWasClosed = closed;
      T.closed = closed ? T.closed + Math.min(dt, 0.8) : 0;      // a single blink caught at a low rate must not count as sleep

      if (this.yawnGate.update(now, Math.min(dt, 1), mouth, e / C.ear)) this.yawns.push(now);
      m.talking = this.yawnGate.talking;

      T.away = 0;
      T.look = turned ? T.look + dt : Math.max(0, T.look - dt * 2);
      T.down = down ? T.down + dt : Math.max(0, T.down - dt * 2);
      this.closedHist.push([now, closed ? 1 : 0]);
    } else {
      T.away += dt;
      T.look = T.down = T.closed = 0;
    }

    if (!this.phoneEnabled) this.phoneHits = [];
    const phoneSeen = this.phoneHits.reduce((a, b) => a + b, 0) >= 2;   // 2 of last 3 checks
    T.phone = phoneSeen ? T.phone + dt : 0;

    // Rolling windows
    const cut = now - 60000;
    while (this.closedHist.length && this.closedHist[0][0] < cut) this.closedHist.shift();
    while (this.blinks.length && this.blinks[0] < cut) this.blinks.shift();
    const cutY = now - 10 * 60000;
    while (this.yawns.length && this.yawns[0] < cutY) this.yawns.shift();

    const perclos = this.closedHist.length
      ? this.closedHist.reduce((a, b) => a + b[1], 0) / this.closedHist.length : 0;
    m.perclos = perclos;
    m.blinkRate = this.blinks.length; // per minute
    m.yawns10 = this.yawns.length;

    // Fatigue 0..1 from eye closure, yawns and very high blink rate
    const fat = Math.min(1,
      Math.max(0, (perclos - 0.05) / 0.2) * 0.6 +
      Math.min(1, this.yawns.length / 3) * 0.3 +
      Math.max(0, (m.blinkRate - 25) / 25) * 0.1);
    this.fatigue = this.fatigue == null ? fat : this.fatigue * 0.98 + fat * 0.02;

    // Decide state (most serious first)
    const P = this.profile;
    if (T.away > P.away) this.state = 'away';
    else if (T.phone > Math.max(0, P.phone - 3)) this.state = 'phone';  // already smoothed by 2-of-3 checks
    else if (T.closed > P.sleepy) this.state = 'sleepy';
    else if (T.look > P.look) this.state = 'lookingAway';
    else if (T.down > P.look + P.allowDown) this.state = 'lookingAway';
    else this.state = 'focused';
  }

  snapshot() {
    return { state: this.state, fatigue: this.fatigue || 0, metrics: this.metrics };
  }
}
