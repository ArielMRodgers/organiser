const KEY = 'organiser-theme';
const FIELDS = ['bg', 'panel', 'ink', 'accent'];
const HEX = /^#[0-9a-f]{6}$/;

export const THEME_PALETTE = [
  '#ffffff', '#f4f1ea', '#eef1f2', '#e3e8ec', '#c9d1d6', '#8a969e', '#3a4750', '#1d2a33',
  '#1d272e', '#141b20', '#000000', '#1f5f7a', '#2f7d4f', '#7a3f8f', '#b5532d', '#d4a017'
];

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => '#' + c.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');

export function mixHex(a, b, weightA){
  const x = rgb(a), y = rgb(b);
  return hex(x.map((n, i) => n * weightA + y[i] * (1 - weightA)));
}

function luminance(h){
  const [r, g, b] = rgb(h).map(n => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b){
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const readableOn = c => contrast(c, '#ffffff') >= contrast(c, '#000000') ? '#ffffff' : '#000000';

// Only four colours are chosen; the rest are mixed from them so faint text, lines and chips always match.
export function themeVars(t){
  return {
    '--bg': t.bg, '--panel': t.panel, '--ink': t.ink, '--accent': t.accent,
    '--muted': mixHex(t.ink, t.panel, 0.62),
    '--line': mixHex(t.ink, t.panel, 0.16),
    '--chip': mixHex(t.accent, t.panel, 0.14),
    '--accent-ink': readableOn(t.accent),
    'color-scheme': readableOn(t.bg) === '#ffffff' ? 'dark' : 'light'
  };
}

export function loadTheme(store = localStorage){
  try {
    const t = JSON.parse(store.getItem(KEY));
    return t && FIELDS.every(f => HEX.test(t[f])) ? Object.fromEntries(FIELDS.map(f => [f, t[f]])) : null;
  } catch(e){ return null; }
}

export function saveTheme(t, store = localStorage){
  if (t) store.setItem(KEY, JSON.stringify(Object.fromEntries(FIELDS.map(f => [f, t[f]]))));
  else store.removeItem(KEY);
}
