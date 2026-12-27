// =============================================================================
// ui/ask.js — the app's own questions and messages, instead of the browser's confirm(),
// prompt() and alert(). How to word one: docs/style-rules.md.
//
// Each returns a promise that is kept when the window has closed. They are methods of one
// object so that a test can answer them without a page.
// =============================================================================

import { enterDialog, leaveDialog } from './dialog.js';
import { el } from './dom.js';

/**
 * @param {object} opts
 * @param {string} opts.title
 * @param {string|string[]} [opts.text] a line, or several
 * @param {{value:string, label:string, max?:number, placeholder?:string, readOnly?:boolean}} [opts.field]
 * @param {string} [opts.act] the button that says yes; without it there is only the way out
 * @param {boolean} [opts.danger]
 * @param {string} [opts.out] the other button
 * @returns {Promise<string|true|null>} the field's text, or true; null when it was closed
 */
function show({ title, text = [], field, act, danger, out = act ? 'Cancel' : 'Close' }) {
  return new Promise(resolve => {
    const overlay = el('div', 'picker-overlay open ask'),
      box = el('form', 'picker-modal'),
      body = el('div', 'picker-body'),
      foot = el('div', 'picker-foot'),
      name = el('h2', 'ask-title', title);
    name.id = 'ask-title';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'ask-title');
    body.append(name, ...[text].flat().map(t => el('p', '', t)));

    let input = null;
    if (field) {
      input = el('input', 'picker-search');
      input.type = 'text';
      input.value = field.value;
      input.placeholder = field.placeholder || '';
      input.readOnly = !!field.readOnly;
      if (field.max) input.maxLength = field.max;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', field.label);
      body.append(input);
    }

    const close = answer => {
      if (!overlay.isConnected) return;
      overlay.remove();
      leaveDialog(box);
      resolve(answer);
    };
    const no = el('button', 'btn-plain', out);
    no.type = 'button';
    no.addEventListener('click', () => close(null));
    foot.append(no);
    if (act) {
      const yes = el('button', danger ? 'btn-main ask-danger' : 'btn-main', act);
      yes.type = 'submit';
      foot.append(yes);
    }
    box.addEventListener('submit', e => {
      e.preventDefault();
      close(act ? (input ? input.value : true) : null);
    });
    overlay.addEventListener('click', e => e.target === overlay && close(null));

    box.append(body, foot);
    overlay.append(box);
    document.body.append(overlay);
    // On "Cancel" first when something would be lost: Enter then keeps it.
    enterDialog(box, () => close(null), input || (danger ? no : foot.lastElementChild));
    input?.select();
  });
}

export const ask = {
  /** @returns {Promise<boolean>} */
  confirm: opts => show(opts).then(answer => answer === true),
  /** @returns {Promise<string|null>} null when it was closed */
  text: ({ title, text, act, ...field }) => show({ title, text, act, field: { label: title, ...field } }),
  /** @returns {Promise<void>} */
  tell: (title, text) => show({ title, text }).then(() => {}),
};

/** Before every tick of a list goes. ui/undo.js can take it back, until a reload. */
export async function confirmUntick(n, name, stays = '') {
  return (
    n < 2 ||
    ask.confirm({
      title: `Untick all ${n} cards in “${name}”?`,
      text: `${stays}You can undo this until you reload the page.`,
      act: 'Untick all',
      danger: true,
    })
  );
}

/**
 * Before the page is left after a question: closing one takes its step out of the browser's
 * history (back.js), and a page that is on its way out must not be called back by that.
 */
export function historySettled() {
  if (!globalThis.history?.state?.dialogs) return Promise.resolve();
  return new Promise(resolve => {
    window.addEventListener('popstate', () => setTimeout(resolve, 0), { once: true });
    setTimeout(resolve, 500);
  });
}
