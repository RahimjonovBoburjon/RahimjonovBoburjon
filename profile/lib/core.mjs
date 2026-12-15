// Shared helpers for the profile cards: themes, colours, fonts and the Card builder.
import { readFile } from 'node:fs/promises';
import subsetFont from 'subset-font';

// Colour presets: card, border, text, secondary text, and the squares from empty to full.
// "green" uses GitHub's own contribution colours.
export const PALETTES = {
  green: {
    light: { card: '#F6FAF7', border: '#D5E4D9', text: '#0D1F14', text2: '#587060', sq: ['#E2ECE5', '#9BE9A8', '#40C463', '#30A14E', '#216E39'] },
    dark: { card: '#0B130E', border: '#1B2A21', text: '#E9F5EC', text2: '#8AA494', sq: ['#141F18', '#0E4429', '#006D32', '#26A641', '#39D353'] },
  },
  blue: {
    light: { card: '#F5F8FC', border: '#D6E0EE', text: '#0B1A2E', text2: '#5A6B82', sq: ['#E1E8F2', '#B6D4FE', '#6EA8FE', '#2F7BF5', '#1450C0'] },
    dark: { card: '#0A1120', border: '#1B2740', text: '#EAF1FB', text2: '#8A9BB5', sq: ['#121C30', '#0F3470', '#1A56C4', '#3B82F6', '#7DB3FF'] },
  },
  purple: {
    light: { card: '#F9F6FC', border: '#E2D8EE', text: '#1C1029', text2: '#6E5F80', sq: ['#ECE5F4', '#D8C4F5', '#B48CF0', '#8B5CF6', '#6232C9'] },
    dark: { card: '#120D1A', border: '#261C33', text: '#F3EEFA', text2: '#A497B5', sq: ['#1C1527', '#3B2266', '#5B34A8', '#8B5CF6', '#B794FF'] },
  },
  red: {
    light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', text2: '#7A5E5A', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
    dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', text2: '#A98F8B', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
  },
};

const PAGES = { light: '#ffffff', dark: '#0d1117' };
export const THEMES = {};

/** Picks a colour preset by name; the language colours come from its squares. */
export function usePalette(name = 'green') {
  const p = PALETTES[name];
  if (!p) throw new Error(`Unknown palette "${name}". Use one of: ${Object.keys(PALETTES).join(', ')}.`);
  for (const mode of ['light', 'dark']) {
    const t = p[mode];
    THEMES[mode] = { ...t, langs: [t.sq[4], t.sq[3], t.sq[2], t.sq[1], t.border], page: PAGES[mode] };
  }
}
usePalette();

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

/** n colours spread evenly along the given colour stops. */
export function ramp(stops, n) {
  const cs = stops.map(hexToRgb);
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : (i / (n - 1)) * (cs.length - 1);
    const k = Math.min(Math.floor(t), cs.length - 2);
    const f = t - k;
    return rgbToHex(cs[k].map((v, j) => v + (cs[k + 1][j] - v) * f));
  });
}

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const num = (v) => String(Math.round(v * 100) / 100);

/** JetBrains Mono advance width is 0.6em for every glyph. */
export const textWidth = (s, size) => [...String(s)].length * size * 0.6;

export const trunc = (s, max) => ([...String(s)].length > max ? [...String(s)].slice(0, max - 1).join('') + '…' : String(s));

/** Deterministic random numbers, so the cards only change when the data does. */
export function rng(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Fonts ----------
const FONT_DIR = new URL('../node_modules/@fontsource/jetbrains-mono/files/', import.meta.url);
const FONT_FILES = { 400: 'jetbrains-mono-latin-400-normal.woff2', 700: 'jetbrains-mono-latin-700-normal.woff2' };
const fontBuffers = {};
const subsetCache = new Map();

async function subsetBase64(weight, chars) {
  const key = `${weight}:${chars}`;
  if (!subsetCache.has(key)) {
    subsetCache.set(key, (async () => {
      fontBuffers[weight] ??= await readFile(new URL(FONT_FILES[weight], FONT_DIR));
      const out = await subsetFont(fontBuffers[weight], chars, { targetFormat: 'woff2' });
      return out.toString('base64');
    })());
  }
  return subsetCache.get(key);
}

const uniqueChars = (s) => [...new Set([...s, ' '])].sort().join('');

// ---------- Icons ----------
// Simple line icons (24x24, stroked) for logos that simple-icons does not ship.
export const LINE_ICONS = {
  web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3.2 3.3 3.2 14.7 0 18M12 3c-3.2 3.3-3.2 14.7 0 18',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  mail: 'M3 6h18v12H3zM3 6l9 7 9-7',
  linkedin: 'M4 4h16v16H4zM8 11v5M8 8v.01M12 16v-5M12 13.5a2.5 2.5 0 0 1 5 0V16',
};

/** motion: loop (build, hold, clear, again) or once (build on load, then stay). */
export const MOTION = { once: false };

// ---------- Card ----------
/**
 * A card is an SVG with its own CSS keyframes. Every animated element builds in
 * with its own delay, holds, clears and builds again each `period` seconds.
 * `build` is the largest delay used, `gap` how long the card stays empty.
 * Without animation (reduced motion) every element rests in its finished state.
 */
export class Card {
  constructor({ w, h, period = 12, build = 2, gap = 0.6, title = '', label = '', sample = false }) {
    Object.assign(this, { w, h, period, build, gap, title });
    this.body = [];
    this.chars = { 400: '', 700: '' };
    this.delays = new Set();
    this.rect(0.75, 0.75, w - 1.5, h - 1.5, 'fr', { rx: 18 });
    if (label) {
      this.rect(40, 29, 12, 12, 'ac', { rx: 3 });
      this.text(62, 40, label, { size: 18, cls: 't2' });
    }
    if (sample) {
      const tw = textWidth('Sample data', 15) + 24;
      this.rect(w - 40 - tw, 20, tw, 28, 'pill-ac', { rx: 14 });
      this.text(w - 40 - tw / 2, 39, 'Sample data', { size: 15, cls: 'ac', anchor: 'middle' });
    }
  }

  /** Class list for an animation kind and a delay in seconds. */
  cls(kind, delay = 0) {
    if (!kind) return '';
    const k = Math.max(0, Math.round(delay * 20));
    this.delays.add(k);
    return `${kind} d${k}`;
  }

  push(s) {
    this.body.push(s);
  }

  rect(x, y, w, h, cls, { rx = 0, anim, delay = 0 } = {}) {
    const c = [cls, this.cls(anim, delay)].filter(Boolean).join(' ');
    this.body.push(
      `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${rx ? ` rx="${num(rx)}"` : ''} class="${c}"/>`,
    );
  }

  /** content: a string, or an array of [text, class?, weight?] spans. */
  text(x, y, content, { size = 20, weight = 400, cls = 'tx', anchor = 'start', anim, delay = 0 } = {}) {
    const spans = typeof content === 'string' ? [[content]] : content;
    let inner = '';
    for (const [s, c, w] of spans) {
      this.chars[w ?? weight] += s;
      inner += c || w ? `<tspan${c ? ` class="${c}"` : ''}${w ? ` font-weight="${w}"` : ''}>${esc(s)}</tspan>` : esc(s);
    }
    const c = [cls, this.cls(anim, delay)].filter(Boolean).join(' ');
    this.body.push(
      `<text x="${num(x)}" y="${num(y)}" font-size="${size}"${weight !== 400 ? ` font-weight="${weight}"` : ''}${
        anchor !== 'start' ? ` text-anchor="${anchor}"` : ''
      } class="${c}">${inner}</text>`,
    );
  }

  /** A logo: a simple-icons icon (filled) or a line icon (stroked), size x size at (x, y). */
  icon(ic, x, y, size, cls) {
    const s = size / 24;
    const t = `transform="translate(${num(x)} ${num(y)}) scale(${num(s)})"`;
    if (ic?.path) this.body.push(`<path class="${cls}" ${t} d="${ic.path}"/>`);
    else this.body.push(`<path class="${cls}-s" ${t} d="${LINE_ICONS[ic] ?? LINE_ICONS.code}"/>`);
  }

  keyframes() {
    const T = this.period;
    const P = (s) => `${Math.min(100, Math.max(0, (s / T) * 100)).toFixed(2)}%`;
    const hold = T - this.build - this.gap;
    const out = hold + 0.3;
    const once = MOTION.once;
    const kf = (name, hidden, over, shown) =>
      `@keyframes ${name}{0%{opacity:0;transform:${hidden}}${P(0.22)}{opacity:1;transform:${over}}` +
      (once
        ? `${P(0.42)},100%{opacity:1;transform:${shown}}}`
        : `${P(0.42)},${P(hold)}{opacity:1;transform:${shown}}${P(out)},100%{opacity:0;transform:${hidden}}}`);
    return [
      kf('pop', 'scale(.2)', 'scale(1.15)', 'scale(1)'),
      kf('fade', 'none', 'none', 'none'),
      kf('rise', 'translateY(14px)', 'translateY(-2px)', 'translateY(0)'),
      kf('drop', 'translateY(-70px)', 'translateY(3px)', 'translateY(0)'),
      kf('flip', 'scaleX(0)', 'scaleX(1.06)', 'scaleX(1)'),
      once
        ? `@keyframes grow{0%{transform:scaleY(0)}${P(this.build)},100%{transform:scaleY(1)}}`
        : `@keyframes grow{0%{opacity:1;transform:scaleY(0)}${P(this.build)},${P(hold)}{opacity:1;transform:scaleY(1)}${P(out)},100%{opacity:0;transform:scaleY(1)}}`,
      `@keyframes glow{0%{opacity:0}${P(0.25)}{opacity:.35}${P(0.9)},100%{opacity:0}}`,
    ].join('');
  }

  async svg(themeName) {
    const t = THEMES[themeName];
    const face = ramp(t.sq.slice(1), 7);
    const fonts = [];
    for (const w of [400, 700]) {
      if (!this.chars[w]) continue;
      const b64 = await subsetBase64(w, uniqueChars(this.chars[w]));
      fonts.push(`@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${b64}) format("woff2")}`);
    }
    const colors = [
      `.fr{fill:${t.card};stroke:${t.border};stroke-width:1.5}`,
      `.tx{fill:${t.text}}.t2{fill:${t.text2}}.ac{fill:${t.sq[3]}}.a4{fill:${t.sq[4]}}.gw{fill:#fff}`,
      `.a4-s{fill:none;stroke:${t.sq[4]};stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}`,
      t.sq.map((c, i) => `.l${i}{fill:${c}}`).join(''),
      face.map((c, i) => `.f${i}{fill:${c}}`).join(''),
      t.langs.map((c, i) => `.g${i}{fill:${c}}`).join(''),
      `.tile{stroke:${t.border};stroke-width:1}`,
      `.pill{fill:none;stroke:${t.border};stroke-width:1.5}.pill-ac{fill:none;stroke:${t.sq[3]};stroke-width:1.5}`,
      ramp(THEMES.dark.sq, 8).map((c, i) => `.m${i}{fill:none;stroke:${c};stroke-width:4}`).join(''),
      `.me{fill:${THEMES.dark.sq[0]}}.mp{fill:${THEMES.dark.card};stroke:${t.border};stroke-width:1.5}`,
      `.hl{fill:none;stroke:${t.sq[4]};stroke-width:1.5}`,
    ].join('');
    const delays = [...this.delays].sort((a, b) => a - b).map((k) => `.d${k}{animation-delay:${num(k / 20)}s}`).join('');
    const motion =
      `@media (prefers-reduced-motion:no-preference){` +
      `.p,.r,.dr,.fl,.gr,.gl,.fd{animation:${this.period}s ${MOTION.once ? '1 both' : 'infinite backwards'};transform-box:fill-box;transform-origin:50% 50%}` +
      `.fd{animation-name:fade}.p{animation-name:pop}.r{animation-name:rise}.dr{animation-name:drop}.fl{animation-name:flip}` +
      `.gr{animation-name:grow;animation-timing-function:linear;transform-origin:50% 0}.gl{animation-name:glow}` +
      `${delays}${this.keyframes()}}`;
    const css = `${fonts.join('')}text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,monospace}${colors}.gl{opacity:0}${motion}`;
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(this.title)}">` +
      `<title>${esc(this.title)}</title><style>${css}</style>${this.body.join('')}</svg>`
    );
  }
}
