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
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';

const FACE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const L_EYE = [33, 160, 158, 133, 153, 144];
const R_EYE = [362, 385, 387, 263, 373, 380];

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
    this.minGap = 220;          // ms between detection runs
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
  }

  setMinGap(ms) { this.minGap = ms; }
  setLowPower(on) { this.lowPower = !!on; }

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
    onStatus('Opening camera…');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }, audio: false,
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
    if (!this.face) {
      onStatus('Loading face model…');
      const fileset = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
      const opts = (delegate) => ({
        baseOptions: { modelAssetPath: FACE_MODEL, delegate },
        runningMode: 'VIDEO', numFaces: 1,
      });
      try { this.face = await FaceLandmarker.createFromOptions(fileset, opts('GPU')); }
      catch { this.face = await FaceLandmarker.createFromOptions(fileset, opts('CPU')); }
    }
    this.modelsReady = true;
  }

  // The phone model is big; it must never delay calibration, so it loads in the background.
  loadPhone() {
    if (!this.phoneEnabled || this.phoneModel || this.phoneFailed || this.phoneLoading) return;
    this.phoneLoading = true;
    (async () => {
      try {
        await tf.ready();
        this.phoneModel = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      } catch (e) {
        this.phoneFailed = true;
        console.warn('Phone detection unavailable', e);
      }
      this.phoneLoading = false;
    })();
  }

  // Stops the camera only. Models stay loaded so the next session starts fast.
  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.track = null;
    this.camOn = false;
  }

  // Call from the ticker (~5 Hz is enough). Returns { state, fatigue, metrics }.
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
    // ~4.5 runs per second normally (less when hidden / low power). On a slow CPU (no GPU delegate) the gap
    // stretches so detection never uses more than ~10% of one core.
    const gap = Math.max(this.minGap, Math.min(1000, (this.runMs || 0) / (this.lowPower ? 0.06 : 0.10)));
    if (now - this.last < gap) return this.snapshot();
    const dt = Math.min(1, (now - this.last) / 1000);    // real elapsed time, robust at 5 Hz
    this.last = now;

    // Frozen frames (stream stalled): never count them as "focused".
    const vt = this.video.currentTime;
    if (vt !== this.lastVT) { this.lastVT = vt; this.vtAt = now; }
    if (this.video.readyState < 2 || now - this.vtAt > 2500) {
      this.state = 'unknown';
      return this.snapshot();
    }

    const t0 = performance.now();
    const res = this.face.detectForVideo(this.video, now);
    const took = performance.now() - t0;
    this.runMs = this.runMs ? this.runMs * 0.85 + took * 0.15 : took;
    const lm = res.faceLandmarks?.[0];
    const w = this.video.videoWidth, h = this.video.videoHeight;
    const T = this.timers;
    const m = this.metrics;
    m.face = !!lm;

    if (lm) {
      const P = (i) => ({ x: lm[i].x * w, y: lm[i].y * h });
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
        C.n++; C.t += dt; C.ear += e; C.yaw += yaw; C.pitch += pitch;
        if (C.t >= 3 && C.n >= 8) {
          C.ear /= C.n; C.yaw /= C.n; C.pitch /= C.n; C.done = true;
        }
        this.state = 'calibrating';
        Object.assign(m, { ear: e, yaw, pitch, mouth });
        return this.snapshot();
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
      T.closed = closed ? T.closed + dt : 0;

      if (this.yawnGate.update(now, dt, mouth, e / C.ear)) this.yawns.push(now);
      m.talking = this.yawnGate.talking;

      T.away = 0;
      T.look = turned ? T.look + dt : Math.max(0, T.look - dt * 2);
      T.down = down ? T.down + dt : Math.max(0, T.down - dt * 2);
      this.closedHist.push([now, closed ? 1 : 0]);
    } else {
      T.away += dt;
      T.look = T.down = T.closed = 0;
    }

    // Phone check every 3 s (heavier model, can be turned off)
    // The phone model is heavy: every 3 s on a fast machine, stretched so it stays under ~4% of one core (2% low power).
    const phoneGap = Math.max(this.lowPower ? 6000 : 3000, Math.min(9000, (this.phoneMs || 0) / (this.lowPower ? 0.02 : 0.04)));
    if (this.phoneEnabled && this.phoneModel && !this.phoneBusy && m.face && now - (this.phoneAt || 0) > phoneGap) {
      this.phoneBusy = true; this.phoneAt = now;
      const p0 = performance.now();
      this.phoneModel.detect(this.video, 6, 0.45).then((preds) => {
        this.phoneMs = this.phoneMs ? this.phoneMs * 0.7 + (performance.now() - p0) * 0.3 : performance.now() - p0;
        const p = preds.find((x) => x.class === 'cell phone');
        this.phoneHits.push(p ? 1 : 0);
        if (this.phoneHits.length > 3) this.phoneHits.shift();
        m.phoneBox = p ? p.bbox : null;
      }).catch(() => {}).finally(() => { this.phoneBusy = false; });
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

    return this.snapshot();
  }

  snapshot() {
    return { state: this.state, fatigue: this.fatigue || 0, metrics: this.metrics };
  }
}
