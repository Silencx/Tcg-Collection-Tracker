// =============================================================================
// ui/palette-model.js — the colour themes: a colour, light or dark. DOM-free.
//
// One theme is one class on <body> (css/style.css), and that class is what is stored, shared
// and backed up. Light Forest is the page without a class; dark Slate was the only dark theme
// once, and keeps the short name it had then.
// =============================================================================

/** Colour → its class when light, and when dark. In the order Settings has them. */
export const COLOURS = {
  forest: ['', 'palette-dark-forest'],
  ocean: ['palette-ocean', 'palette-dark-ocean'],
  dusk: ['palette-dusk', 'palette-dark-dusk'],
  fire: ['palette-fire', 'palette-dark-fire'],
  mono: ['palette-mono', 'palette-dark-mono'],
  slate: ['palette-slate', 'palette-dark'],
};

/** Every class there is, to take the last theme off with. */
export const PALETTES = Object.values(COLOURS).flat().filter(Boolean);

/** The class of a colour. */
export const paletteOf = (colour, dark) => COLOURS[colour][dark ? 1 : 0];

/** What a class stands for; one that does not exist is light Forest, as the page then is. */
export function readPalette(cls) {
  const colour = Object.keys(COLOURS).find(c => COLOURS[c].includes(cls)) || 'forest';
  return { colour, dark: COLOURS[colour][1] === cls };
}
