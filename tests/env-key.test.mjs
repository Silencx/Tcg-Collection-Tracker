// The key file itself may or may not exist on any given machine, so it can never be
// the thing under test. The PARSING is pure and exported, which is what these cover.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvValue, loadEnvKey } from '../tools/lib/env-key.mjs';

test('reads a plain KEY=VALUE line', () => {
  assert.equal(parseEnvValue('TEST_KEY=abc123', 'TEST_KEY'), 'abc123');
  assert.equal(parseEnvValue('  TEST_KEY = abc123  ', 'TEST_KEY'), 'abc123');
});

test('strips one layer of matching quotes', () => {
  assert.equal(parseEnvValue('TEST_KEY="abc123"', 'TEST_KEY'), 'abc123');
  assert.equal(parseEnvValue("TEST_KEY='abc123'", 'TEST_KEY'), 'abc123');
  // Mismatched quotes are left alone rather than half-stripped.
  assert.equal(parseEnvValue('TEST_KEY="abc123', 'TEST_KEY'), '"abc123');
});

test('ignores comments, blank lines and other keys', () => {
  const text = [
    '# a comment',
    '',
    'OTHER_KEY=nope',
    'TEST_KEY=yes',
    'TRAILING=after',
  ].join('\n');
  assert.equal(parseEnvValue(text, 'TEST_KEY'), 'yes');
  assert.equal(parseEnvValue(text, 'MISSING'), null);
});

test('a key that is present but empty counts as absent', () => {
  // Otherwise an empty value would be sent as a header and produce a confusing 401
  // rather than the intended "no key configured, skip the API" path.
  assert.equal(parseEnvValue('TEST_KEY=', 'TEST_KEY'), null);
  assert.equal(parseEnvValue('TEST_KEY=""', 'TEST_KEY'), null);
});

test('handles CRLF, which is what a Windows editor writes', () => {
  assert.equal(parseEnvValue('OTHER=1\r\nTEST_KEY=abc\r\n', 'TEST_KEY'), 'abc');
});

test('a value containing = survives (base64 keys are padded with it)', () => {
  assert.equal(parseEnvValue('TEST_KEY=ab=cd==', 'TEST_KEY'), 'ab=cd==');
});

test('the environment variable wins over the file', () => {
  const prev = process.env.TEST_KEY;
  try {
    process.env.TEST_KEY = 'from-env';
    assert.equal(loadEnvKey('TEST_KEY'), 'from-env');
  } finally {
    if (prev === undefined) delete process.env.TEST_KEY; else process.env.TEST_KEY = prev;
  }
});

test('loadEnvKey returns null, never throws, when nothing is configured', () => {
  const prev = process.env.TEST_KEY;
  try {
    delete process.env.TEST_KEY;
    // May legitimately find a real .env.local on a configured machine; the contract is
    // only that it is a non-empty string or null, and that it never throws.
    const got = loadEnvKey('TEST_KEY');
    assert.ok(got === null || (typeof got === 'string' && got.length > 0));
  } finally {
    if (prev === undefined) delete process.env.TEST_KEY; else process.env.TEST_KEY = prev;
  }
});
