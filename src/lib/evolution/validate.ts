import {
  EVENT_KINDS,
  GENE_KEYS,
  MAX_ENERGY,
  SIM_VERSION,
  defaultConfig,
  type Config,
  type EventKind,
  type EventRecord,
  type FounderRanges,
  type Genome,
  type HistoryPoint,
  type Inheritance,
  type SavedOrganism,
  type ScheduledEvent,
  type Snapshot,
  type Species,
} from './engine';

export const RUN_FORMAT = 'lab-evolution-run';
export const MAX_IMPORT_BYTES = 20_000_000;
export const MAX_IMPORT_ORGANISMS = 2000;
const MAX_FOOD = 2000;
const MAX_HAZARDS = 50;
const MAX_HISTORY = 5000;
const MAX_EVENTS = 500;

export interface RunFile {
  format: typeof RUN_FORMAT;
  version: 1;
  name: string;
  savedAt: string;
  presetId: string;
  snapshot: Snapshot;
  history: HistoryPoint[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, label: string, min: number, max: number, int = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${label} must be a number`);
  if (v < min || v > max) throw new Error(`${label} must be between ${min} and ${max}`);
  if (int && !Number.isInteger(v)) throw new Error(`${label} must be a whole number`);
  return v;
}

const isEventKind = (v: unknown): v is EventKind =>
  typeof v === 'string' && (EVENT_KINDS as readonly string[]).includes(v);

 
function buildConfig(raw: Obj, strict: boolean): Config {
  const defaults = defaultConfig as unknown as Obj;

  const get = (key: string, min: number, max: number, int = false): number => {
    const v = raw[key] === undefined ? defaults[key] : raw[key];
    if (strict) return num(v, `config.${key}`, min, max, int);
    let n = typeof v === 'number' && Number.isFinite(v) ? v : (defaults[key] as number);
    n = Math.min(max, Math.max(min, n));
    return int ? Math.round(n) : n;
  };

  let inheritance: Inheritance = defaultConfig.inheritance;
  if (raw.inheritance === 'asexual' || raw.inheritance === 'crossover') {
    inheritance = raw.inheritance;
  } else if (strict && raw.inheritance !== undefined) {
    throw new Error('config.inheritance must be "asexual" or "crossover"');
  }

  const founder: FounderRanges = {};
  if (raw.founder !== undefined) {
    if (!isObj(raw.founder)) {
      if (strict) throw new Error('config.founder must be an object');
    } else {
      for (const k of GENE_KEYS) {
        const r = raw.founder[k];
        if (r === undefined) continue;
        if (!Array.isArray(r) || r.length !== 2) {
          if (strict) throw new Error(`config.founder.${k} must be [min, max]`);
          continue;
        }
        let lo: number;
        let hi: number;
        if (strict) {
          lo = num(r[0], `config.founder.${k}[0]`, 0, 1);
          hi = num(r[1], `config.founder.${k}[1]`, 0, 1);
          if (lo > hi) throw new Error(`config.founder.${k}: min is above max`);
        } else {
          const a = Math.min(1, Math.max(0, Number(r[0]) || 0));
          const b = Math.min(1, Math.max(0, Number(r[1]) || 0));
          lo = Math.min(a, b);
          hi = Math.max(a, b);
        }
        founder[k] = [lo, hi];
      }
    }
  }

  const schedule: ScheduledEvent[] = [];
  if (raw.schedule !== undefined) {
    if (!Array.isArray(raw.schedule)) {
      if (strict) throw new Error('config.schedule must be a list');
    } else {
      if (strict && raw.schedule.length > 50) throw new Error('config.schedule is too long');
      for (const e of raw.schedule.slice(0, 50)) {
        if (!isObj(e) || !isEventKind(e.kind) || typeof e.tick !== 'number' || !Number.isFinite(e.tick)) {
          if (strict) throw new Error('config.schedule has an invalid entry');
          continue;
        }
        if (strict) num(e.tick, 'config.schedule tick', 0, 10_000_000, true);
        schedule.push({ tick: Math.max(0, Math.round(e.tick)), kind: e.kind });
      }
    }
  }

  return {
    width: defaultConfig.width,   // the world size is fixed
    height: defaultConfig.height,
    seed: get('seed', 0, 4294967295, true),
    population: get('population', 1, 500, true),
    maxPopulation: get('maxPopulation', 10, 1000, true),
    foodCap: get('foodCap', 0, 1000, true),
    foodEnergy: get('foodEnergy', 1, 100),
    foodSpawnRate: get('foodSpawnRate', 0, 10),
    startEnergy: get('startEnergy', 1, MAX_ENERGY),
    mutationRate: get('mutationRate', 0, 1),
    mutationSize: get('mutationSize', 0, 1),
    inheritance,
    predators: get('predators', 0, 100, true),
    maxPredators: get('maxPredators', 0, 200, true),
    hazardCount: get('hazardCount', 0, 20, true),
    hazardRadius: get('hazardRadius', 10, 150),
    hazardDamage: get('hazardDamage', 0, 5),
    difficulty: get('difficulty', 0, 1),
    founder,
    schedule,
  };
}

/** fix up settings from the page controls (never throws) */
export function clampConfig(raw: unknown): Config {
  return buildConfig(isObj(raw) ? raw : {}, false);
}

/** check settings from an imported file (throws on anything wrong) */
export function validateConfig(raw: unknown): Config {
  if (!isObj(raw)) throw new Error('config is missing');
  return buildConfig(raw, true);
}

 
function validateGenes(raw: unknown, label: string): Genome {
  if (!isObj(raw)) throw new Error(`${label} is missing`);
  const g = {} as Genome;
  for (const k of GENE_KEYS) g[k] = num(raw[k], `${label}.${k}`, 0, 1);
  return g;
}

export function validateSnapshot(raw: unknown): Snapshot {
  if (!isObj(raw)) throw new Error('snapshot is missing');
  if (raw.version !== SIM_VERSION) {
    throw new Error(`snapshot is from simulation version ${String(raw.version)}, this one is ${SIM_VERSION}`);
  }
  const config = validateConfig(raw.config);
  const W = config.width;
  const H = config.height;

  if (!Array.isArray(raw.organisms)) throw new Error('snapshot.organisms is missing');
  if (raw.organisms.length > MAX_IMPORT_ORGANISMS) {
    throw new Error(`too many organisms (limit ${MAX_IMPORT_ORGANISMS})`);
  }
  const organisms: SavedOrganism[] = raw.organisms.map((o, i) => {
    if (!isObj(o)) throw new Error(`organism ${i} is invalid`);
    const species = num(o.species, `organism ${i} species`, 0, 1, true) as Species;
    return {
      id: num(o.id, `organism ${i} id`, 0, 1e9, true),
      x: num(o.x, `organism ${i} x`, 0, W),
      y: num(o.y, `organism ${i} y`, 0, H),
      angle: num(o.angle, `organism ${i} angle`, -1e4, 1e4),
      energy: num(o.energy, `organism ${i} energy`, -1, MAX_ENERGY),
      age: num(o.age, `organism ${i} age`, 0, 1e7, true),
      generation: num(o.generation, `organism ${i} generation`, 0, 1e6, true),
      lastBred: num(o.lastBred, `organism ${i} lastBred`, -1e4, 1e7, true),
      species,
      genes: validateGenes(o.genes, `organism ${i} genes`),
    };
  });

  if (!Array.isArray(raw.food) || raw.food.length > MAX_FOOD) throw new Error('snapshot.food is invalid');
  const food = raw.food.map((f, i) => {
    if (!isObj(f)) throw new Error(`food ${i} is invalid`);
    return { x: num(f.x, `food ${i} x`, 0, W), y: num(f.y, `food ${i} y`, 0, H) };
  });

  if (!Array.isArray(raw.hazards) || raw.hazards.length > MAX_HAZARDS) {
    throw new Error('snapshot.hazards is invalid');
  }
  const hazards = raw.hazards.map((h, i) => {
    if (!isObj(h)) throw new Error(`hazard ${i} is invalid`);
    return {
      x: num(h.x, `hazard ${i} x`, 0, W),
      y: num(h.y, `hazard ${i} y`, 0, H),
      r: num(h.r, `hazard ${i} r`, 1, 300),
    };
  });

  if (!isObj(raw.modifiers)) throw new Error('snapshot.modifiers is missing');
  const m = raw.modifiers;
  const modifiers = {
    foodMul: num(m.foodMul, 'foodMul', 0, 100),
    foodMulUntil: num(m.foodMulUntil, 'foodMulUntil', 0, 1e9),
    upkeepMul: num(m.upkeepMul, 'upkeepMul', 0, 100),
    upkeepUntil: num(m.upkeepUntil, 'upkeepUntil', 0, 1e9),
  };

  if (!Array.isArray(raw.eventLog) || raw.eventLog.length > MAX_EVENTS) {
    throw new Error('snapshot.eventLog is invalid');
  }
  const eventLog: EventRecord[] = raw.eventLog.map((e, i) => {
    if (!isObj(e) || !isEventKind(e.kind)) throw new Error(`event ${i} is invalid`);
    return { tick: num(e.tick, `event ${i} tick`, 0, 1e9, true), kind: e.kind };
  });

  return {
    version: SIM_VERSION,
    config,
    tick: num(raw.tick, 'tick', 0, 1e9, true),
    births: num(raw.births, 'births', 0, 1e12, true),
    deaths: num(raw.deaths, 'deaths', 0, 1e12, true),
    kills: num(raw.kills, 'kills', 0, 1e12, true),
    mutations: num(raw.mutations, 'mutations', 0, 1e12, true),
    nextId: num(raw.nextId, 'nextId', 1, 1e12, true),
    rngState: num(raw.rngState, 'rngState', 0, 4294967295, true),
    organisms,
    food,
    hazards,
    modifiers,
    eventLog,
  };
}

export function validateHistory(raw: unknown): HistoryPoint[] {
  if (!Array.isArray(raw) || raw.length > MAX_HISTORY) throw new Error('history is invalid');
  return raw.map((p, i) => {
    if (!isObj(p)) throw new Error(`history point ${i} is invalid`);
    return {
      tick: num(p.tick, `history ${i} tick`, 0, 1e9, true),
      pop: num(p.pop, `history ${i} pop`, 0, 1e6, true),
      prey: num(p.prey, `history ${i} prey`, 0, 1e6, true),
      predators: num(p.predators, `history ${i} predators`, 0, 1e6, true),
      food: num(p.food, `history ${i} food`, 0, 1e6, true),
      diversity: num(p.diversity, `history ${i} diversity`, 0, 10),
      genes: validateGenes(p.genes, `history ${i} genes`),
    };
  });
}

 
export function validateRun(raw: unknown): RunFile {
  if (!isObj(raw) || raw.format !== RUN_FORMAT) throw new Error('this is not a lab-evolution run file');
  if (raw.version !== 1) throw new Error(`unsupported file version ${String(raw.version)}`);
  return {
    format: RUN_FORMAT,
    version: 1,
    name: String(raw.name ?? 'imported run').slice(0, 120),
    savedAt: String(raw.savedAt ?? '').slice(0, 40),
    presetId: String(raw.presetId ?? '').slice(0, 40),
    snapshot: validateSnapshot(raw.snapshot),
    history: validateHistory(raw.history),
  };
}

export function parseRun(text: string): RunFile {
  if (text.length > MAX_IMPORT_BYTES) throw new Error('file is too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('file is not valid JSON');
  }
  return validateRun(raw);
}
