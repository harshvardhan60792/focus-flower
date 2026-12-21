import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// Walks a folder inside public/ and returns web paths ("models/face_landmarker.task").
function walk(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p, base) : [relative('public', p).split('\\').join('/')];
  });
}

// Writes dist/sw.js from sw/sw.template.js with the list of files to precache, so the app works offline.
function precachePlugin() {
  return {
    name: 'focus-flower-precache',
    apply: 'build',
    generateBundle(_, bundle) {
      const core = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/icon.svg'];
      const hash = createHash('sha256');
      for (const [name, f] of Object.entries(bundle)) {
        core.push(name);
        hash.update(name);                                    // hashed file names already change with content
        if (name === 'index.html') hash.update(String(f.source));
      }
      // only the wasm the app actually loads (the 18 MB mask_tracker files are unused)
      const heavy = [...walk('public/wasm').filter((p) => /\/vision_wasm_(module_)?internal\./.test(p)), ...walk('public/models')];
      for (const p of heavy) hash.update(p + statSync(join('public', p)).size);
      const src = readFileSync('sw/sw.template.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 10))
        .replace('__CORE__', JSON.stringify([...new Set(core)]))
        .replace('__HEAVY__', JSON.stringify(heavy));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({ plugins: [precachePlugin()] });
