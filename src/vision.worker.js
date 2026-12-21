// Runs the heavy models (face landmarks + phone detection) off the main thread.
// Protocol (main -> worker): init {wasmBase, phone}, frame {id, ts, bitmap, phone}, phone {on}
//          (worker -> main): ready, phoneReady, phoneFailed, result {id, lm, ms}, phone {bbox, ms}, fatal {message}
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { LM_IDX, faceModelUrls, cocoModelUrls, firstWorking, blockTelemetry } from './vision-shared.js';

blockTelemetry();

// WHY THIS SHIM EXISTS: MediaPipe's wasm loader calls importScripts('vision_wasm_internal.js'). Module workers (which
// we need so this file can use ES `import`) forbid importScripts, and the loader's `import()` fallback can't expose
// the global (`ModuleFactory`) it must define. So we provide our own importScripts: fetch the script with a
// *synchronous* XHR (importScripts is synchronous, so the replacement must be too; sync XHR is allowed in workers)
// and run it in the global scope with an indirect eval. The URLs are always our own /wasm files, never user input.
{
  self.importScripts = (...urls) => {
    for (const u of urls) {
      const x = new XMLHttpRequest(); x.open('GET', String(u), false); x.send();
      if (x.status >= 400 || !x.responseText) throw new Error('Cannot load ' + u);
      (0, eval)(x.responseText + '\n//# sourceURL=' + u);
    }
  };
}

let face = null, phoneModel = null, phoneLoading = false, phoneWanted = false, delegate = 'GPU', modelsBase = '/models/';
let chain = Promise.resolve();

let fileset = null, benchN = 0, benchMs = 0;
let faceUrl = null;                                     // whichever model URL worked first (local, else remote)
const faceOpts = (d, url) => ({ baseOptions: { modelAssetPath: url, delegate: d }, runningMode: 'VIDEO', numFaces: 1 });
const makeFace = (d) => firstWorking(faceUrl ? [faceUrl] : faceModelUrls(modelsBase), async (u) => { const f = await FaceLandmarker.createFromOptions(fileset, faceOpts(d, u)); faceUrl = u; return f; });
async function initFace(wasmBase) {
  fileset = await FilesetResolver.forVisionTasks(wasmBase);
  try { face = await makeFace('GPU'); }
  catch { delegate = 'CPU'; face = await makeFace('CPU'); }
}
// Software-rendered or weak GPUs make the GPU delegate slower than plain CPU inference: measure and switch once.
async function maybeSwitchToCpu(ms) {
  if (delegate !== 'GPU' || benchN >= 4) return;
  benchN++; benchMs += ms;
  if (benchN < 4) return;
  if (benchMs / benchN > 120) {
    try { const old = face; face = await makeFace('CPU'); delegate = 'CPU'; old.close(); postMessage({ type: 'delegate', delegate }); }
    catch { /* keep GPU */ }
  }
}

// The phone model is big and must never delay the face model, so it loads on demand in the background.
async function loadPhone() {
  if (phoneModel || phoneLoading) return;
  phoneLoading = true;
  try {
    const tf = await import('@tensorflow/tfjs');
    const cocoSsd = await import('@tensorflow-models/coco-ssd');
    try { await tf.setBackend('webgl'); await tf.ready(); } catch { await tf.setBackend('cpu'); await tf.ready(); }
    phoneModel = await firstWorking(cocoModelUrls(modelsBase), (u) => cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: u }));
    postMessage({ type: 'phoneReady', backend: tf.getBackend() });
  } catch (e) {
    postMessage({ type: 'phoneFailed', message: String(e?.message || e) });
  }
  phoneLoading = false;
}

async function onFrame({ id, ts, bitmap, phone }) {
  try {
    const t0 = performance.now();
    const res = face.detectForVideo(bitmap, ts);
    const ms = performance.now() - t0;
    const lm = res.faceLandmarks?.[0];
    let packed = null;
    if (lm) { packed = new Float32Array(LM_IDX.length * 2); LM_IDX.forEach((k, i) => { packed[2 * i] = lm[k].x; packed[2 * i + 1] = lm[k].y; }); }
    postMessage({ type: 'result', id, lm: packed, ms }, packed ? [packed.buffer] : []);
    await maybeSwitchToCpu(ms);
    if (phone && phoneModel) {
      const p0 = performance.now();
      const preds = await phoneModel.detect(bitmap, 6, 0.45);
      const p = preds.find((x) => x.class === 'cell phone');
      postMessage({ type: 'phone', bbox: p ? p.bbox : null, ms: performance.now() - p0, w: bitmap.width, h: bitmap.height });
    } else if (phone) postMessage({ type: 'phone', bbox: null, skipped: true });
  } catch (e) {
    postMessage({ type: 'result', id, lm: null, ms: 0, error: String(e?.message || e) });
  } finally { try { bitmap.close(); } catch { /* ignore */ } }
}

self.onmessage = (ev) => {
  const d = ev.data;
  if (d.type === 'init') {
    phoneWanted = d.phone;
    if (d.modelsBase) modelsBase = d.modelsBase;
    initFace(d.wasmBase).then(() => {
      postMessage({ type: 'ready', delegate });
      if (phoneWanted) loadPhone();
    }).catch((e) => postMessage({ type: 'fatal', message: String(e?.message || e) }));
  } else if (d.type === 'phone') { phoneWanted = d.on; if (d.on) loadPhone(); }
  else if (d.type === 'frame') {
    if (!face) { try { d.bitmap.close(); } catch { /* */ } return; }
    chain = chain.then(() => onFrame(d));
  }
};
