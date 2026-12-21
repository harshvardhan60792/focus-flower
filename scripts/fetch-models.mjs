// Downloads the two AI models into public/models/ so the app can run fully offline (and never contacts Google at runtime).
// Runs from `postinstall`. Skips files that are already there; never fails the install (warns instead): the app falls back
// to the original remote URLs if the local files are missing.
import { existsSync, mkdirSync, writeFileSync, readFileSync, renameSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const OUT = 'public/models';
const FACE = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const COCO = 'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/';

async function download(url, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    // Node's fetch ignores HTTPS_PROXY; curl honours it, so try that before giving up.
    try { execFileSync('curl', ['-fsSL', '--retry', '2', '-o', tmp, url], { stdio: 'ignore' }); }
    catch { throw e; }
  }
  if (statSync(tmp).size < 1000 && !dest.endsWith('.json')) throw new Error('download too small');
  renameSync(tmp, dest);
}
const have = (p) => existsSync(p) && statSync(p).size > 0;

async function main() {
  const jobs = [];
  const facePath = join(OUT, 'face_landmarker.task');
  if (!have(facePath)) jobs.push([FACE, facePath]);
  const manifest = join(OUT, 'coco-ssd', 'model.json');
  if (!have(manifest)) await download(COCO + 'model.json', manifest);
  const shards = JSON.parse(readFileSync(manifest, 'utf8')).weightsManifest.flatMap((g) => g.paths);
  for (const s of shards) if (!have(join(OUT, 'coco-ssd', s))) jobs.push([COCO + s, join(OUT, 'coco-ssd', s)]);
  for (const [u, d] of jobs) { process.stdout.write(`fetch-models: ${u.split('/').pop()} … `); await download(u, d); console.log('ok'); }
  if (!jobs.length) console.log('fetch-models: models already present');
}
main().catch((e) => console.warn(`fetch-models: could not download models (${e.message}). The app will load them from the network instead. Re-run: node scripts/fetch-models.mjs`));
