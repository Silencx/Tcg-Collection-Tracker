// =============================================================================
// ui/app-page.js — the page behind the gear: messages, backup, settings, and who the data is
// from. What is about one set or binder is in More instead.
//
// One list, and a view for each line in it (index.html, #app-page). A view is a dialog of its
// own over the list, so the back button goes to the list first and then to the page.
// =============================================================================

import { enterDialog, leaveDialog } from './dialog.js';

const $ = id => document.getElementById(id);

const opened = new Map(); // view id → what to do when it opens

/** Have `fn` called each time a view opens. @param {string} id the view's id in index.html */
export const onAppView = (id, fn) => void opened.set(id, fn);

function show(id) {
  for (const view of document.querySelectorAll('.app-view')) view.hidden = view.id !== id;
}

function closeView(id) {
  show('app-menu'); // before leaveDialog: the focus goes back to a line of the list
  leaveDialog($(id));
}

function openView(id) {
  show(id);
  $(id).querySelector('.picker-body').scrollTop = 0;
  enterDialog($(id), () => closeView(id));
  opened.get(id)?.();
}

export function closeApp() {
  const view = document.querySelector('.app-view:not([hidden])');
  if (view && view.id !== 'app-menu') closeView(view.id);
  $('app-page').classList.remove('open');
  leaveDialog($('app-menu'));
}

function openApp() {
  $('app-page').classList.add('open');
  show('app-menu');
  enterDialog($('app-menu'), closeApp);
}

/** Wire the gear and its page. Called once at boot. */
export function initAppPage() {
  $('app-open').addEventListener('click', openApp);
  $('app-page').addEventListener('click', e => {
    if (e.target === e.currentTarget || e.target.closest('.picker-close')) closeApp();
    else if (e.target.closest('.app-back')) closeView(e.target.closest('.app-view').id);
    else {
      const row = e.target.closest('[data-view]');
      if (row) openView(row.dataset.view);
    }
  });
}
