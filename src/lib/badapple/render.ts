 export type Mode = 'ascii' | 'onebit' | 'tone' | 'halftone';

 
export const RAMP = ' .:-=+*#%@';

 export function gridFor(width: number, height: number, cols: number, cellAspect: number) {
  const c = Math.max(1, Math.round(cols));
  const rows = Math.max(1, Math.floor((height * cellAspect * c) / width));
  return { cols: c, rows };
}

 export function brightness(data: ArrayLike<number>, cells: number, invert: boolean): Float32Array {
  const out = new Float32Array(cells);
  for (let i = 0; i < cells; i++) {
    const o = i * 4;
    const l = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) / 255;
    out[i] = invert ? 1 - l : l;
  }
  return out;
}

export function rampChar(v: number, ramp: string = RAMP): string {
  const i = Math.floor(v * ramp.length);
  return ramp[Math.min(ramp.length - 1, Math.max(0, i))];
}

 export function asciiRows(v: Float32Array, cols: number, rows: number, ramp: string = RAMP): string[] {
  const out: string[] = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) line += rampChar(v[y * cols + x], ramp);
    out.push(line);
  }
  return out;
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function frameNumber(t: number, fps: number): number {
  return Number.isFinite(t) ? Math.round(t * fps) : 0;
}

 export function parseColor(css: string): [number, number, number] {
  const s = css.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) {
    const h = m[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) {
    const h = m[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return [255, 255, 255];
}

export function mix(a: [number, number, number], b: [number, number, number], t: number) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ] as [number, number, number];
}
