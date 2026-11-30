// Messages between the page (main thread) and src/workers/evolution.worker.ts.
// The worker owns the simulation. The page only sends commands and draws what comes back.

import type {
  Config,
  EventKind,
  EventRecord,
  Hazard,
  HistoryPoint,
  Snapshot,
  Stats,
} from './engine';

export interface Perf {
  ups: number;   // simulation ticks per second
  avgMs: number; // average duration of one tick
  maxMs: number; // slowest tick in the last second
}

export type ToWorker =
  | { type: 'init'; config: Config }
  | { type: 'run'; running: boolean }
  | { type: 'speed'; ticksPerFrame: number }
  | { type: 'config'; patch: Partial<Config> }
  | { type: 'event'; kind: EventKind }
  | { type: 'snapshot'; requestId: number }
  | { type: 'restore'; snapshot: Snapshot; history: HistoryPoint[] };

export interface FrameMessage {
  type: 'frame';
  running: boolean;
  stats: Stats;
  orgs: Float32Array;  // packed organisms, see ORG_STRIDE in engine.ts
  food: Float32Array;  // x, y pairs
  hazards: Hazard[];
  histMode: 'append' | 'replace';
  hist: HistoryPoint[];
  events: EventRecord[]; // most recent events
  perf: Perf;
}

export type FromWorker =
  | FrameMessage
  | { type: 'snapshot'; requestId: number; snapshot: Snapshot; history: HistoryPoint[] }
  | { type: 'error'; message: string };
