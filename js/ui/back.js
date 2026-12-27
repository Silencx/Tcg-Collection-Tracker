// =============================================================================
// ui/back.js — the back button closes what is open before it leaves the page.
//
// A page can only notice "back" when there is a step in the browser's history to go back
// from. So each open dialog has one: back takes the step and closes the top dialog, and a
// dialog closed any other way gives its step up again.
// =============================================================================

/**
 * @param {object} on
 * @param {History} on.history
 * @param {() => number} on.count     how many dialogs are open
 * @param {() => void} on.closeTop    closes the one on top
 * @param {(fn: () => void) => void} [on.later]
 */
export function mkBack({ history, count, closeTop, later = fn => setTimeout(fn, 0) }) {
  let steps = 0, // of ours in the history, up to where the browser is now
    going = false; // we went back ourselves, and the browser has not answered yet

  // Left by a reload with a dialog open; it is not open any more.
  if (history.state?.dialogs) history.replaceState(null, '');

  function settle() {
    if (going) return;
    while (steps < count()) {
      // Else the browser scrolls the page to where it was when the dialog opened, also when
      // the dialog has just opened another page.
      history.scrollRestoration = 'manual';
      history.pushState({ dialogs: ++steps }, '');
    }
    if (steps > count()) {
      going = true;
      history.go(count() - steps);
    } else if (!steps) history.scrollRestoration = 'auto'; // for a reload
  }

  return {
    /** A dialog has opened. At once: a browser may skip a step that no tap led to. */
    opened: settle,
    /** One has closed. Later: often another opens right after it, which takes over its step. */
    closed: () => later(settle),
    /** The browser's 'popstate'. */
    onPop(e) {
      steps = e.state?.dialogs || 0;
      if (going) going = false;
      else
        for (let n = count(); n > steps; n = count()) {
          closeTop();
          if (count() >= n) break; // it did not close
        }
      later(settle);
    },
  };
}
