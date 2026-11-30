// Runs the simulation in the background so the page never freezes.
// The page sends commands (see protocol.ts); this file answers with frames.

import { Simulation, type HistoryPoint } from '../lib/evolution/engine';
import { clampConfig } from '../lib/evolution/validate';
import type { FromWorker, Perf, ToWorker } from '../lib/evolution/protocol';

const FRAME_MS = 33;      // about 30 frames per second
const MAX_HISTORY = 1000; // when exceeded, history is thinned out (every 2nd point kept)

let sim: Simulation | null = null;
let running = false;
let ticksPerFrame = 1;

let history: HistoryPoint[] = [];
let pending: HistoryPoint[] = [];
let histMode: 'append' | 'replace' = 'replace';
let histEvery = 5;
let dirty = true;

// performance measurements
let perf: Perf = { ups: 0, avgMs: 0, maxMs: 0 };
let windowStart = performance.now();
let windowTicks = 0;
let windowSum = 0;
let windowMax = 0;

function post(msg: FromWorker, transfer: Transferable[] = []) {
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(msg, transfer);
}

function setHistory(points: HistoryPoint[]) {
  history = points.slice();
  pending = [];
  histMode = 'replace';
  histEvery = 5;
  if (history.length >= 2) {
    const gap = history[history.length - 1].tick - history[history.length - 2].tick;
    if (gap > 0) histEvery = gap;
  }
}

function record() {
  if (!sim) return;
  const p = sim.historyPoint();
  history.push(p);
  pending.push(p);
  if (history.length > MAX_HISTORY) {
    history = history.filter((_, i) => i % 2 === 0);
    histEvery *= 2;
    histMode = 'replace';
  }
}

function runTicks() {
  if (!sim) return;
  for (let i = 0; i < ticksPerFrame; i++) {
    const t0 = performance.now();
    sim.step();
    const dt = performance.now() - t0;
    windowTicks++;
    windowSum += dt;
    if (dt > windowMax) windowMax = dt;

    if (sim.tick % histEvery === 0) record();
    if (sim.organisms.length === 0) {
      running = false; // extinct
      record();
      break;
    }
  }
}

function postFrame() {
  if (!sim) return;

  const now = performance.now();
  if (now - windowStart >= 1000) {
    perf = {
      ups: (windowTicks * 1000) / (now - windowStart),
      avgMs: windowTicks ? windowSum / windowTicks : 0,
      maxMs: windowMax,
    };
    windowStart = now;
    windowTicks = 0;
    windowSum = 0;
    windowMax = 0;
  }

  const r = sim.render();
  post(
    {
      type: 'frame',
      running,
      stats: sim.stats(),
      orgs: r.orgs,
      food: r.food,
      hazards: r.hazards,
      histMode,
      hist: histMode === 'replace' ? history.slice() : pending,
      events: sim.eventLog.slice(-4),
      perf,
    },
    [r.orgs.buffer, r.food.buffer]
  );
  pending = [];
  histMode = 'append';
  dirty = false;
}

function loop() {
  const wasRunning = running;
  try {
    if (running) runTicks();
    if (wasRunning || dirty) postFrame();
  } catch (e) {
    running = false;
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
  setTimeout(loop, FRAME_MS);
}

self.addEventListener('message', (e: Event) => {
  const msg = (e as MessageEvent<ToWorker>).data;
  try {
    switch (msg.type) {
      case 'init':
        sim = new Simulation(clampConfig(msg.config));
        running = false;
        setHistory([sim.historyPoint()]);
        dirty = true;
        break;
      case 'run':
        running = msg.running && !!sim && sim.organisms.length > 0;
        dirty = true;
        break;
      case 'speed':
        ticksPerFrame = Math.max(1, Math.min(100, Math.round(msg.ticksPerFrame) || 1));
        break;
      case 'config':
        if (sim) {
          sim.setConfig(clampConfig({ ...sim.config, ...msg.patch }));
          dirty = true;
        }
        break;
      case 'event':
        if (sim) {
          sim.triggerEvent(msg.kind);
          dirty = true;
        }
        break;
      case 'snapshot':
        if (sim) {
          post({ type: 'snapshot', requestId: msg.requestId, snapshot: sim.serialize(), history });
        }
        break;
      case 'restore':
        sim = Simulation.restore(msg.snapshot);
        running = false;
        setHistory(msg.history.length ? msg.history : [sim.historyPoint()]);
        dirty = true;
        break;
    }
  } catch (err) {
    running = false;
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
});

loop();
