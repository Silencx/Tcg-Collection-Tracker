// =============================================================================
// ui/offline.js — keep the app usable without internet. The work is in sw.js; this starts
// it, has it save the newest version, and says in Settings whether that is done.
// =============================================================================

import { noAnswerFrom } from '../api/img-cache.js';

const SAVE_AFTER_MS = 5000; // the page's own files and pictures go first

const TEXT = {
  ready: 'Ready. Shows pictures you have seen before. No prices.',
  busy: 'Saving…',
  not: 'Not ready yet. Keep the app open for a minute, with internet.',
  never: 'This browser cannot save the app.',
};

function say(what) {
  const line = document.getElementById('offline-state');
  if (line) line.textContent = TEXT[what];
}

function onMessage({ data }) {
  if (data?.noAnswer) noAnswerFrom(data.noAnswer);
  if ('saved' in (data || {})) say(data.saved ? 'ready' : data.busy ? 'busy' : 'not');
}

/** Called once at boot. */
export async function initOffline() {
  if (!('serviceWorker' in navigator)) return say('never');
  say('not');
  navigator.serviceWorker.addEventListener('message', onMessage);
  // On the home screen it is an app: ask the browser not to clear it when the disk is full.
  if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => {});
  try {
    await navigator.serviceWorker.register(new URL('sw.js', document.baseURI));
    const { active } = await navigator.serviceWorker.ready;
    setTimeout(() => active.postMessage('save'), SAVE_AFTER_MS);
  } catch (err) {
    console.info('[offline] not available:', err.message);
    say('never');
  }
}
