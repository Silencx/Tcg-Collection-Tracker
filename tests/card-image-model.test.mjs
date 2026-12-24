// card-image-model.js decides which TCGdex scan URL a card gets. Two facts measured on
// 2026-11-25 sit underneath it: Traditional Chinese art lives under /zh-tw/ (the app's
// own code, zh-Hant, is a 404 folder), and a set listing gives a card an `image` base
// exactly when the CDN holds that scan.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  tcgdexCdnLang,
  tcgdexCardBase,
  listedImageBase,
  isMisfiledCdnUrl,
  savedCardSources,
  standInBase,
  artLabel,
  enImageKey,
  hostedEnKey,
} from '../js/api/card-image-model.js';
import { LANGUAGES } from '../js/config.js';
import { imgMeta, metaSources, markBad } from '../js/api/img-cache.js';

// img-cache.js writes a failure to storage a moment later.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

// What print asks for: metaSources' first candidate (ui/print.js cardImageUrl).
const printed = (card, hosted) => {
  const { lo, hi } = savedCardSources(card, hosted);
  return metaSources(imgMeta(lo, hi));
};
const hostedScan = (key, size) => `https://site.test/img/${key}-${size}.jpg`;

test('a saved Japanese card with no Limitless scan uses the hosted one, high first', () => {
  const card = { imgSrc: null, hiSrc: null, imgKey: 'jp/intro-pack-bulbasaur/1' };
  assert.deepEqual(printed(card, hostedScan), [
    'https://site.test/img/jp/intro-pack-bulbasaur/1-high.jpg',
    'https://site.test/img/jp/intro-pack-bulbasaur/1-low.jpg',
  ]);
  assert.deepEqual(
    printed(card, () => null),
    [],
    'no manifest, or no scan: the placeholder',
  );
});

test('a saved Japanese card keeps its Limitless scan ahead of the hosted one', () => {
  const limitless = 'https://limitless.test/M5_1.png';
  const card = { imgSrc: limitless, hiSrc: null, imgKey: 'jp/some-set/1' };
  const got = printed(card, hostedScan);
  assert.equal(got[0], limitless);
  assert.equal(got.length, 3, 'the hosted scans follow it');
  assert.deepEqual(
    printed(card, () => null),
    [limitless],
  );
});

test('a saved card in another language never asks for a hosted scan', () => {
  const card = { imgSrc: 'https://cdn.test/low.webp', hiSrc: 'https://cdn.test/high.webp' };
  const { lo, hi } = savedCardSources(card, () => assert.fail('asked for a hosted scan'));
  assert.deepEqual({ lo, hi }, { lo: [card.imgSrc], hi: [card.hiSrc] });
});

test('Traditional Chinese art is filed under zh-tw, not the app code zh-Hant', () => {
  assert.equal(tcgdexCdnLang('zh-Hant'), 'zh-tw');
  assert.equal(tcgdexCardBase('zh-Hant', 'SV', 'SV1S', '001'), 'https://assets.tcgdex.net/zh-tw/SV/SV1S/001');
});

test('Thai and Indonesian art is filed under their own codes', () => {
  assert.equal(tcgdexCdnLang('th'), 'th');
  assert.equal(tcgdexCdnLang('id'), 'id');
  assert.equal(tcgdexCardBase('th', 'SV', 'SV1S', '001'), 'https://assets.tcgdex.net/th/SV/SV1S/001');
  assert.equal(tcgdexCardBase('id', 'SV', 'SV1S', '001'), 'https://assets.tcgdex.net/id/SV/SV1S/001');
});

test('every TCGdex language gets a CDN folder, and the Latin ones are unchanged', () => {
  for (const l of LANGUAGES) assert.ok(tcgdexCdnLang(l.code), `${l.badge} has no folder`);
  for (const code of ['en', 'de', 'fr', 'es', 'it', 'pt']) assert.equal(tcgdexCdnLang(code), code);
  assert.equal(tcgdexCardBase('de', 'sv', 'sv05', '163'), 'https://assets.tcgdex.net/de/sv/sv05/163');
});

test('Korean and Simplified Chinese are filed under the TCGdex codes ko and zh-cn', () => {
  // TCGdex has no scans in either today; Set mode asks the listing, which gives none.
  assert.equal(tcgdexCdnLang('ko'), 'ko');
  assert.equal(tcgdexCdnLang('zh-Hans'), 'zh-cn');
});

test('a language TCGdex has no folder for gets no folder and no URL', () => {
  assert.equal(tcgdexCdnLang(undefined), null);
  assert.equal(tcgdexCdnLang('xx'), null);
  assert.equal(tcgdexCardBase('xx', 'sv', 'sv05', '163'), null);
});

test('a language without an apiCode falls back to its code', () => {
  assert.equal(tcgdexCdnLang('xx', [{ code: 'xx' }]), 'xx');
});

test('a listed image is used as given', () => {
  // The exact shape /v2/zh-tw/sets/SV1S returns.
  assert.equal(listedImageBase('https://assets.tcgdex.net/zh-tw/SV/SV1S/001'), 'https://assets.tcgdex.net/zh-tw/SV/SV1S/001');
});

test('no listed image means no scan, so no URL', () => {
  // SV1S-021 comes back as { id, localId, name } with no image; its /low.webp is a 404.
  for (const v of [undefined, null, '', '   ', 42, {}]) assert.equal(listedImageBase(v), null);
});

test('a listed image with a quality file or trailing slash is reduced to its base', () => {
  const base = 'https://assets.tcgdex.net/th/SV/SV1S/001';
  assert.equal(listedImageBase(`${base}/low.webp`), base);
  assert.equal(listedImageBase(`${base}/high.png`), base);
  assert.equal(listedImageBase(`${base}/`), base);
});

test('a listed image that is not an https URL is ignored', () => {
  assert.equal(listedImageBase('/zh-tw/SV/SV1S/001'), null);
  assert.equal(listedImageBase('http://assets.tcgdex.net/zh-tw/SV/SV1S/001'), null);
  assert.equal(listedImageBase('javascript:alert(1)'), null);
});

test('a URL built under zh-Hant is recognised as misfiled', () => {
  assert.equal(isMisfiledCdnUrl('https://assets.tcgdex.net/zh-Hant/sv/sv05/163/low.webp'), true);
});

test('correctly filed and non-TCGdex URLs are not misfiled', () => {
  for (const url of [
    'https://assets.tcgdex.net/zh-tw/SV/SV1S/001/low.webp',
    'https://assets.tcgdex.net/th/SV/SV1S/001/low.webp',
    'https://assets.tcgdex.net/en/sv/sv05/163/low.webp',
    'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/SV5K/SV5K_1_R_JP_SM.png',
    null,
    undefined,
    '',
  ])
    assert.equal(isMisfiledCdnUrl(url), false, String(url));
});

test('a European card stands in with English art, an Asian one with Japanese', () => {
  for (const code of ['de', 'fr', 'es', 'it', 'pt']) {
    assert.equal(standInBase(code, 'base', 'base3', '1'), 'https://assets.tcgdex.net/en/base/base3/1');
  }
  for (const code of ['zh-Hant', 'th', 'id', 'ko', 'zh-Hans']) {
    assert.equal(standInBase(code, 'SV', 'SV5M', '001'), 'https://assets.tcgdex.net/ja/SV/SV5M/001');
  }
  assert.equal(standInBase('en', 'base', 'base3', '1'), null, 'English has nothing to fall back on');
  assert.equal(standInBase('de', undefined, 'base3', '1'), null, 'no era known: no guess');
});

test('no stand-in where the same id is not the same card', () => {
  assert.equal(standInBase('zh-Hant', 'SV', 'SV-P', '005'), null, 'Asian promos are numbered per language');
  assert.equal(standInBase('th', 'sv', 'sv05', '1', { enId: true }), null, 'an EN id is no Japanese card');
  assert.equal(standInBase('de', 'sv', 'svp', '1', { enId: true }), 'https://assets.tcgdex.net/en/sv/svp/1');
});

test("art is labelled only when it is another language's", () => {
  const at = folder => `https://assets.tcgdex.net/${folder}/SV/SV5M/001/low.webp`;
  assert.equal(artLabel(at('en'), 'DE'), 'EN art');
  assert.equal(artLabel(at('ja'), 'KR'), 'JP art');
  assert.equal(artLabel(at('de'), 'DE'), null);
  assert.equal(artLabel(at('zh-tw'), 'TW'), null, 'the CDN folder, not the app code');
  assert.equal(artLabel('https://limitless.test/M5_1.png', 'JP'), null);
  assert.equal(artLabel(null, 'DE'), null);
});

test('a saved card tries its own scan first, then the stand-in, and a failed one is skipped', () => {
  const base = l => `https://assets.tcgdex.net/${l}/base/base3/7`;
  const card = { imgSrc: `${base('de')}/low.webp`, hiSrc: `${base('de')}/high.webp` };
  const { lo, hi } = savedCardSources(card, () => null, base('en'));
  assert.deepEqual(lo, [card.imgSrc, `${base('en')}/low.webp`]);
  const m = imgMeta(lo, hi);
  assert.equal(metaSources(m)[0], card.hiSrc);
  markBad(card.imgSrc);
  assert.equal(metaSources(m)[0], `${base('en')}/high.webp`);
  markBad(`${base('en')}/high.webp`);
  assert.deepEqual(metaSources(m), [], 'both missing: the placeholder');
});

test('a hosted English scan is named by our set id and number, safely', () => {
  assert.equal(enImageKey('swsh4.5sv', 'SV001'), 'en/swsh4.5sv/SV001');
  assert.equal(enImageKey('exu', '%3F'), 'en/exu/_3f', 'as TCGdex writes the "?" Unown');
  assert.equal(enImageKey('exu', '!'), 'en/exu/_21');
  assert.equal(enImageKey('x', '../a%'), 'en/x/.._2fa_25', 'never another folder');
});

test('the hosted scan is for English cards, and the languages English stands in for', () => {
  assert.equal(hostedEnKey('en', 'sm3.5', '1', false), 'en/sm3.5/1');
  assert.equal(hostedEnKey('de', 'sm3.5', '1', true), 'en/sm3.5/1');
  assert.equal(hostedEnKey('de', 'sm3.5', '1', false), null, 'stand-in art is switched off');
  assert.equal(hostedEnKey('th', 'sm3.5', '1', true), null, 'Japanese stands in for Thai');
  assert.equal(hostedEnKey(undefined, 'sm3.5', '1', true), null);
  assert.equal(hostedEnKey('en', 'sm3.5', undefined, true), null);
});

test('a saved card tries the hosted scan last, and it is labelled on another language', () => {
  const card = { imgSrc: 'https://cdn.test/low.webp', hiSrc: 'https://cdn.test/high.webp' };
  const { lo, hi } = savedCardSources(card, hostedScan, 'https://alt.test', 'en/sm3.5/1');
  assert.deepEqual(lo, [card.imgSrc, 'https://alt.test/low.webp', 'https://site.test/img/en/sm3.5/1-low.jpg']);
  assert.equal(hi.at(-1), 'https://site.test/img/en/sm3.5/1-high.jpg');
  assert.deepEqual(savedCardSources(card, () => null, null, 'en/sm3.5/1').lo, [card.imgSrc], 'none hosted');
  assert.equal(artLabel(lo[2], 'DE'), 'EN art');
  assert.equal(artLabel(lo[2], 'EN'), null);
  assert.equal(artLabel('https://site.test/img/jp/a/1-low.jpg', 'JP'), null);
});
