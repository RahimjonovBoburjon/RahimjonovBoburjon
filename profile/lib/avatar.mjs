// Turns the photo into a grid of shade levels:
//   -1 empty background, -2 faint background detail (such as code lines), 0..6 the subject.
import sharp from 'sharp';

function hue(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d === 0) return 0;
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const hueDiff = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const percentile = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];

/**
 * mode "portrait": a face on a plain light background. Shades flip between
 *   themes: dark parts are strong on light cards, light parts are strong on dark cards.
 * mode "silhouette": a dark figure on a coloured or light background. Dark parts
 *   are strong in both themes, so the figure always reads.
 * crop: optional { x, y, size } as fractions of the photo (size is of the shorter side).
 * texture: keep bright details of the background (code lines, say) as faint squares.
 *
 * The background is found per pixel at 8x the grid size, so the outline follows the
 * photo instead of the blocky average of each cell.
 */
export async function avatarGrid(file, { mode = 'portrait', crop = null, size = 40, texture = false } = {}) {
  const oriented = sharp(await sharp(file).rotate().toBuffer());
  const { width: W, height: H } = await oriented.metadata();
  let pipe = oriented.removeAlpha();
  if (crop) {
    const s = Math.round(Math.min(crop.size * Math.min(W, H), W, H));
    const left = Math.max(0, Math.min(W - s, Math.round(crop.x * W)));
    const top = Math.max(0, Math.min(H - s, Math.round(crop.y * H)));
    pipe = pipe.extract({ left, top, width: s, height: s });
  }
  const K = 8, R = size * K;
  const { data } = await pipe.resize(R, R, { fit: 'cover' }).raw().toBuffer({ resolveWithObject: true });

  const n = R * R;
  const lum = new Float32Array(n), chroma = new Float32Array(n), hues = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
    hues[i] = hue(r, g, b);
  }

  // Background colour: the median of the border pixels.
  const border = [];
  for (let k = 0; k < R; k++) border.push(k, (R - 1) * R + k, k * R, k * R + R - 1);
  const bg = [0, 1, 2].map((c) => median(border.map((i) => data[i * 3 + c])));
  const bgChroma = Math.max(...bg) - Math.min(...bg);
  const bgHue = hue(...bg);
  const colourful = bgChroma > 25;
  const like = (i) =>
    colourful
      ? chroma[i] > Math.max(14, bgChroma * 0.25) && hueDiff(hues[i], bgHue) < 40
      : Math.hypot(data[i * 3] - bg[0], data[i * 3 + 1] - bg[1], data[i * 3 + 2] - bg[2]) < 50;

  // Flood fill from the edges, so light parts inside the subject stay in.
  const isBg = new Uint8Array(n);
  const stack = [];
  for (const i of border) if (!isBg[i] && like(i)) { isBg[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % R, y = (i - x) / R;
    if (x > 0 && !isBg[i - 1] && like(i - 1)) { isBg[i - 1] = 1; stack.push(i - 1); }
    if (x < R - 1 && !isBg[i + 1] && like(i + 1)) { isBg[i + 1] = 1; stack.push(i + 1); }
    if (y > 0 && !isBg[i - R] && like(i - R)) { isBg[i - R] = 1; stack.push(i - R); }
    if (y < R - 1 && !isBg[i + R] && like(i + R)) { isBg[i + R] = 1; stack.push(i + R); }
  }

  // Per cell: how much of it is subject, the subject's average darkness and lightness,
  // and how much bright detail its background has.
  const cells = [];
  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      let fg = 0, dark = 0, light = 0;
      const bgL = [];
      for (let y = cy * K; y < cy * K + K; y++) {
        for (let x = cx * K; x < cx * K + K; x++) {
          const i = y * R + x;
          if (isBg[i]) bgL.push(lum[i]);
          else { fg++; dark += 255 - lum[i]; light += lum[i]; }
        }
      }
      let detail = 0;
      if (bgL.length > K) {
        const m = median(bgL);
        detail = bgL.filter((v) => v > m + 28).length / bgL.length;
      }
      cells.push({ cover: fg / (K * K), dark: fg ? dark / fg : 0, light: fg ? light / fg : 0, detail });
    }
  }

  const inside = cells.map((c) => c.cover >= 0.5);
  // Close short vertical gaps inside the subject (a neck lit in the background colour).
  const filled = new Set();
  for (let x = 0; x < size; x++) {
    let last = -1;
    for (let y = 0; y < size; y++) {
      if (!inside[y * size + x]) continue;
      const gap = y - last - 1;
      if (last >= 0 && gap > 0 && gap <= 5) for (let k = last + 1; k < y; k++) { inside[k * size + x] = true; filled.add(k * size + x); }
      last = y;
    }
  }

  const levels = (key) => {
    const vals = cells.filter((_, i) => inside[i] && !filled.has(i)).map((c) => c[key]);
    const lo = percentile(vals, 0.05), hi = percentile(vals, 0.95);
    return Array.from({ length: size }, (_, y) =>
      Array.from({ length: size }, (_, x) => {
        const i = y * size + x;
        if (!inside[i]) return texture && cells[i].detail > 0.1 ? -2 : -1;
        if (filled.has(i)) return 6;
        return Math.max(0, Math.min(6, Math.round(((cells[i][key] - lo) / Math.max(1, hi - lo)) * 6)));
      }),
    );
  };
  return { light: levels('dark'), dark: levels(mode === 'silhouette' ? 'dark' : 'light') };
}

/**
 * The whole photo as a mosaic of size x size squares, levels 0..7 (dark to bright).
 * Local contrast (CLAHE) and sharpening bring out edges such as rim light, and
 * gamma > 1 keeps the background dark so only the bright details glow.
 */
export async function mosaicGrid(file, { size = 68, crop = null, gamma = 1.7, clahe = 24, slope = 3, sharpen = 1.5 } = {}) {
  const oriented = sharp(await sharp(file).rotate().toBuffer());
  const { width: W, height: H } = await oriented.metadata();
  let pipe = oriented.removeAlpha();
  if (crop) {
    const s = Math.round(Math.min(crop.size * Math.min(W, H), W, H));
    const left = Math.max(0, Math.min(W - s, Math.round(crop.x * W)));
    const top = Math.max(0, Math.min(H - s, Math.round(crop.y * H)));
    pipe = pipe.extract({ left, top, width: s, height: s });
  }
  const big = await pipe
    .greyscale()
    .resize(size * 4, size * 4, { fit: 'cover' })
    .clahe({ width: clahe, height: clahe, maxSlope: Math.round(slope) })
    .sharpen({ sigma: sharpen })
    .png()
    .toBuffer();
  const { data } = await sharp(big).resize(size, size, { kernel: 'cubic' }).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  const lo = percentile([...data], 0.02), hi = percentile([...data], 0.985);
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const u = Math.max(0, Math.min(1, (data[y * size + x] - lo) / Math.max(1, hi - lo)));
      return Math.round(Math.pow(u, gamma) * 7);
    }),
  );
}
