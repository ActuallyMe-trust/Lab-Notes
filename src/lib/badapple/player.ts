// Bad Apple on a canvas.

import {
  asciiRows,
  brightness,
  formatTime,
  frameNumber,
  gridFor,
  mix,
  parseColor,
  type Mode,
} from './render';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id} in the page`);
  return node as T;
}
const set = (id: string, text: string) => (el(id).textContent = text);

const BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const DEFAULT_SRC = `${BASE.replace(/\/$/, '')}/bad-apple/bad-apple.mp4`;
const FPS = 30; // only used to show a frame number; Bad Apple is a 30 fps video

 
type FrameCallbackApi = {
  requestVideoFrameCallback(cb: (now: number, meta: { mediaTime: number }) => void): number;
};

 
const video = el<HTMLVideoElement>('ba-video');
const canvas = el<HTMLCanvasElement>('ba-canvas');
const ctx = canvas.getContext('2d')!;
const stage = el('ba-stage');

const playBtn = el<HTMLButtonElement>('ba-play');
const seek = el<HTMLInputElement>('ba-seek');
const volume = el<HTMLInputElement>('ba-volume');
const modeSel = el<HTMLSelectElement>('ba-mode');
const detail = el<HTMLInputElement>('ba-detail');
const thresh = el<HTMLInputElement>('ba-thresh');
const invertBox = el<HTMLInputElement>('ba-invert');
const loopBox = el<HTMLInputElement>('ba-loop');
const fileIn = el<HTMLInputElement>('ba-file');

// small canvases used to shrink each frame and to build 1-bit / tone images
const sample = document.createElement('canvas');
const sctx = sample.getContext('2d', { willReadFrequently: true })!;
const out = document.createElement('canvas');
const octx = out.getContext('2d')!;

 
let mode: Mode = 'ascii';
let cols = Number(detail.value);
let invert = false;
let threshold = Number(thresh.value);
let loaded = false;
let usingFile = false;
let objectUrl = '';
let fpsCount = 0;
let fpsStart = performance.now();
let shownFps = 0;

canvas.width = 960;
canvas.height = 720;

 
const css = getComputedStyle(document.documentElement);
let bg: [number, number, number] = [0, 0, 0];
let ink: [number, number, number] = [255, 255, 255];
let bgCss = '#000';
let inkCss = '#fff';
let dimCss = '#888';
function refreshColors() {
  bgCss = css.getPropertyValue('--bg').trim() || '#000';
  inkCss = css.getPropertyValue('--accent').trim() || '#fff';
  dimCss = css.getPropertyValue('--dim').trim() || '#888';
  bg = parseColor(bgCss);
  ink = parseColor(inkCss);
}
refreshColors();

const FONT = getComputedStyle(document.body).fontFamily || 'monospace';
let fontKey = '';
let fontPx = 12;
// size the font so one character is exactly one cell wide, whatever the font is
function fitFont(cellWidth: number) {
  const key = `${FONT}|${cellWidth.toFixed(2)}`;
  if (key === fontKey) return fontPx;
  ctx.font = `100px ${FONT}`;
  const m = ctx.measureText('M').width || 60;
  fontPx = (100 * cellWidth) / m;
  fontKey = key;
  return fontPx;
}

 
function drawPlaceholder(lines: string[]) {
  ctx.fillStyle = bgCss;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = inkCss;
  ctx.font = `28px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? inkCss : dimCss;
    ctx.font = `${i === 0 ? 34 : 20}px ${FONT}`;
    ctx.fillText(line, canvas.width / 2, canvas.height / 2 + (i - (lines.length - 1) / 2) * 44);
  });
}

function drawFrame() {
  if (!loaded || video.readyState < 2 || !video.videoWidth) return;

  const W = canvas.width;
  const H = canvas.height;
  const { cols: c, rows: r } = gridFor(W, H, cols, mode === 'ascii' ? 0.5 : 1);
  if (sample.width !== c || sample.height !== r) {
    sample.width = c;
    sample.height = r;
  }
  sctx.drawImage(video, 0, 0, c, r);
  const v = brightness(sctx.getImageData(0, 0, c, r).data, c * r, invert);

  const cw = W / c;
  const ch = H / r;
  ctx.fillStyle = bgCss;
  ctx.fillRect(0, 0, W, H);

  if (mode === 'ascii') {
    ctx.font = `${fitFont(cw)}px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = inkCss;
    const lines = asciiRows(v, c, r);
    for (let y = 0; y < r; y++) {
      if (lines[y].trim()) ctx.fillText(lines[y], 0, (y + 0.5) * ch);
    }
  } else if (mode === 'onebit' || mode === 'tone') {
    if (out.width !== c || out.height !== r) {
      out.width = c;
      out.height = r;
    }
    const img = octx.createImageData(c, r);
    for (let i = 0; i < c * r; i++) {
      const t = mode === 'onebit' ? (v[i] > threshold ? 1 : 0) : v[i];
      const px = mix(bg, ink, t);
      img.data[i * 4] = px[0];
      img.data[i * 4 + 1] = px[1];
      img.data[i * 4 + 2] = px[2];
      img.data[i * 4 + 3] = 255;
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(out, 0, 0, W, H);
  } else {
    // halftone: bigger dot = brighter cell
    ctx.fillStyle = inkCss;
    ctx.beginPath();
    const maxR = Math.min(cw, ch) * 0.52;
    for (let y = 0; y < r; y++) {
      for (let x = 0; x < c; x++) {
        const rad = Math.sqrt(v[y * c + x]) * maxR;
        if (rad < 0.35) continue;
        const cx = (x + 0.5) * cw;
        const cy = (y + 0.5) * ch;
        ctx.moveTo(cx + rad, cy);
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }
}

 
function readout(mediaTime: number) {
  const dur = video.duration;
  set('ba-t', `${mediaTime.toFixed(3)} s`);
  set('ba-frame', String(frameNumber(mediaTime, FPS)));
  set('ba-fps', shownFps.toFixed(0));
  const q = video.getVideoPlaybackQuality?.();
  set('ba-dropped', q ? String(q.droppedVideoFrames) : 'n/a');
  set('ba-res', `${sample.width} × ${sample.height}`);
  set('ba-time', `${formatTime(mediaTime)} / ${formatTime(dur)}`);
  set('ba-status', `♡ ${video.paused ? 'paused' : '♪ playing'} · ${formatTime(mediaTime)}`);
  if (document.activeElement !== seek && Number.isFinite(dur) && dur > 0) {
    seek.value = String(Math.round((mediaTime / dur) * 1000));
  }
}

function onFrame(_now: number, meta?: { mediaTime: number }) {
  const t = meta ? meta.mediaTime : video.currentTime;
  drawFrame();

  fpsCount++;
  const now = performance.now();
  if (now - fpsStart >= 1000) {
    shownFps = (fpsCount * 1000) / (now - fpsStart);
    fpsCount = 0;
    fpsStart = now;
  }
  readout(t);
  schedule();
}

const hasFrameCallback =
  typeof (video as unknown as Partial<FrameCallbackApi>).requestVideoFrameCallback === 'function';
function schedule() {
  if (hasFrameCallback) {
    (video as unknown as FrameCallbackApi).requestVideoFrameCallback(onFrame);
  } else {
    // older browsers: redraw on every animation frame while playing
    requestAnimationFrame(() => {
      if (!video.paused) onFrame(0);
      else schedule();
    });
  }
}

function redraw() {
  if (loaded) drawFrame();
  else drawPlaceholder(['bad apple!!', 'pick a video file to start']);
}

 
function setPlayIcon() {
  set('ba-play-icon', video.paused ? '▶' : '❚❚');
  set('ba-play-label', video.paused ? 'play' : 'pause');
}

function toggle() {
  if (!loaded) return;
  if (video.paused) {
    video.play().catch((e: unknown) => say(`could not play: ${e instanceof Error ? e.message : String(e)}`, true));
  } else video.pause();
}

playBtn.addEventListener('click', () => {
  toggle();
  playBtn.blur();
});
video.addEventListener('play', setPlayIcon);
video.addEventListener('pause', setPlayIcon);
video.addEventListener('ended', setPlayIcon);

seek.addEventListener('input', () => {
  if (video.duration) video.currentTime = (Number(seek.value) / 1000) * video.duration;
});
video.addEventListener('seeked', () => {
  drawFrame();
  readout(video.currentTime);
});

volume.addEventListener('input', () => {
  video.volume = Number(volume.value);
  video.muted = video.volume === 0;
  set('ba-mute-label', video.muted ? 'sound off' : 'sound on');
});
el('ba-mute').addEventListener('click', (e) => {
  video.muted = !video.muted;
  set('ba-mute-label', video.muted ? 'sound off' : 'sound on');
  (e.currentTarget as HTMLElement).blur();
});

el('ba-full').addEventListener('click', (e) => {
  (e.currentTarget as HTMLElement).blur();
  if (document.fullscreenElement) void document.exitFullscreen();
  else stage.requestFullscreen?.().catch(() => say('fullscreen is not available here', true));
});

 
modeSel.addEventListener('change', () => {
  mode = modeSel.value as Mode;
  el('ba-thresh-row').hidden = mode !== 'onebit';
  redraw();
});
detail.addEventListener('input', () => {
  cols = Number(detail.value);
  set('ba-detail-v', detail.value);
  redraw();
});
thresh.addEventListener('input', () => {
  threshold = Number(thresh.value);
  set('ba-thresh-v', thresh.value);
  redraw();
});
invertBox.addEventListener('change', () => {
  invert = invertBox.checked;
  redraw();
});
loopBox.addEventListener('change', () => (video.loop = loopBox.checked));

new MutationObserver(() => {
  refreshColors();
  redraw();
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-mode', 'data-accent'],
});
if (document.fonts?.ready) void document.fonts.ready.then(() => { fontKey = ''; redraw(); });

 
document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) return;
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
  else if (e.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - 5);
  else if (e.key === 'f') el('ba-full').click();
  else if (e.key === 'm') el('ba-mute').click();
});

 
function say(text: string, isError = false) {
  const m = el('ba-msg');
  m.textContent = text;
  m.classList.toggle('err', isError);
}

video.addEventListener('loadedmetadata', () => {
  if (video.videoWidth) canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
  loaded = true;
  set('ba-time', `0:00 / ${formatTime(video.duration)}`);
});
video.addEventListener('loadeddata', () => {
  say('ready ♡ press play');
  drawFrame();
  readout(video.currentTime);
});
video.addEventListener('error', () => {
  loaded = false;
  if (usingFile) {
    say("this browser couldn't play that file (try an .mp4 with H.264 video and AAC sound)", true);
  } else {
    say(`no video found at ${DEFAULT_SRC}. Put your own copy there, or pick a file below.`, true);
  }
  redraw();
});

function useFile(file: File) {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file); // stays on your device, nothing is uploaded
  usingFile = true;
  loaded = false;
  video.src = objectUrl;
  video.load();
  say(`loading ${file.name} …`);
}
fileIn.addEventListener('change', () => {
  const f = fileIn.files?.[0];
  if (f) useFile(f);
});

 
set('ba-detail-v', detail.value);
set('ba-thresh-v', thresh.value);
el('ba-thresh-row').hidden = true;
setPlayIcon();
drawPlaceholder(['bad apple!!', 'looking for the video …']);
video.volume = Number(volume.value);
video.src = DEFAULT_SRC;
video.preload = 'auto';
schedule();
