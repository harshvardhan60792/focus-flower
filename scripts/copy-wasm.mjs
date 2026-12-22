// Copies MediaPipe's WebAssembly files into public/ so the app works without a CDN.
import { cpSync, existsSync, rmSync, statSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
if (existsSync(src)) {
  rmSync('public/wasm', { recursive: true, force: true });
  cpSync(src, 'public/wasm', { recursive: true, filter: (f) => statSync(f).isDirectory() || /vision_wasm_(module_)?internal\./.test(f) });   // nothing else is loaded
}
