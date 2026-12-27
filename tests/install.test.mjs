import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installState } from '../js/ui/install.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15';

test('Settings says how to install the app in this browser', () => {
  assert.equal(installState({ canAsk: true }), 'ask');
  assert.equal(installState({ userAgent: IPHONE }), 'iphone');
  assert.equal(installState({ userAgent: MAC, touchPoints: 5 }), 'iphone', 'an iPad');
  assert.equal(installState({ userAgent: MAC }), 'menu');
  assert.equal(installState(), 'menu');
});

test('the installed app does not offer it again', () => {
  assert.equal(installState({ standalone: true, canAsk: true, userAgent: IPHONE }), 'installed');
});
