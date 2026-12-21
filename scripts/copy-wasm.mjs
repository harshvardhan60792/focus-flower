// Copies MediaPipe's WebAssembly files into public/ so the app works without a CDN.
import { cpSync, existsSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
if (existsSync(src)) cpSync(src, 'public/wasm', { recursive: true });
