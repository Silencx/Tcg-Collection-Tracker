// =============================================================================
// tools/lib/webp.mjs — re-encode images as WebP with a browser that is already installed.
// Node has no image encoder and this repository takes no dependencies, so a headless
// Chrome or Edge draws each image on a canvas and posts the WebP back to a server on
// 127.0.0.1 that lives as long as the run. Nothing leaves the computer.
// =============================================================================

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

/** The browser to use: CHROME_PATH, else the first usual place that has one, else null. */
export const findBrowser = () => BROWSERS.find(p => p && existsSync(p)) || null;

const page = quality => `<!doctype html><script type="module">
for (;;) {
  const r = await fetch('next');
  if (r.status !== 200) break;
  const n = r.headers.get('x-n');
  let out = new Blob([]);
  try {
    const bmp = await createImageBitmap(await r.blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    out = await c.convertToBlob({ type: 'image/webp', quality: ${quality} });
  } catch {}
  await fetch('done?n=' + n, { method: 'POST', body: out });
}
</script>`;

/**
 * @param {Buffer[]} images
 * @param {{quality?:number, stallMs?:number}} [opts]  stallMs: give up when nothing comes back for so long
 * @returns {Promise<(Buffer|null)[]>}  WebP per image, in order; null for one the browser could not read
 */
export async function toWebp(images, { quality = 0.82, stallMs = 30000 } = {}) {
  if (!images.length) return [];
  const exe = findBrowser();
  if (!exe) throw new Error('no Chrome or Edge found to encode WebP: set CHROME_PATH');
  const out = new Array(images.length).fill(null);
  const token = randomBytes(16).toString('hex'); // only our own page may talk to the server
  const profile = mkdtempSync(join(tmpdir(), 'webp-'));
  let next = 0,
    done = 0,
    child,
    timer,
    finish;
  const finished = new Promise((ok, fail) => {
    finish = { ok, fail };
  });
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => finish.fail(new Error(`the browser stopped after ${done} of ${images.length} images`)), stallMs);
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith(`/${token}/`)) {
      res.writeHead(404).end();
      return;
    }
    alive();
    const path = url.pathname.slice(token.length + 2);
    if (path === '') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(page(quality));
      return;
    }
    if (path === 'next') {
      if (next >= images.length) {
        res.writeHead(204).end();
        return;
      }
      const n = next++;
      res.writeHead(200, { 'x-n': n, 'cache-control': 'no-store' }).end(images[n]);
      return;
    }
    const parts = [];
    req
      .on('data', d => parts.push(d))
      .on('end', () => {
        const buf = Buffer.concat(parts);
        if (buf.toString('ascii', 8, 12) === 'WEBP') out[Number(url.searchParams.get('n'))] = buf;
        res.writeHead(204).end();
        if (++done === images.length) finish.ok();
      });
  });
  try {
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    alive();
    child = spawn(
      exe,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${profile}`,
        `http://127.0.0.1:${server.address().port}/${token}/`,
      ],
      { stdio: 'ignore' },
    );
    child.once('error', finish.fail);
    await finished;
    return out;
  } finally {
    clearTimeout(timer);
    if (child?.pid && child.exitCode === null) {
      const gone = new Promise(r => child.once('exit', r));
      child.kill();
      await gone;
    }
    server.closeAllConnections();
    server.close();
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      /* the system clears its temp folder */
    }
  }
}
