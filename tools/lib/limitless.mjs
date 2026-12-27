// =============================================================================
// tools/lib/limitless.mjs — does the Limitless CDN have scans for a Japanese set, and what
// does the site list in a set?
//
// Measured 2026-10-30 (tools/jp-gap-size.mjs): the CDN answers 200 image/png when it has
// a scan and 403 application/xml when it does not, and its paths are CASE-SENSITIVE
// (SV4a is a 200, SV4A a 403). So the code is tried as PokéWallet spells it first, then
// upper-cased, then with punctuation removed ("XY11-Bb" → "XY11BB"). A set counts as
// covered when card #1, or failing that the middle card, is there.
// =============================================================================

const LIMITLESS = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc';

export function limitlessCodeVariants(code) {
  const raw = String(code || '').trim();
  return [...new Set([raw, raw.toUpperCase(), raw.replace(/[^A-Za-z0-9]/g, ''), raw.toUpperCase().replace(/[^A-Z0-9]/g, '')])].filter(
    v => v && /^[A-Za-z0-9+-]+$/.test(v),
  );
}

async function has(code, num, fetchImpl) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetchImpl(`${LIMITLESS}/${code}/${code}_${num}_R_JP_SM.png`, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
      if (r.status === 200) return /image/i.test(r.headers.get('content-type') || '');
      if (r.status === 403 || r.status === 404) return false;
    } catch {
      /* retry once, then treat as missing */
    }
  }
  return false;
}

/** The Limitless code that serves this set's scans, or null. At most ~8 HEAD requests. */
export async function findLimitlessCode(setCode, cardCount, fetchImpl = fetch) {
  const n = Number(cardCount) || 0;
  for (const v of limitlessCodeVariants(setCode)) {
    if ((await has(v, 1, fetchImpl)) || (n > 2 && (await has(v, Math.ceil(n / 2), fetchImpl)))) return v;
  }
  return null;
}

const text = html =>
  html
    .replace(/<[^>]+>/g, '')
    .replaceAll('&#039;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The cards of a set's page on limitlesstcg.com in list view: number, name, what kind of card
 * ("L Stage 1", "Supporter") and the scan at the size the app shows.
 */
export function parseLimitlessList(html) {
  return [...String(html || '').matchAll(/<tr[^>]*data-hover="([^"]*)"[^>]*>([\s\S]*?)<\/tr>/g)].map(([, thumb, row]) => {
    const [, number = '', name = '', kind = ''] = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => text(c[1]));
    return { number, name, kind, url: thumb.replace(/_XS\.png$/, '_SM.png') };
  });
}

/** A set's cards, by its code in the site's address; `jp` for a Japanese set, with English names. */
export async function limitlessList(code, { jp = false } = {}, fetchImpl = fetch) {
  const url = `https://limitlesstcg.com/cards/${jp ? 'jp/' : ''}${code}?display=list${jp ? '&translate=en' : ''}`;
  const r = await fetchImpl(url, { headers: { 'User-Agent': 'CardCoverageProbe/0.1' }, signal: AbortSignal.timeout(20000) });
  const cards = r.ok ? parseLimitlessList(await r.text()) : [];
  if (!cards.length) throw new Error(`Limitless: no cards for ${code} (HTTP ${r.status})`);
  return cards;
}
