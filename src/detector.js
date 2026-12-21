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
  screen:  { away: 6, look: 8,  allowDown: 0,   phone: 3 },
  coding:  { away: 6, look: 10, allowDown: 25,  phone: 3 }, // glancing at keyboard / notes is fine
  lecture: { away: 6, look: 10, allowDown: 15,  phone: 3 },
  paper:   { away: 6, look: 10, allowDown: 1e9, phone: 4 }, // looking down is the whole point
};

export class FocusDetector {
  constructor(video) {
    this.video = video;
    this.profile = PROFILES.screen;
    this.ready = false;
    this.reset();
  }

  reset() {
    this.calib = { n: 0, ear: 0, yaw: 0, pitch: 0, done: false };
    this.timers = { away: 0, look: 0, down: 0, phone: 0, closed: 0, yawn: 0 };
    this.closedHist = [];   // [time, closed] for PERCLOS over last 60 s
    this.blinks = [];       // blink timestamps
    this.yawns = [];
    this.phoneHits = [];
    this.eyeWasClosed = false;
    this.eyeClosedAt = 0;
    this.last = performance.now();
    this.state = 'calibrating';
    this.metrics = {};
  }

  setProfile(name) { this.profile = PROFILES[name] || PROFILES.screen; }

  async start(onStatus = () => {}) {
    onStatus('Opening camera…');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' }, audio: false,
    });
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();

    onStatus('Loading face model…');
    const fileset = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: FACE_MODEL, delegate },
      runningMode: 'VIDEO', numFaces: 1,
    });
    try { this.face = await FaceLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch { this.face = await FaceLandmarker.createFromOptions(fileset, opts('CPU')); }

    onStatus('Loading phone model…');
    try {
      await tf.ready();
      this.phoneModel = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    } catch (e) {
      console.warn('Phone detection unavailable', e);
    }
    this.ready = true;
    onStatus('');
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ready = false;
  }

  // Call every animation frame. Returns { state, fatigue, metrics }.
  update() {
    const now = performance.now();
    const dt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    if (!this.ready || this.video.readyState < 2) return this.snapshot();

    const res = this.face.detectForVideo(this.video, now);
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
        C.n++; C.ear += e; C.yaw += yaw; C.pitch += pitch;
        if (C.n >= 90) {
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

      T.yawn = mouth > 0.55 ? T.yawn + dt : 0;
      if (T.yawn > 1.5 && T.yawn - dt <= 1.5) this.yawns.push(now);

      T.away = 0;
      T.look = turned ? T.look + dt : Math.max(0, T.look - dt * 2);
      T.down = down ? T.down + dt : Math.max(0, T.down - dt * 2);
      this.closedHist.push([now, closed ? 1 : 0]);
    } else {
      T.away += dt;
      T.look = T.down = T.closed = 0;
    }

    // Phone check ~ every 0.7 s (heavier model)
    if (this.phoneModel && !this.phoneBusy && now - (this.phoneAt || 0) > 700) {
      this.phoneBusy = true; this.phoneAt = now;
      this.phoneModel.detect(this.video, 6, 0.45).then((preds) => {
        const p = preds.find((x) => x.class === 'cell phone');
        this.phoneHits.push(p ? 1 : 0);
        if (this.phoneHits.length > 4) this.phoneHits.shift();
        m.phoneBox = p ? p.bbox : null;
      }).catch(() => {}).finally(() => { this.phoneBusy = false; });
    }
    const phoneSeen = this.phoneHits.reduce((a, b) => a + b, 0) >= 2;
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
    else if (T.phone > P.phone) this.state = 'phone';
    else if (T.closed > 1.5) this.state = 'sleepy';
    else if (T.look > P.look) this.state = 'lookingAway';
    else if (T.down > P.look + P.allowDown) this.state = 'lookingAway';
    else this.state = 'focused';

    return this.snapshot();
  }

  snapshot() {
    return { state: this.state, fatigue: this.fatigue || 0, metrics: this.metrics };
  }
}
