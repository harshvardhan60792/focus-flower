// Landmarks the detector needs (MediaPipe face mesh indices). The worker sends back only these, as x,y pairs (0..1).
export const L_EYE = [33, 160, 158, 133, 153, 144];
export const R_EYE = [362, 385, 387, 263, 373, 380];
export const LM_IDX = [...L_EYE, ...R_EYE, 1, 234, 454, 10, 152, 13, 14, 78, 308];
export const LM_POS = Object.fromEntries(LM_IDX.map((id, i) => [id, i]));   // mesh index -> slot in the packed array
// Models are self-hosted in /models (see scripts/fetch-models.mjs); the original Google URLs are only a fallback
// for when the local copy is missing (e.g. a build made without network access).
export const FACE_MODEL_REMOTE =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const COCO_MODEL_REMOTE = 'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/model.json';
export const modelsBase = () => new URL('models/', document.baseURI).href;       // main thread only; workers get it via the init message
export const faceModelUrls = (base) => [base + 'face_landmarker.task', FACE_MODEL_REMOTE];
export const cocoModelUrls = (base) => [base + 'coco-ssd/model.json', COCO_MODEL_REMOTE];
// Tries each URL in order and returns the first successful result of `make(url)`.
export async function firstWorking(urls, make) {
  let err;
  for (const u of urls) { try { return await make(u); } catch (e) { err = e; } }
  throw err;
}
// Frames sent to the worker are downscaled: the models resize internally anyway, and it keeps transfers tiny.
export const FRAME_W = 320, FRAME_H = 240;

// PRIVACY: MediaPipe's JS bundle phones home usage statistics (POST https://odml.pa.googleapis.com/v1/log; no video, but it
// is still traffic, and it fails offline). We never want that: answer those requests locally with an empty "200 OK" so the
// library carries on happily and nothing is sent. Call once per realm (worker / main thread) before loading MediaPipe.
export function blockTelemetry(scope = globalThis) {
  if (scope.__ffFetchPatched || !scope.fetch) return;
  scope.__ffFetchPatched = true;
  const real = scope.fetch.bind(scope);
  scope.fetch = (input, init) => (/^https?:\/\/odml\.pa\.googleapis\.com\//.test(String(input?.url || input)) ? Promise.resolve(new Response('', { status: 200 })) : real(input, init));
}
