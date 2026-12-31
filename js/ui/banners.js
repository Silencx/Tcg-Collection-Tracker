// =============================================================================
// ui/banners.js — what is said when ticks cannot be saved.
//
// Storage full: a fixed banner with a Back up button, in place of storage.js's bare fallback,
// wired once at boot from main.js. It goes when everything is saved after all.
// Storage blocked: a window at the start (tellBlocked), and Home says it too (whereSaved).
// =============================================================================

import * as storage from '../storage.js';
import { ask } from './ask.js';

/** Replace storage.js's default quota handler with a consistent fixed banner. */
export function installStorageQuotaHandler() {
  const saved = () => document.getElementById('storage-quota-banner')?.remove();
  storage.setQuotaErrorHandler((key, err) => {
    console.error('[storage] write failed for key:', key, err);
    let el = document.getElementById('storage-quota-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'storage-quota-banner';
      // Presentation lives in css/style.css under #storage-quota-banner \u2014 it used to
      // be inline here AND in storage.js's fallback, two copies of one look.
      const msg = document.createElement('span');
      msg.id = 'storage-quota-msg';
      const exportBtn = document.createElement('button');
      exportBtn.textContent = 'Back up';
      exportBtn.addEventListener('click', () => {
        if (typeof window.exportData === 'function') window.exportData();
      });
      const close = document.createElement('button');
      close.textContent = '\u00d7';
      close.title = 'Dismiss';
      close.className = 'quota-close';
      close.addEventListener('click', () => el.remove());
      el.append(msg, exportBtn, close);
      document.body.appendChild(el);
    }
    el.querySelector('#storage-quota-msg').textContent = storage.FULL;
  }, saved);
}

const ALLOW = 'Allow cookies and site data for this site, then reload.';

/** The browser blocks storage: said once, before anything can be ticked. */
export const tellBlocked = () =>
  ask.tell('Your ticks will not be saved', ['This browser blocks saving, so they are gone when you close the page.', ALLOW]);

/** Where the ticks are, for the pages that say so. @returns {[string, string]} the line, and what to do when they are nowhere */
export const whereSaved = () =>
  storage.isBlocked() ? ['Your ticks are not saved: this browser blocks it', ALLOW] : ['Your ticks are saved in this browser only', ''];
