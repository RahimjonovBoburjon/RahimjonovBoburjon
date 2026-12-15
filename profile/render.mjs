// Draws every profile card in light and dark into profile/cards/, then writes README.md and profile/preview.html.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import { Card, MOTION, THEMES, esc, rng, textWidth, trunc, usePalette } from './lib/core.mjs';
import { avatarGrid, mosaicGrid } from './lib/avatar.mjs';
import { glyph } from './lib/pixelfont.mjs';

const dir = new URL('./', import.meta.url);
const root = new URL('../', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', dir), 'utf8'));
usePalette(cfg.palette ?? 'green');
MOTION.once = cfg.motion === 'once';
const dataFile = new URL('data/github.json', dir);
const real = existsSync(dataFile) ? JSON.parse(await readFile(dataFile, 'utf8')) : null;
const sample = !real;
const data = real ?? sampleData();
if (sample) console.log('No fetched data in profile/data/github.json: using sample data.');

// ---------- Data helpers ----------
function sampleData() {
  const r = rng(`${cfg.username}-sample`);
  const today = new Date();
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  let start = end - 364 * 864e5;
  start -= new Date(start).getUTCDay() * 864e5;
  const weeks = [];
  for (let t = start; t <= end; t += 864e5) {
    const d = new Date(t);
    if (d.getUTCDay() === 0) weeks.push([]);
    const busy = d.getUTCDay() % 6 === 0 ? 0.35 : 0.75;
    const count = r() < busy ? Math.floor(r() * r() * 14) + 1 : 0;
    weeks.at(-1).push({ date: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), count, level: count === 0 ? 0 : Math.min(4, Math.ceil(count / 3.5)) });
  }
  const total = weeks.flat().reduce((s, d) => s + d.count, 0);
  return {
    commits: 640, prs: 48, issues: 21, stars: 32, repos: 65,
    languages: [{ name: 'Vue', size: 41 }, { name: 'JavaScript', size: 22 }, { name: 'Python', size: 18 }, { name: 'TypeScript', size: 11 }, { name: 'CSS', size: 8 }],
    repoMeta: {},
    calendar: { total, weeks },
  };
}

function streaks(days) {
  let longest = { len: 0 }, run = null;
  for (const d of days) {
    if (d.count > 0) {
      run = run ? { ...run, end: d.date, len: run.len + 1 } : { start: d.date, end: d.date, len: 1 };
      if (run.len > longest.len) longest = { ...run };
    } else run = null;
  }
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today may simply not have started yet
  const current = { len: 0 };
  if (i >= 0 && days[i].count > 0) current.end = days[i].date;
  while (i >= 0 && days[i].count > 0) {
    current.start = days[i].date;
    current.len++;
    i--;
  }
  return { longest, current };
}

/** Top languages as whole percentages that add up to 100 (largest remainder). */
function topLanguages(langs, n = 4) {
  const total = langs.reduce((s, l) => s + l.size, 0);
  if (!total) return [];
  const top = langs.slice(0, n).map((l) => ({ ...l }));
  const rest = langs.slice(n).reduce((s, l) => s + l.size, 0);
  if (rest > 0) top.push({ name: 'Other', size: rest });
  const exact = top.map((l) => (l.size / total) * 100);
  const pct = exact.map(Math.floor);
  let left = 100 - pct.reduce((a, b) => a + b, 0);
  exact.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => left-- > 0 && pct[i]++);
  return top.map((l, i) => ({ name: l.name, pct: pct[i] })).filter((l) => l.pct > 0);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (s) => { const d = new Date(`${s}T00:00:00Z`); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const fmtNum = (v) => (v >= 10000 ? `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : v.toLocaleString('en-US'));
const range = (s) => (s.len ? (s.start === s.end ? fmtDate(s.start) : `${fmtDate(s.start)} – ${fmtDate(s.end)}`) : 'no streak yet');

const missingIcons = new Set();
function iconFor(slug) {
  const ic = slug && simpleIcons[`si${slug[0].toUpperCase()}${slug.slice(1)}`];
  if (!ic && slug && !(slug in { web: 1, code: 1, mail: 1, linkedin: 1 })) missingIcons.add(slug);
  return ic ?? slug;
}

function wrap(text, max) {
  const lines = [''];
  for (const w of String(text).split(/\s+/)) {
    if (lines.at(-1) && (lines.at(-1) + ' ' + w).length > max) lines.push(w);
    else lines[lines.length - 1] = lines.at(-1) ? `${lines.at(-1)} ${w}` : w;
  }
  return lines;
}

const days = data.calendar.weeks.flat();
const { longest, current } = streaks(days);
const hidden = new Set((cfg.hideLanguages ?? []).map((l) => l.toLowerCase()));
const langs = topLanguages(data.languages.filter((l) => !hidden.has(l.name.toLowerCase())));
const STATS = {
  commits: ['commits', data.commits],
  prs: ['PRs', data.prs],
  issues: ['issues', data.issues],
  contributions: ['contribs', data.calendar.total],
  stars: ['stars', data.stars],
  repos: ['repos', data.repos],
  followers: ['followers', data.followers ?? 0],
};
const YEARLY = new Set(['commits', 'prs', 'issues', 'contributions']);
const avatarFile = new URL(cfg.avatar?.file ?? 'avatar.jpg', dir);
const face = !existsSync(avatarFile)
  ? null
  : cfg.avatar?.mode === 'mosaic'
    ? await mosaicGrid(avatarFile.pathname, cfg.avatar)
    : await avatarGrid(avatarFile.pathname, cfg.avatar);
if (!face) console.log(`No photo at profile/${cfg.avatar?.file ?? 'avatar.jpg'}: the header shows a plain grid instead.`);

// ---------- Cards ----------
function header(theme) {
  const mosaic = cfg.avatar?.mode === 'mosaic' && face;
  const MP = 5; // mosaic pitch: 4px squares, 1px gaps
  const FACE = mosaic ? face.length * MP : 340;
  const H = FACE + 80;
  const c = new Card({ w: 1280, h: H, period: 13, build: 2.6, title: `${cfg.fullName}: ${cfg.role}, ${cfg.location}` });
  const X0 = 40, Y0 = 40;
  if (mosaic) {
    // The photo as a big mosaic on a dark screen panel (the same in both themes),
    // drawn row by row like a screen scanning in. Each row is one path per shade.
    const M = face.length, P = MP;
    c.rect(X0 - 12, Y0 - 12, FACE + 23, FACE + 23, 'mp', { rx: 16 });
    c.push(`<defs><pattern id="e" x="${X0}" y="${Y0}" width="${P}" height="${P}" patternUnits="userSpaceOnUse"><rect width="${P - 1}" height="${P - 1}" class="me"/></pattern></defs>`);
    c.push(`<rect x="${X0}" y="${Y0}" width="${FACE - 1}" height="${FACE - 1}" fill="url(#e)"/>`);
    for (let y = 0; y < M; y++) {
      const paths = [];
      for (let lv = 1; lv <= 7; lv++) {
        let d = '', prev = -1;
        for (let x = 0; x < M; x++) {
          if (face[y][x] !== lv) continue;
          d += prev < 0 ? `M${X0 + x * P} ${Y0 + y * P + (P - 1) / 2}h${P - 1}` : `m${(x - prev) * P - (P - 1)} 0h${P - 1}`;
          prev = x;
        }
        if (d) paths.push(`<path class="m${lv}" d="${d}"/>`);
      }
      if (paths.length) c.push(`<g class="${c.cls('fd', (y / M) * 1.8)}">${paths.join('')}</g>`);
    }
  } else {
    // The photo as a 40x40 grid.
    const g = face?.[theme];
    const N = 40, P = 8.5, S = 7;
    const rf = rng(`${cfg.username}-face`);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const v = g ? g[y][x] : rf() < 0.5 ? -1 : Math.floor(rf() * 4);
        if (v < 0) c.rect(X0 + x * P, Y0 + y * P, S, S, v === -2 ? 'l1' : 'l0', { rx: 1.6 });
        else c.rect(X0 + x * P, Y0 + y * P, S, S, `f${v}`, { rx: 1.6, anim: 'p', delay: ((x + y) / (2 * (N - 1))) * 1.8 });
      }
    }
  }
  // Name in a 5x7 pixel font over a random contribution graph, centred on the right.
  const name = cfg.name.toUpperCase().slice(0, 8);
  const NX = X0 + FACE + 56;
  const COLS = 49, ROWS = 13, NP = Math.min(16, (1240 - NX) / COLS), NS = NP * 0.8, R = NP * 0.2;
  const NY = Math.round((H - (ROWS * NP + 170)) / 2);
  const nameW = name.length * 6 - 1, off = Math.floor((COLS - nameW) / 2), top = 3;
  const lit = [];
  [...name].forEach((ch, i) => glyph(ch).forEach((row, r) => [...row].forEach((b, k) => b === '1' && lit.push([off + i * 6 + k, top + r]))));
  const rand = rng(cfg.username);
  for (let r = 0; r < ROWS; r++) {
    for (let col = 0; col < COLS; col++) {
      const x = rand();
      c.rect(NX + col * NP, NY + r * NP, NS, NS, `l${x < 0.72 ? 0 : x < 0.97 ? 1 : 2}`, { rx: R });
    }
  }
  for (const [col, r] of lit) {
    c.rect(NX + col * NP, NY + r * NP, NS, NS, 'l4', { rx: R, anim: 'p', delay: 0.5 + ((col - off) / nameW) * 1.7 });
  }
  for (const [col, r] of lit) {
    c.rect(NX + col * NP, NY + r * NP, NS, NS, 'gw', { rx: R, anim: 'gl', delay: 3 + (col - off) * 0.035 });
  }
  const ty = NY + ROWS * NP + 60;
  c.text(NX, ty, cfg.role, { size: 32, weight: 700, anim: 'r', delay: 2.0 });
  c.text(NX, ty + 40, cfg.location, { size: 21, cls: 't2', anim: 'r', delay: 2.2 });
  c.text(NX, ty + 76, `github.com/${cfg.username}`, { size: 19, cls: 'ac', anim: 'r', delay: 2.4 });
  return c;
}

function about() {
  const items = cfg.about, n = items.length, rowH = 48, top = 112;
  const c = new Card({
    w: 1280, h: top + (n - 1) * rowH + 56, period: 12, build: 0.3 * (n - 1) + 0.4,
    label: 'about — git log --graph --oneline',
    title: `About ${cfg.fullName}: ${items.map((i) => i.message).join('; ')}`,
  });
  const lx = 62;
  c.rect(lx - 1.5, top - 8, 3, (n - 1) * rowH, 'l2', { anim: 'gr' });
  items.forEach((it, i) => {
    const y = top + i * rowH, d = i * 0.3;
    c.rect(lx - 8, y - 16, 16, 16, i === 0 ? 'l4' : 'l3', { rx: 4, anim: 'p', delay: d });
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    const head = i === 0 ? [['(', 't2'], ['HEAD -> ', 'a4', 700], ['main', 'ac', 700], [') ', 't2']] : [];
    const used = 8 + (i === 0 ? 15 : 0);
    const room = Math.floor((1240 - textWidth(it.date, 18) - 32 - 96) / 12) - used;
    c.text(96, y - 2, [[`${hash} `, 'ac'], ...head, [trunc(it.message, room), 'tx']], { size: 20, anim: 'r', delay: d + 0.05 });
    c.text(1240, y - 2, it.date, { size: 18, cls: 't2', anchor: 'end', anim: 'r', delay: d + 0.1 });
  });
  return c;
}

function stack() {
  const items = cfg.stack.slice(0, 16), per = 8, rows = Math.ceil(items.length / per);
  const S = 136, G = 16, X0 = 40, Y0 = 72;
  const c = new Card({
    w: 1280, h: Y0 + rows * S + (rows - 1) * G + 40, period: 12, build: 0.12 * (items.length - 1) + 0.3,
    label: 'stack', title: `Tech stack: ${items.map((i) => i.name).join(', ')}`,
  });
  items.forEach((it, i) => {
    const x = X0 + (i % per) * (S + G), y = Y0 + Math.floor(i / per) * (S + G);
    c.push(`<g class="${c.cls('fl', i * 0.12)}">`);
    c.rect(x, y, S, S, 'l0 tile', { rx: 16 });
    c.icon(iconFor(it.icon), x + S / 2 - 26, y + 26, 52, 'a4');
    c.text(x + S / 2, y + 112, trunc(it.name, 12), { size: 17, cls: 't2', anchor: 'middle' });
    c.push('</g>');
  });
  return c;
}

function stats() {
  const keys = (cfg.stats ?? ['commits', 'prs', 'issues', 'stars', 'repos']).filter((k) => STATS[k]).slice(0, 5);
  const items = keys.map((k) => STATS[k]);
  const yearly = keys.filter((k) => YEARLY.has(k)).map((k) => STATS[k][0]);
  const c = new Card({
    w: 630, h: 400, period: 12, build: 1.9, label: 'stats', sample,
    title: `GitHub stats: ${items.map(([k, v]) => `${v} ${k}`).join(', ')}${sample ? ' (sample data)' : ''}`,
  });
  const max = Math.max(...items.map((i) => i[1]), 1);
  const MAXB = 10, BW = 56, BH = 16, BP = 20, base = 312;
  items.forEach(([label, v], j) => {
    const cx = 95 + j * 110;
    const nb = v > 0 ? Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(max + 1)) * MAXB)) : 0;
    if (!nb) c.rect(cx - BW / 2, base - BH, BW, BH, 'l0', { rx: 3 });
    for (let k = 0; k < nb; k++) {
      c.rect(cx - BW / 2, base - (k + 1) * BP + (BP - BH), BW, BH, `l${1 + Math.min(3, Math.floor((k / MAXB) * 4))}`, {
        rx: 3, anim: 'dr', delay: j * 0.25 + k * 0.06,
      });
    }
    c.text(cx, base - Math.max(nb, 1) * BP - 10, fmtNum(v), { size: 24, weight: 700, anchor: 'middle', anim: 'r', delay: j * 0.25 + nb * 0.06 + 0.1 });
    c.text(cx, base + 30, label, { size: 18, cls: 't2', anchor: 'middle' });
  });
  if (yearly.length) c.text(40, 374, `${yearly.join(', ')}: last 12 months`, { size: 16, cls: 't2' });
  return c;
}

function languages() {
  const c = new Card({
    w: 630, h: 400, period: 12, build: 2.0, label: 'languages', sample,
    title: `Top languages: ${langs.map((l) => `${l.name} ${l.pct}%`).join(', ')}${sample ? ' (sample data)' : ''}`,
  });
  const cells = langs.flatMap((l, i) => Array(l.pct).fill(i));
  const P = 27, S = 23, X0 = 40, Y0 = 86;
  for (let idx = 0; idx < 100; idx++) {
    const x = X0 + (idx % 10) * P, y = Y0 + Math.floor(idx / 10) * P;
    if (idx < cells.length) c.rect(x, y, S, S, `g${cells[idx]}`, { rx: 4, anim: 'p', delay: idx * 0.018 });
    else c.rect(x, y, S, S, 'l0', { rx: 4 });
  }
  langs.forEach((l, i) => {
    const y = 122 + i * 50, d = i * 0.25;
    c.rect(352, y - 16, 18, 18, `g${i}`, { rx: 4, anim: 'p', delay: d });
    c.text(382, y, trunc(l.name, 11), { size: 19, anim: 'r', delay: d });
    c.text(590, y, `${l.pct}%`, { size: 19, weight: 700, anchor: 'end', anim: 'r', delay: d + 0.05 });
  });
  if (!langs.length) c.text(352, 122, 'no public code yet', { size: 18, cls: 't2' });
  if (hidden.size) c.text(352, 374, `${cfg.hideLanguages.join(', ')} hidden`, { size: 16, cls: 't2' });
  return c;
}

function streak() {
  const c = new Card({
    w: 1280, h: 350, period: 13, build: 2.6, label: 'contributions — last 12 months', sample,
    title: `${data.calendar.total} contributions in the last year. Current streak ${current.len} days, longest streak ${longest.len} days.${sample ? ' (sample data)' : ''}`,
  });
  const P = 16, S = 13, X0 = 40, Y0 = 124;
  const weeks = data.calendar.weeks;
  // Month labels where a month starts, skipping ones that would collide.
  const marks = [];
  weeks.forEach((w, wi) => {
    const m = new Date(`${w[0].date}T00:00:00Z`).getUTCMonth();
    if (wi === 0 || m !== new Date(`${weeks[wi - 1][0].date}T00:00:00Z`).getUTCMonth()) marks.push([wi, m]);
  });
  marks.forEach(([wi, m], k) => {
    if (marks[k + 1] && marks[k + 1][0] - wi < 3) return;
    c.text(X0 + wi * P, Y0 - 12, MONTHS[m], { size: 15, cls: 't2' });
  });
  const pos = new Map();
  weeks.forEach((w, wi) => w.forEach((d) => {
    const x = X0 + wi * P, y = Y0 + d.weekday * P;
    pos.set(d.date, [x, y]);
    c.rect(x, y, S, S, `l${d.level}`, { rx: 3, anim: 'p', delay: wi * 0.018 });
  }));
  if (longest.len) {
    const run = days.filter((d) => d.date >= longest.start && d.date <= longest.end);
    const step = Math.min(0.08, 1.3 / run.length);
    run.forEach((d, k) => {
      const [x, y] = pos.get(d.date);
      c.rect(x + 1, y + 1, S - 2, S - 2, 'hl', { rx: 2.5, anim: 'p', delay: 1.2 + k * step });
    });
  }
  // Legend.
  const ly = Y0 + 7 * P + 40;
  c.text(X0, ly, 'less', { size: 15, cls: 't2' });
  [0, 1, 2, 3, 4].forEach((l) => c.rect(X0 + 48 + l * 18, ly - 12, 13, 13, `l${l}`, { rx: 3 }));
  c.text(X0 + 48 + 5 * 18 + 6, ly, 'more', { size: 15, cls: 't2' });
  c.rect(X0 + 231, ly - 11, 11, 11, 'hl', { rx: 2.5 });
  c.text(X0 + 252, ly, 'longest streak', { size: 15, cls: 't2' });
  // Numbers.
  const blocks = [
    [fmtNum(data.calendar.total), 'contributions', days.length ? `since ${fmtDate(days[0].date)}, ${days[0].date.slice(0, 4)}` : ''],
    [`${current.len} ${current.len === 1 ? 'day' : 'days'}`, 'current streak', range(current)],
    [`${longest.len} ${longest.len === 1 ? 'day' : 'days'}`, 'longest streak', range(longest)],
  ];
  blocks.forEach(([big, label, sub], i) => {
    const y = 100 + i * 88, x = 940, d = 0.6 + i * 0.3;
    c.text(x, y, big, { size: 28, weight: 700, anim: 'r', delay: d });
    c.text(x, y + 26, label, { size: 17, cls: 't2', anim: 'r', delay: d + 0.1 });
    c.text(x, y + 48, sub, { size: 16, cls: 'ac', anim: 'r', delay: d + 0.2 });
  });
  return c;
}

function projectsHead() {
  const c = new Card({ w: 1280, h: 110, period: 12, build: 1.0, title: 'Projects' });
  c.text(40, 66, [['$ ', 'ac', 700], ['ls ~/projects', 'tx', 700]], { size: 30, anim: 'r' });
  c.text(1240, 66, 'selected public repos', { size: 18, cls: 't2', anchor: 'end', anim: 'r', delay: 0.2 });
  const r = rng('projects');
  for (let i = 0; i < 12; i++) c.rect(316 + i * 22, 44, 16, 16, `l${1 + Math.floor(r() * 4)}`, { rx: 3, anim: 'p', delay: 0.3 + i * 0.06 });
  return c;
}

function project(p) {
  const meta = data.repoMeta?.[p.repo] ?? {};
  const c = new Card({ w: 630, h: 220, period: 12, build: 1.2, title: `${p.repo}: ${p.description}` });
  const r = rng(p.repo);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) {
    c.rect(486 + x * 20, 30 + y * 20, 16, 16, `l${1 + Math.floor(r() * 4)}`, { rx: 3, anim: 'p', delay: (x + y) * 0.08 });
  }
  c.text(40, 64, trunc(p.name ?? p.repo, 26), { size: 26, weight: 700, anim: 'r' });
  const lines = wrap(p.description, 50);
  if (lines.length > 2) lines[1] = trunc(`${lines[1]} ${lines[2]}`, 50);
  lines.slice(0, 2).forEach((ln, k) => c.text(40, 106 + k * 28, ln, { size: 18, cls: 't2', anim: 'r', delay: 0.15 + k * 0.1 }));
  let x = 40;
  const yb = 182;
  const lang = meta.language ?? p.language;
  if (lang) {
    c.rect(x, yb - 13, 14, 14, 'ac', { rx: 3, anim: 'p', delay: 0.5 });
    c.text(x + 22, yb, lang, { size: 17, anim: 'r', delay: 0.5 });
    x += 22 + textWidth(lang, 17) + 22;
  }
  (p.tags ?? []).forEach((tag, k) => {
    const w = textWidth(tag, 15) + 24;
    if (x + w > 520) return;
    c.rect(x, yb - 20, w, 28, 'pill', { rx: 14, anim: 'p', delay: 0.6 + k * 0.08 });
    c.text(x + w / 2, yb - 1, tag, { size: 15, cls: 't2', anchor: 'middle', anim: 'r', delay: 0.6 + k * 0.08 });
    x += w + 10;
  });
  if (meta.stars != null) {
    const sx = 590 - textWidth(String(meta.stars), 17) - 24;
    c.push(`<path class="a4" transform="translate(${sx} ${yb - 16}) scale(.75)" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/>`);
    c.text(590, yb, String(meta.stars), { size: 17, weight: 700, anchor: 'end' });
  }
  return c;
}

function link(l) {
  const c = new Card({ w: 300, h: 96, period: 11, build: 0.5, title: `${l.label}: ${l.handle}` });
  c.push(`<g class="${c.cls('p', 0)}">`);
  c.icon(iconFor(l.icon), 26, 30, 36, 'a4');
  c.push('</g>');
  c.text(80, 46, l.label, { size: 22, weight: 700, anim: 'r', delay: 0.15 });
  c.text(80, 72, trunc(l.handle, 20), { size: 16, cls: 't2', anim: 'r', delay: 0.3 });
  return c;
}

function footer() {
  const c = new Card({ w: 1280, h: 230, period: 12, build: 2.7, title: 'git push origin main: Everything up-to-date' });
  c.text(40, 66, [['$ ', 'ac', 700], ['git push origin main', 'tx']], { size: 22, anim: 'r' });
  c.text(40, 110, 'Writing objects:', { size: 18, cls: 't2', anim: 'r', delay: 0.4 });
  const N = 40;
  for (let i = 0; i < N; i++) c.rect(40 + i * 26, 128, 20, 20, `l${1 + Math.floor((i / N) * 4)}`, { rx: 4, anim: 'p', delay: 0.6 + i * 0.045 });
  c.text(1240, 145, '100%', { size: 20, weight: 700, anchor: 'end', anim: 'r', delay: 0.6 + N * 0.045 + 0.1 });
  c.text(40, 196, 'Everything up-to-date', { size: 22, weight: 700, cls: 'ac', anim: 'r', delay: 2.6 });
  c.text(1240, 196, `© ${new Date().getUTCFullYear()} ${cfg.fullName}`, { size: 18, cls: 't2', anchor: 'end', anim: 'r', delay: 2.7 });
  return c;
}

// ---------- Layout (README and preview share it) ----------
const repoUrl = (repo) => `https://github.com/${cfg.username}/${repo}`;
const rows = [
  [{ id: 'header', make: header, width: '100%' }],
  [{ id: 'about', make: about, width: '100%' }],
  [{ id: 'stack', make: stack, width: '100%' }],
  [{ id: 'stats', make: stats, width: '49%' }, { id: 'languages', make: languages, width: '49%' }],
  [{ id: 'streak', make: streak, width: '100%' }],
  [{ id: 'projects', make: projectsHead, width: '100%' }],
  ...[0, 2].map((s) => cfg.projects.slice(s, s + 2).map((p, k) => ({ id: `project-${s + k + 1}`, make: () => project(p), width: '49%', href: repoUrl(p.repo) }))),
  cfg.links.slice(0, 4).map((l, k) => ({ id: `link-${k + 1}`, make: () => link(l), width: '23%', href: l.url })),
  [{ id: 'footer', make: footer, width: '100%' }],
].filter((r) => r.length);

const cardsDir = new URL('cards/', dir);
await mkdir(cardsDir, { recursive: true });
for (const f of await readdir(cardsDir)) if (f.endsWith('.svg')) await rm(new URL(f, cardsDir));

const alts = {};
const versions = {};
let totalBytes = 0;
for (const item of rows.flat()) {
  for (const theme of Object.keys(THEMES)) {
    const card = item.make(theme);
    alts[item.id] = card.title;
    const svg = await card.svg(theme);
    await sharp(Buffer.from(svg)).metadata(); // throws if the SVG does not parse
    await writeFile(new URL(`${item.id}-${theme}.svg`, cardsDir), svg);
    versions[`${item.id}-${theme}`] = createHash('sha1').update(svg).digest('hex').slice(0, 8);
    totalBytes += svg.length;
  }
}

const picture = (item, src) =>
  src
    ? `<img src="${src(item.id)}" alt="${esc(alts[item.id])}" width="${item.width}">`
    : `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${item.id}-dark.svg">` +
      `<img src="profile/cards/${item.id}-light.svg" alt="${esc(alts[item.id])}" width="${item.width}"></picture>`;
// GitHub wraps every image that is not already in a link with a link to the image
// file, so clicking a card would open the bare SVG in a new tab. Cards without
// their own link point at the profile instead.
const profileUrl = `https://github.com/${cfg.username}`;
const block = (src) =>
  rows
    .map((r) => `<p align="center">\n${r.map((it) => `<a href="${it.href ?? profileUrl}">${picture(it, src)}</a>`).join('\n')}\n</p>`)
    .join('\n\n');

await writeFile(
  new URL('README.md', root),
  `<!-- Generated by profile/render.mjs. Edit profile/config.json, not this file. -->\n\n${block()}\n`,
);

const panels = Object.entries(THEMES)
  .map(([name, t]) => `<section style="background:${t.page}"><h2 style="color:${t.text}">${name}</h2>\n${block((id) => `cards/${id}-${name}.svg?v=${versions[`${id}-${name}`]}`)}\n</section>`)
  .join('\n');
await writeFile(
  new URL('preview.html', dir),
  `<!doctype html><html><head><meta charset="utf-8"><title>Profile cards preview</title><style>` +
    `body{margin:0;display:flex;flex-wrap:wrap;gap:24px;padding:24px;background:#888;font-family:system-ui}` +
    `section{width:888px;padding:16px;border-radius:12px}h2{margin:0 0 12px;font-size:16px}p{margin:0 0 8px}</style></head>` +
    `<body>\n${panels}\n</body></html>\n`,
);

console.log(`Rendered ${rows.flat().length} cards x 2 themes (${(totalBytes / 1024).toFixed(0)} KB) into profile/cards/, plus README.md and profile/preview.html.`);
if (missingIcons.size) console.log(`simple-icons has no logo for: ${[...missingIcons].join(', ')} (drawn as a line icon).`);
