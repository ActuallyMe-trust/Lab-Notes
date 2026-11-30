// Page controller for /experiments/artificial-evolution/
// Runs on the main thread. The simulation itself lives in the Web Worker
// (src/workers/evolution.worker.ts); this file sends commands, draws what comes
// back, and handles the controls, saving, comparison and import / export.

import {
  defaultConfig,
  GENE_KEYS,
  MAX_ENERGY,
  ORG_GENE_OFFSET,
  ORG_STRIDE,
  type Config,
  type EventKind,
  type GeneKey,
  type HistoryPoint,
  type Inheritance,
  type Snapshot,
} from './engine';
import type { FrameMessage, FromWorker, ToWorker } from './protocol';
import { PRESETS } from './presets';
import { clampConfig, parseRun, RUN_FORMAT, type RunFile } from './validate';
import * as store from './persistence';

 
function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id} in the page`);
  return node as T;
}
function set(id: string, value: string | number) {
  el(id).textContent = String(value);
}
function say(text: string, isError = false) {
  const m = el('msg');
  m.textContent = text;
  m.classList.toggle('err', isError);
}
function download(name: string, text: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const W = defaultConfig.width;
const H = defaultConfig.height;
const PRED_COLOR = '#ff5d6c';

const GENE_HUES: Record<GeneKey, number> = {
  speed: 0,
  vision: 50,
  metabolism: 120,
  efficiency: 180,
  reproduction: 235,
  lifespan: 295,
};
const GENE_LABELS: Record<GeneKey, string> = {
  speed: 'speed',
  vision: 'vision',
  metabolism: 'metabolism',
  efficiency: 'efficiency',
  reproduction: 'breed at',
  lifespan: 'lifespan',
};
const geneColor = (k: GeneKey) => `hsl(${GENE_HUES[k]}, 75%, 60%)`;

 const css = getComputedStyle(document.documentElement);
const col = (name: string) => css.getPropertyValue(name).trim();

 
const canvas = el<HTMLCanvasElement>('cv');
const ctx = canvas.getContext('2d')!;
const pgraph = el<HTMLCanvasElement>('pgraph');
const pctx = pgraph.getContext('2d')!;
const ggraph = el<HTMLCanvasElement>('ggraph');
const gctx = ggraph.getContext('2d')!;
const hgraph = el<HTMLCanvasElement>('hgraph');
const hctx = hgraph.getContext('2d')!;

const seedIn = el<HTMLInputElement>('seed');
const inheritIn = el<HTMLSelectElement>('inherit');
const colorBy = el<HTMLSelectElement>('colorby');
const histGene = el<HTMLSelectElement>('hgene');
const presetSel = el<HTMLSelectElement>('preset');
const renderSel = el<HTMLSelectElement>('render-every');
const savedSel = el<HTMLSelectElement>('saved');
const cmpSel = el<HTMLSelectElement>('cmp');

canvas.width = W;
canvas.height = H;

 
let worker: Worker | null = null;
let workerOK = true;
let latest: FrameMessage | null = null;
let popHist: HistoryPoint[] = [];
let compareHist: HistoryPoint[] | null = null;
let running = false;
let ticksPerFrame = 1;
let renderEvery = 1;
let frameCount = 0;
let drawn = 0;
let fpsStart = performance.now();
let extras: Pick<Config, 'founder' | 'schedule'> = { founder: {}, schedule: [] };

 
function send(msg: ToWorker) {
  if (worker && workerOK) worker.postMessage(msg);
}

function fail(text: string) {
  workerOK = false;
  say(text, true);
  set('status', '♡ simulation stopped');
  set('p-worker', 'failed');
  document
    .querySelectorAll<HTMLButtonElement>('.side button, .side input, .side select')
    .forEach((n) => (n.disabled = true));
}

const waiters = new Map<number, (s: Snapshot, h: HistoryPoint[]) => void>();
let requestId = 0;

function requestSnapshot(): Promise<{ snapshot: Snapshot; history: HistoryPoint[] }> {
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(() => {
      waiters.delete(id);
      reject(new Error('the simulation did not answer'));
    }, 5000);
    waiters.set(id, (snapshot, history) => {
      clearTimeout(timer);
      resolve({ snapshot, history });
    });
    send({ type: 'snapshot', requestId: id });
  });
}

function onMessage(msg: FromWorker) {
  if (msg.type === 'frame') onFrame(msg);
  else if (msg.type === 'snapshot') {
    waiters.get(msg.requestId)?.(msg.snapshot, msg.history);
    waiters.delete(msg.requestId);
  } else if (msg.type === 'error') say(`simulation error: ${msg.message}`, true);
}

try {
  worker = new Worker(new URL('../../workers/evolution.worker.ts', import.meta.url), {
    type: 'module',
  });
  worker.onmessage = (e: MessageEvent<FromWorker>) => onMessage(e.data);
  worker.onerror = (e) => fail(`the simulation worker crashed: ${e.message || 'unknown error'}`);
} catch (e) {
  fail(`could not start the simulation worker: ${errText(e)}`);
}

 

interface Slider {
  id: string;
  key: keyof Config;
  live: boolean; 
}
const SLIDERS: Slider[] = [
  { id: 'pop', key: 'population', live: false },
  { id: 'preds', key: 'predators', live: false },
  { id: 'hazn', key: 'hazardCount', live: false },
  { id: 'rate', key: 'foodSpawnRate', live: true },
  { id: 'cap', key: 'foodCap', live: true },
  { id: 'diff', key: 'difficulty', live: true },
  { id: 'mrate', key: 'mutationRate', live: true },
  { id: 'msize', key: 'mutationSize', live: true },
  { id: 'maxpop', key: 'maxPopulation', live: true },
];

for (const s of SLIDERS) {
  const input = el<HTMLInputElement>(s.id);
  input.addEventListener('input', () => {
    set(`${s.id}-v`, input.value);
    if (s.live) send({ type: 'config', patch: { [s.key]: Number(input.value) } as Partial<Config> });
  });
}
inheritIn.addEventListener('change', () =>
  send({ type: 'config', patch: { inheritance: inheritIn.value as Inheritance } })
);

function setControls(cfg: Config) {
  seedIn.value = String(cfg.seed);
  inheritIn.value = cfg.inheritance;
  for (const s of SLIDERS) {
    const input = el<HTMLInputElement>(s.id);
    input.value = String(cfg[s.key]);
    set(`${s.id}-v`, input.value);
  }
}

function readConfig(): Config {
  const raw: Record<string, unknown> = {
    ...defaultConfig,
    ...extras,
    seed: Number(seedIn.value),
    inheritance: inheritIn.value,
  };
  for (const s of SLIDERS) raw[s.key] = Number(el<HTMLInputElement>(s.id).value);
  return clampConfig(raw);
}

function setRunning(v: boolean) {
  running = v;
  set('run-icon', v ? '❚❚' : '▶');
  set(
    'run-label',
    v ? 'pause' : latest && latest.stats.tick > 0 && latest.stats.population > 0 ? 'resume' : 'start'
  );
}

function reset(startRunning = false) {
  popHist = [];
  latest = null;
  send({ type: 'init', config: readConfig() });
  send({ type: 'speed', ticksPerFrame });
  send({ type: 'run', running: startRunning });
  setRunning(startRunning);
}

el('btn-run').addEventListener('click', () => {
  if (!running && latest && latest.stats.population === 0) {
    reset(true); // restart after extinction
    return;
  }
  send({ type: 'run', running: !running });
  setRunning(!running);
});
el('btn-reset').addEventListener('click', () => reset(false));

el('speeds').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-speed]');
  if (!b) return;
  ticksPerFrame = Number(b.dataset.speed);
  send({ type: 'speed', ticksPerFrame });
  document.querySelectorAll('#speeds .opt').forEach((x) => x.classList.toggle('active', x === b));
});
renderSel.addEventListener('change', () => (renderEvery = Number(renderSel.value) || 1));

// presets
presetSel.innerHTML = PRESETS.map((p) => `<option value="${p.id}">${p.label}</option>`).join('');
function updatePresetNote() {
  const p = PRESETS.find((x) => x.id === presetSel.value);
  set('preset-note', p ? p.note : '');
}
presetSel.addEventListener('change', updatePresetNote);
el('btn-preset').addEventListener('click', () => {
  const p = PRESETS.find((x) => x.id === presetSel.value);
  if (!p) return;
  const cfg = clampConfig({ ...defaultConfig, ...p.config, seed: Number(seedIn.value) });
  extras = { founder: cfg.founder, schedule: cfg.schedule };
  setControls(cfg);
  reset(false);
  say(`loaded: ${p.label}`);
});

// events
el('evbtns').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-event]');
  if (!b) return;
  send({ type: 'event', kind: b.dataset.event as EventKind });
});

 
el('gene-rows').innerHTML = GENE_KEYS.map(
  (k) => `<div class="gene">
    <span class="gname" style="color:${geneColor(k)}">${GENE_LABELS[k]}</span>
    <span class="gbar"><i id="gb-${k}" style="background:${geneColor(k)}"></i></span>
    <span class="gval" id="gv-${k}">0.00</span>
  </div>`
).join('');
histGene.innerHTML = GENE_KEYS.map((k) => `<option value="${k}">${GENE_LABELS[k]}</option>`).join('');

 
function onFrame(f: FrameMessage) {
  if (f.histMode === 'replace') popHist = f.hist;
  else for (const p of f.hist) popHist.push(p);
  latest = f;
  if (running !== f.running) setRunning(f.running);

  updateStats(f);

  frameCount++;
  if (frameCount % renderEvery === 0) {
    redraw();
    drawn++;
  }
  const now = performance.now();
  if (now - fpsStart >= 1000) {
    set('p-fps', ((drawn * 1000) / (now - fpsStart)).toFixed(0));
    drawn = 0;
    fpsStart = now;
  }
}

function updateStats(f: FrameMessage) {
  const s = f.stats;
  set('s-tick', s.tick);
  set('s-pop', s.population);
  set('s-prey', s.prey);
  set('s-pred', s.predators);
  set('s-gen', `${s.maxGeneration} (avg ${s.avgGeneration.toFixed(1)})`);
  set('s-births', s.births);
  set('s-deaths', s.deaths);
  set('s-kills', s.kills);
  set('s-mut', s.mutations);
  set('s-food', s.foodCount);
  set('s-energy', s.avgEnergy.toFixed(1));
  set('s-age', Math.round(s.avgAge));
  set('s-div', s.diversity.toFixed(4));
  for (const k of GENE_KEYS) {
    el(`gb-${k}`).style.width = `${(s.avgGenes[k] * 100).toFixed(0)}%`;
    set(`gv-${k}`, s.avgGenes[k].toFixed(2));
  }

  set('p-worker', f.running ? 'running' : 'idle');
  set('p-ups', f.perf.ups.toFixed(0));
  set('p-avg', `${f.perf.avgMs.toFixed(2)} ms`);
  set('p-max', `${f.perf.maxMs.toFixed(2)} ms`);
  set('p-orgs', s.population);

  set('evlog', f.events.length ? f.events.map((e) => `t${e.tick} ${e.kind}`).join(' · ') : 'no events yet');
  set(
    'status',
    s.population === 0
      ? `♡ extinct at tick ${s.tick}`
      : `♡ tick ${s.tick} · pop ${s.population}${s.predators ? ` (${s.predators} pred)` : ''} · gen ${s.maxGeneration}`
  );
}

 
function redraw() {
  drawWorld();
  drawPopGraph();
  drawGeneGraph();
  drawHistogram();
}

function drawWorld() {
  const f = latest;
  ctx.globalAlpha = 1;
  ctx.fillStyle = col('--panel');
  ctx.fillRect(0, 0, W, H);
  if (!f) return;

  for (const hz of f.hazards) {
    ctx.beginPath();
    ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 70, 70, 0.13)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 70, 70, 0.55)';
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = col('--p3');
  const food = f.food;
  for (let i = 0; i < food.length; i += 2) ctx.fillRect(food[i] - 1.5, food[i + 1] - 1.5, 3, 3);

  const o = f.orgs;
  const mode = colorBy.value;
  const gi = mode === 'energy' ? -1 : ORG_GENE_OFFSET + GENE_KEYS.indexOf(mode as GeneKey);
  const accent = col('--accent');
  for (let i = 0; i < o.length; i += ORG_STRIDE) {
    const x = o[i];
    const y = o[i + 1];
    if (o[i + 3] === 1) {
       ctx.globalAlpha = 1;
      ctx.fillStyle = PRED_COLOR;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 5, y);
      ctx.closePath();
      ctx.fill();
      continue;
    }
    if (gi < 0) {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.3 + 0.7 * Math.min(1, o[i + 2] / MAX_ENERGY);
    } else {
      ctx.fillStyle = `hsl(${(1 - o[i + gi]) * 240}, 80%, 60%)`;
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (f.stats.population === 0) {
    ctx.fillStyle = col('--dim');
    ctx.font = '20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`(╥﹏╥)  extinct at tick ${f.stats.tick}`, W / 2, H / 2);
  }
}

 const M = { l: 40, r: 8, t: 8, b: 18 };

function frameGraph(c: CanvasRenderingContext2D, w: number, h: number) {
  c.clearRect(0, 0, w, h);
  c.strokeStyle = col('--line');
  c.lineWidth = 1;
  c.strokeRect(M.l, M.t, w - M.l - M.r, h - M.t - M.b);
  c.fillStyle = col('--dim');
  c.font = '13px monospace';
}

function drawPopGraph() {
  const w = pgraph.width;
  const h = pgraph.height;
  frameGraph(pctx, w, h);
  const cur = popHist;
  const cmp = compareHist;
  const lastTick = (a: HistoryPoint[]) => (a.length ? a[a.length - 1].tick : 0);
  const maxTick = Math.max(lastTick(cur), cmp ? lastTick(cmp) : 0, 1);
  let maxPop = 1;
  for (const p of cur) maxPop = Math.max(maxPop, p.pop);
  if (cmp) for (const p of cmp) maxPop = Math.max(maxPop, p.pop);

  const X = (t: number) => M.l + (t / maxTick) * (w - M.l - M.r);
  const Y = (v: number) => M.t + (1 - v / maxPop) * (h - M.t - M.b);
  const line = (arr: HistoryPoint[], get: (p: HistoryPoint) => number, color: string, dash: boolean) => {
    if (arr.length < 2) return;
    pctx.beginPath();
    arr.forEach((p, i) => {
      if (i === 0) pctx.moveTo(X(p.tick), Y(get(p)));
      else pctx.lineTo(X(p.tick), Y(get(p)));
    });
    pctx.setLineDash(dash ? [6, 4] : []);
    pctx.strokeStyle = color;
    pctx.lineWidth = 2;
    pctx.stroke();
    pctx.setLineDash([]);
  };

  if (cmp) line(cmp, (p) => p.pop, col('--dim'), true);
  line(cur, (p) => p.prey, col('--accent'), false);
  if (cur.some((p) => p.predators > 0)) line(cur, (p) => p.predators, PRED_COLOR, false);

  pctx.textAlign = 'right';
  pctx.fillText(String(maxPop), M.l - 4, M.t + 10);
  pctx.fillText('0', M.l - 4, h - M.b);
  pctx.textAlign = 'right';
  pctx.fillText(`tick ${maxTick}`, w - M.r, h - 4);
}

function drawGeneGraph() {
  const w = ggraph.width;
  const h = ggraph.height;
  frameGraph(gctx, w, h);
  const cur = popHist;
  if (cur.length >= 2) {
    const maxTick = Math.max(cur[cur.length - 1].tick, 1);
    gctx.lineWidth = 2;
    for (const k of GENE_KEYS) {
      gctx.strokeStyle = geneColor(k);
      gctx.beginPath();
      cur.forEach((p, i) => {
        const x = M.l + (p.tick / maxTick) * (w - M.l - M.r);
        const y = M.t + (1 - p.genes[k]) * (h - M.t - M.b);
        if (i === 0) gctx.moveTo(x, y);
        else gctx.lineTo(x, y);
      });
      gctx.stroke();
    }
    gctx.fillStyle = col('--dim');
    gctx.textAlign = 'right';
    gctx.fillText(`tick ${maxTick}`, w - M.r, h - 4);
  }
  gctx.fillStyle = col('--dim');
  gctx.textAlign = 'right';
  gctx.fillText('1.0', M.l - 4, M.t + 10);
  gctx.fillText('0', M.l - 4, h - M.b);
}

function drawHistogram() {
  const w = hgraph.width;
  const h = hgraph.height;
  frameGraph(hctx, w, h);
  const f = latest;
  if (!f) return;

  const key = histGene.value as GeneKey;
  const gi = ORG_GENE_OFFSET + GENE_KEYS.indexOf(key);
  const bins = 10;
  const prey = new Array<number>(bins).fill(0);
  const pred = new Array<number>(bins).fill(0);
  const o = f.orgs;
  for (let i = 0; i < o.length; i += ORG_STRIDE) {
    const b = Math.min(bins - 1, Math.floor(o[i + gi] * bins));
    if (o[i + 3] === 1) pred[b]++;
    else prey[b]++;
  }
  const max = Math.max(1, ...prey, ...pred);
  const plotW = w - M.l - M.r;
  const plotH = h - M.t - M.b;
  const bw = plotW / bins;

  for (let b = 0; b < bins; b++) {
    const ph = (prey[b] / max) * plotH;
    hctx.fillStyle = geneColor(key);
    hctx.fillRect(M.l + b * bw + 2, M.t + plotH - ph, bw - 4, ph);
    if (pred[b] > 0) {
      const qh = (pred[b] / max) * plotH;
      hctx.strokeStyle = PRED_COLOR;
      hctx.lineWidth = 2;
      hctx.strokeRect(M.l + b * bw + 2, M.t + plotH - qh, bw - 4, qh);
    }
  }
  hctx.fillStyle = col('--dim');
  hctx.textAlign = 'right';
  hctx.fillText(String(max), M.l - 4, M.t + 10);
  hctx.fillText('0', M.l - 4, h - M.b);
  hctx.textAlign = 'left';
  hctx.fillText('0', M.l, h - 4);
  hctx.textAlign = 'right';
  hctx.fillText('1', w - M.r, h - 4);
}

colorBy.addEventListener('change', redraw);
histGene.addEventListener('change', redraw);
new MutationObserver(redraw).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-mode', 'data-accent'],
});

 
async function refreshSaved() {
  const keepSaved = savedSel.value;
  const keepCmp = cmpSel.value;
  const runs = await store.listRuns();
  const options = runs.map((r) => `<option value="${r.id}">#${r.id} ${escapeHtml(r.name)}</option>`).join('');
  savedSel.innerHTML = options || '<option value="">no saved runs</option>';
  cmpSel.innerHTML = '<option value="">none</option>' + options;
  if (runs.some((r) => String(r.id) === keepSaved)) savedSel.value = keepSaved;
  if (runs.some((r) => String(r.id) === keepCmp)) cmpSel.value = keepCmp;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function applyRun(run: RunFile) {
  const cfg = run.snapshot.config;
  extras = { founder: cfg.founder, schedule: cfg.schedule };
  setControls(cfg);
  if (PRESETS.some((p) => p.id === run.presetId)) presetSel.value = run.presetId;
  updatePresetNote();
  popHist = run.history.slice();
  send({ type: 'restore', snapshot: run.snapshot, history: run.history });
  send({ type: 'speed', ticksPerFrame });
  setRunning(false);
}

async function currentRun(): Promise<RunFile> {
  const { snapshot, history } = await requestSnapshot();
  const preset = PRESETS.find((p) => p.id === presetSel.value);
  return {
    format: RUN_FORMAT,
    version: 1,
    name: `${preset ? preset.label : 'custom'} · seed ${snapshot.config.seed} · tick ${snapshot.tick}`,
    savedAt: new Date().toISOString(),
    presetId: presetSel.value,
    snapshot,
    history,
  };
}

el('btn-save').addEventListener('click', async () => {
  try {
    const id = await store.saveRun(await currentRun());
    await refreshSaved();
    savedSel.value = String(id);
    say(`saved as #${id} ♡`);
  } catch (e) {
    say(`could not save: ${errText(e)}`, true);
  }
});

el('btn-load').addEventListener('click', async () => {
  const id = Number(savedSel.value);
  if (!id) return say('nothing to load', true);
  try {
    const run = await store.loadRun(id);
    applyRun(run);
    say(`loaded #${id}: ${run.name}`);
  } catch (e) {
    say(`could not load: ${errText(e)}`, true);
  }
});

el('btn-del').addEventListener('click', async () => {
  const id = Number(savedSel.value);
  if (!id) return;
  try {
    await store.deleteRun(id);
    if (cmpSel.value === String(id)) {
      compareHist = null;
      set('cmp-note', '');
    }
    await refreshSaved();
    redraw();
    say(`deleted #${id}`);
  } catch (e) {
    say(`could not delete: ${errText(e)}`, true);
  }
});

cmpSel.addEventListener('change', async () => {
  const id = Number(cmpSel.value);
  if (!id) {
    compareHist = null;
    set('cmp-note', '');
    redraw();
    return;
  }
  try {
    const run = await store.loadRun(id);
    compareHist = run.history;
    set('cmp-note', `dashed line = ${run.name}`);
    redraw();
  } catch (e) {
    say(`could not load for comparison: ${errText(e)}`, true);
  }
});

el('btn-json').addEventListener('click', async () => {
  try {
    const run = await currentRun();
    download(`evolution-seed${run.snapshot.config.seed}-tick${run.snapshot.tick}.json`, JSON.stringify(run), 'application/json');
    say('exported JSON');
  } catch (e) {
    say(`could not export: ${errText(e)}`, true);
  }
});

el('btn-csv').addEventListener('click', () => {
  if (popHist.length === 0) return say('no history yet', true);
  download('evolution-history.csv', store.historyToCSV(popHist), 'text/csv');
  say('exported CSV');
});

el<HTMLInputElement>('import').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    if (file.size > 20_000_000) throw new Error('file is too large');
    const run = parseRun(await file.text()); // validated, never executed
    applyRun(run);
    say(`imported: ${run.name}`);
  } catch (err) {
    say(`import failed: ${errText(err)}`, true);
  }
});

 
updatePresetNote();
setControls(defaultConfig);
reset(false);
refreshSaved().catch((e) => say(`saving unavailable: ${errText(e)}`, true));
