// =============================================================================
// tools/lib/webp.mjs — re-encode images as WebP with a browser that is already installed.
// Node has no image encoder and this repository takes no dependencies, so a headless
// Chrome or Edge (headless.mjs) draws each image on a canvas and posts the WebP back.
// Nothing leaves the computer.
// =============================================================================

import { runPage } from './headless.mjs';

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
  const out = new Array(images.length).fill(null);
  let next = 0,
    done = 0;
  const answer = (path, query, body, res, finish) => {
    if (path === 'next') {
      if (next >= images.length) return void res.writeHead(204).end();
      const n = next++;
      return void res.writeHead(200, { 'x-n': n, 'cache-control': 'no-store' }).end(images[n]);
    }
    if (body.toString('ascii', 8, 12) === 'WEBP') out[Number(query.get('n'))] = body;
    res.writeHead(204).end();
    if (path === 'done' && ++done === images.length) finish();
  };
  await runPage(page(quality), answer, { stallMs });
  return out;
}
