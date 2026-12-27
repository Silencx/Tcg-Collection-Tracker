// =============================================================================
// ui/install.js — "Install app" in Settings: a button where the browser lets a page ask for
// it, and else how to do it yourself. It never asks by itself.
// =============================================================================

const TEXT = {
  installed: 'You are using the installed app.',
  done: 'Installed. You can open it from your home screen or your list of apps.',
  ask: 'Puts the app on this device with its own icon. Your ticks stay the same.',
  iphone:
    'In Safari, tap Share, then Add to Home Screen. The app starts with an empty list there: ' +
    'export a backup here first, and import it in the app.',
  menu: 'Open your browser’s menu and choose Install app or Add to Home screen.',
};

/** Which of TEXT fits this browser. */
export function installState({ standalone = false, canAsk = false, userAgent = '', touchPoints = 0 } = {}) {
  if (standalone) return 'installed';
  if (canAsk) return 'ask';
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'iphone';
  return 'menu';
}

let asking = null; // the browser's own question, kept until the button is pressed

function draw(state) {
  const line = document.getElementById('install-state'),
    button = document.getElementById('install-app');
  if (!line || !button) return;
  line.textContent = TEXT[state];
  button.hidden = state !== 'ask';
}

const now = () =>
  installState({
    standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    canAsk: !!asking,
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
  });

async function ask() {
  const question = asking;
  asking = null; // it can be asked once; the browser sends a new one when it may be asked again
  question?.prompt();
  const answer = await question?.userChoice;
  draw(answer?.outcome === 'accepted' ? 'done' : now());
}

/** Called once at boot. */
export function initInstall() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // no bar of the browser's own over the page
    asking = e;
    draw(now());
  });
  window.addEventListener('appinstalled', () => {
    asking = null;
    draw('done');
  });
  document.getElementById('install-app')?.addEventListener('click', ask);
  draw(now());
}
