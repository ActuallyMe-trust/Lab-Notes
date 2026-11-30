// @ts-nocheck
/* fire.js: the classic Doom title-screen fire, as pure math (no browser code in here).

   How it works:
     - The picture is a grid of "heat" numbers, 0 (cold) to 36 (white hot).
     - The bottom row is kept at full heat.
     - Every step, each cell passes its heat to the cell above it, loses 0 or 1 heat,
       and drifts a little sideways. So the flames cool as they rise and flicker.
     - Each heat number is then turned into a color from a palette. */

export const MAX_HEAT = 36; // heat runs 0..36, so there are 37 levels
export const LEVELS = MAX_HEAT + 1;

/* a small seeded random generator, used by the tests so results repeat exactly */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createFire(cols, rows) {
  const fire = { cols, rows, heat: new Uint8Array(cols * rows) };
  ignite(fire, true);
  return fire;
}

/* turn the bottom row (the "fuel") on or off */
export function ignite(fire, on) {
  const { cols, rows, heat } = fire;
  heat.fill(on ? MAX_HEAT : 0, (rows - 1) * cols, rows * cols);
}

/* one step of the fire. rand is any function returning a number from 0 up to (not including) 1 */
export function stepFire(fire, rand) {
  const { cols, rows, heat } = fire;
  for (let y = 1; y < rows; y++) {
    const row = y * cols;
    for (let x = 0; x < cols; x++) {
      const h = heat[row + x];
      if (h === 0) {
        heat[row - cols + x] = 0;
        continue;
      }
      const r = Math.floor(rand() * 4) & 3;       // 0, 1, 2 or 3
      const dx = (x - r + 1 + cols) % cols;       // drift left or right, wrapping around the edges
      heat[row - cols + dx] = h - (r & 1);        // and cool by 0 or 1
    }
  }
}

/* ---------- colors ---------- */

/* "#rgb", "#rrggbb" or "rgb(r, g, b)" -> [r, g, b] */
export function parseColor(str) {
  const s = String(str || '').trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [0, 0, 0];
}

export function luminance([r, g, b]) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

/* Builds the 37-color palette (a flat list: r, g, b, r, g, b ...).
   colors = { bg, p1, p2, p3, strong }, each as [r, g, b].
   Cold is the background. Then the accent shades. Hottest is the strongest text color.
   On a dark theme the shades get brighter going up; on a light theme they get deeper. */
export function buildPalette(colors) {
  const dark = luminance(colors.bg) < 0.5;
  const stops = dark
    ? [colors.bg, colors.p3, colors.p2, colors.p1, colors.strong]
    : [colors.bg, colors.p1, colors.p2, colors.p3, colors.strong];

  const out = new Uint8ClampedArray(LEVELS * 3);
  for (let i = 0; i < LEVELS; i++) {
    const pos = (i / MAX_HEAT) * (stops.length - 1);
    const k = Math.min(Math.floor(pos), stops.length - 2);
    const c = mix(stops[k], stops[k + 1], pos - k);
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  return out;
}

/* writes the fire into an ImageData (or any { data: Uint8ClampedArray } of cols x rows pixels) */
export function paintFire(fire, palette, image) {
  const { heat } = fire;
  const px = image.data;
  for (let i = 0; i < heat.length; i++) {
    const p = heat[i] * 3;
    const o = i * 4;
    px[o] = palette[p];
    px[o + 1] = palette[p + 1];
    px[o + 2] = palette[p + 2];
    px[o + 3] = 255;
  }
}
