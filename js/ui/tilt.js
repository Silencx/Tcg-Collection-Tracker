// =============================================================================
// ui/tilt.js — the large card leans to the mouse, with a soft shine where it is (css:
// .preview-card). Only for a mouse: a finger scrolls. Not for who asked for less movement.
// =============================================================================

const MOST = 9; // degrees, at the edge

/** Where the pointer is on the card (0 to 1 each way) → how the card leans, in degrees. */
export const leanOf = (x, y) => ({ rx: (0.5 - y) * 2 * MOST, ry: (x - 0.5) * 2 * MOST });

/** @param {Element} box what the pointer moves over; the css of its picture reads the values */
export function initTilt(box) {
  const wanted = matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
  const share = (at, from, size) => Math.min(1, Math.max(0, (at - from) / size));
  box.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || !wanted.matches) return;
    const r = box.getBoundingClientRect(),
      x = share(e.clientX, r.left, r.width),
      y = share(e.clientY, r.top, r.height),
      { rx, ry } = leanOf(x, y);
    for (const [name, value] of Object.entries({ rx: `${rx}deg`, ry: `${ry}deg`, gx: `${x * 100}%`, gy: `${y * 100}%` }))
      box.style.setProperty(`--${name}`, value);
    box.classList.add('leans');
  });
  box.addEventListener('pointerleave', () => {
    box.classList.remove('leans');
    box.style.removeProperty('--rx');
    box.style.removeProperty('--ry');
  });
}
