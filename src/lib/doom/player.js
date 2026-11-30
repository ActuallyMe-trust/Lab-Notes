// @ts-nocheck
/* player.js: the Doom page.

   Two layers live inside one frame:
     1. a canvas that draws the classic Doom fire in your theme colors (the idle screen)
     2. the real game, run by js-dos (DOSBox compiled to the browser), which draws its own canvas

   js-dos is loaded from the internet only when you press start.
   The game files (a .jsdos bundle) are NOT part of the site: put your own at public/doom/doom.jsdos,
   or pick one from your device. A picked file never leaves your browser. */

import { createFire, ignite, stepFire, buildPalette, paintFire, parseColor } from './fire.js';

/* ✎ settings you may want to change */
const BASE = ((import.meta.env && import.meta.env.BASE_URL) || '/').replace(/\/?$/, '/');
const DEFAULT_BUNDLE = `${BASE}doom/doom.jsdos`;            // where your bundle goes in the project
const JSDOS_JS = 'https://v8.js-dos.com/latest/js-dos.js';   // the js-dos engine
const JSDOS_CSS = 'https://v8.js-dos.com/latest/js-dos.css';
const FIRE_COLS = 160;
const FIRE_ROWS = 120;
const FIRE_FPS = 30;

const $ = (id) => document.getElementById(id);

const frame = $('doom-frame');
const canvas = $('doom-fire');
const mount = $('doom-mount');
const startBtn = $('doom-start');
const stopBtn = $('doom-stop');
const restartBtn = $('doom-restart');
const fullBtn = $('doom-full');
const fileInput = $('doom-file');
const statusEl = $('doom-status');
const sourceEl = $('doom-source');
const sbEl = $('doom-sb');

/* ---------- status line ---------- */
let state = 'idle'; // idle | loading | running

function say(text, kind) {
  statusEl.textContent = text;
  statusEl.classList.toggle('err', kind === 'err');
  statusEl.classList.toggle('ok', kind === 'ok');
}

function setState(next) {
  state = next;
  startBtn.disabled = next !== 'idle';
  stopBtn.disabled = next === 'idle';
  restartBtn.disabled = next === 'idle';
  if (sbEl) sbEl.textContent = `♡ doom · ${next}`;
}

/* =========================================================
   THE FIRE
   ========================================================= */
const ctx = canvas.getContext('2d');
canvas.width = FIRE_COLS;
canvas.height = FIRE_ROWS;

const image = ctx.createImageData(FIRE_COLS, FIRE_ROWS);
const fire = createFire(FIRE_COLS, FIRE_ROWS);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* the palette comes from the site theme, so it follows dark/light mode and the accent color */
function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const get = (name) => parseColor(cs.getPropertyValue(name));
  return buildPalette({
    bg: get('--bg'),
    p1: get('--p1'),
    p2: get('--p2'),
    p3: get('--p3'),
    strong: get('--strong'),
  });
}

let palette = readPalette();

function drawFire() {
  paintFire(fire, palette, image);
  ctx.putImageData(image, 0, 0);
}

// let the flames climb before the first frame so the screen doesn't start empty
for (let i = 0; i < FIRE_ROWS; i++) stepFire(fire, Math.random);
drawFire();

let raf = 0;
let last = 0;
let acc = 0;
const STEP = 1000 / FIRE_FPS;

function tick(t) {
  raf = requestAnimationFrame(tick);
  if (!last) last = t;
  acc += t - last;
  last = t;
  if (acc > 250) acc = STEP; // the tab was in the background: don't fast-forward
  let moved = false;
  while (acc >= STEP) {
    stepFire(fire, Math.random);
    acc -= STEP;
    moved = true;
  }
  if (moved) drawFire();
}

function startFire() {
  if (raf || reduceMotion) return;
  last = 0;
  acc = 0;
  raf = requestAnimationFrame(tick);
}

function stopFire() {
  cancelAnimationFrame(raf);
  raf = 0;
}

startFire();

// a theme change (dark/light or accent) recolors the fire straight away
new MutationObserver(() => {
  palette = readPalette();
  drawFire();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-accent'] });

// save battery while the tab is hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopFire();
  else if (state !== 'running') startFire();
});

/* =========================================================
   THE GAME BUNDLE (which .jsdos file to run)
   ========================================================= */
let source = null; // { url, label, picked }

function showSource() {
  sourceEl.textContent = source ? `bundle: ${source.label}` : 'bundle: none yet';
}

/* looks for public/doom/doom.jsdos. A missing file must not look like a found one,
   so a web page (what some servers return for a missing file) doesn't count. */
async function probeDefault() {
  if (source) return;
  try {
    const res = await fetch(DEFAULT_BUNDLE, { method: 'HEAD' });
    const type = res.headers.get('content-type') || '';
    if (res.ok && !/text\/html/i.test(type)) {
      source = { url: DEFAULT_BUNDLE, label: DEFAULT_BUNDLE, picked: false };
    }
  } catch (e) {
    /* offline or blocked: treated as not found */
  }
  showSource();
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;
  if (source && source.picked) URL.revokeObjectURL(source.url);
  source = { url: URL.createObjectURL(file), label: file.name, picked: true };
  showSource();
  say(
    state === 'running' ? `picked ${file.name}. press restart to use it.` : `picked ${file.name}. press start.`,
    'ok'
  );
});

/* =========================================================
   THE ENGINE (js-dos)
   ========================================================= */
const loading = new Map();

function loadScript(src) {
  if (loading.has(src)) return loading.get(src);
  const p = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      loading.delete(src); // allow another try
      el.remove();
      reject(new Error('could not load ' + src));
    };
    document.head.appendChild(el);
  });
  loading.set(src, p);
  return p;
}

function loadCss(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const el = document.createElement('link');
  el.rel = 'stylesheet';
  el.href = href;
  document.head.appendChild(el);
}

let dos = null;

async function start() {
  if (state !== 'idle') return;

  if (!source) await probeDefault();
  if (!source) {
    say('no game bundle yet. put doom.jsdos in public/doom/, or choose one below.', 'err');
    return;
  }

  setState('loading');
  say('loading the js-dos engine …');

  try {
    loadCss(JSDOS_CSS);
    await loadScript(JSDOS_JS);
  } catch (e) {
    setState('idle');
    say("couldn't load js-dos from the internet. check your connection and try again.", 'err');
    return;
  }

  if (typeof window.Dos !== 'function') {
    setState('idle');
    say('js-dos loaded, but its Dos() function is missing. the library may have changed.', 'err');
    return;
  }

  try {
    mount.replaceChildren();
    dos = window.Dos(mount, { url: source.url, autoStart: true, noCloud: true });
  } catch (e) {
    setState('idle');
    say("js-dos couldn't start: " + (e && e.message ? e.message : e), 'err');
    return;
  }

  frame.classList.add('running');
  stopFire();
  setState('running');
  say('running. click the game once so it receives your keys. esc frees the mouse.', 'ok');
  frame.focus({ preventScroll: true });
}

function stop() {
  if (state === 'idle') return;
  try {
    if (dos && typeof dos.stop === 'function') Promise.resolve(dos.stop()).catch(() => {});
  } catch (e) {
    /* already stopped */
  }
  dos = null;
  mount.replaceChildren();
  frame.classList.remove('running');
  setState('idle');
  startFire();
  say(source ? 'stopped. press start to play again.' : 'stopped.');
}

startBtn.addEventListener('click', start);
stopBtn.addEventListener('click', stop);
restartBtn.addEventListener('click', () => {
  stop();
  start();
});

/* ---------- fullscreen ---------- */
fullBtn.addEventListener('click', () => {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else if (frame.requestFullscreen) {
    frame.requestFullscreen().catch(() => say('fullscreen was blocked here.', 'err'));
  } else {
    say('this browser does not offer fullscreen for the game frame.', 'err');
  }
});

$('doom-exit').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
});

document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement;
  fullBtn.textContent = on ? '⛶ exit fullscreen' : '⛶ fullscreen';

  // Doom uses Esc for its own menu, but browsers use Esc to leave fullscreen.
  // Chromium can hand Esc to the page while fullscreen (hold Esc to leave). Other browsers ignore this.
  const kb = navigator.keyboard;
  if (kb && kb.lock) {
    if (on) Promise.resolve(kb.lock(['Escape'])).catch(() => {});
    else if (kb.unlock) kb.unlock();
  }
});

/* while the game has focus, the arrow keys and space must not scroll the page */
frame.addEventListener('keydown', (e) => {
  if (state === 'running' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
    e.preventDefault();
  }
});

window.addEventListener('pagehide', () => {
  if (source && source.picked) URL.revokeObjectURL(source.url);
});

/* ---------- go ---------- */
setState('idle');
showSource();
say('looking for doom.jsdos …');
probeDefault().then(() => {
  say(
    source
      ? 'ready. press start.'
      : 'no game bundle found yet. put doom.jsdos in public/doom/, or choose one below.',
    source ? 'ok' : undefined
  );
});
