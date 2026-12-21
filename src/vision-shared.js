// Landmarks the detector needs (MediaPipe face mesh indices). The worker sends back only these, as x,y pairs (0..1).
export const L_EYE = [33, 160, 158, 133, 153, 144];
export const R_EYE = [362, 385, 387, 263, 373, 380];
export const LM_IDX = [...L_EYE, ...R_EYE, 1, 234, 454, 10, 152, 13, 14, 78, 308];
export const LM_POS = Object.fromEntries(LM_IDX.map((id, i) => [id, i]));   // mesh index -> slot in the packed array
export const FACE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// Frames sent to the worker are downscaled: the models resize internally anyway, and it keeps transfers tiny.
export const FRAME_W = 320, FRAME_H = 240;
