// Background removal worker: spawns bgremove.py (rembg) one at a time, with a timeout. Input/output are bytes.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createBgRemover({ python = process.env.MENU_IMPORT_REMBG_PYTHON || '/opt/homebrew/opt/python@3.14/bin/python3.14', timeoutMs = 60000, maxBytes = 3 * 1024 * 1024, spawnImpl = spawn } = {}) {
  let busy = false;
  let child = null;
  return {
    get busy() { return busy; },
    maxBytes,
    kill() { try { child?.kill('SIGKILL'); } catch { /* gone */ } },
    run(input) {
      if (!Buffer.isBuffer(input) || !input.length) return Promise.reject(Object.assign(new Error('bad_input'), { code: 'bad_input' }));
      if (input.length > maxBytes) return Promise.reject(Object.assign(new Error('too_large'), { code: 'too_large' }));
      if (busy) return Promise.reject(Object.assign(new Error('busy'), { code: 'busy' }));
      busy = true;
      return new Promise((resolve, reject) => {
        const t0 = Date.now();
        const chunks = [];
        let err = '';
        let settled = false;
        const done = (fn, v) => { if (settled) return; settled = true; busy = false; clearTimeout(timer); child = null; fn(v); };
        child = spawnImpl(python, [path.join(here, 'bgremove.py')], { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: process.env.HOME, OMP_NUM_THREADS: '4' } });
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* */ } done(reject, Object.assign(new Error('timeout'), { code: 'timeout' })); }, timeoutMs);
        child.stdout.on('data', (c) => chunks.push(c));
        child.stderr.on('data', (c) => { err = (err + c).slice(-400); });
        child.on('error', (e) => done(reject, Object.assign(new Error(e.message), { code: 'spawn_failed' })));
        child.on('close', (code) => {
          if (code === 0 && chunks.length) done(resolve, { png: Buffer.concat(chunks), ms: Date.now() - t0 });
          else done(reject, Object.assign(new Error(`rembg_failed:${code}`), { code: 'failed', detail: err.split('\n').slice(-2).join(' ').slice(0, 200) }));
        });
        child.stdin.on('error', () => {});
        child.stdin.end(input);
      });
    },
  };
}
