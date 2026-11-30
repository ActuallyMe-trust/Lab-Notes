// POC-009 simulation engine (phases I-IV).
//   I   world, organisms, food, energy, death
//   II  genomes, inheritance, mutation, reproduction
//   III predators + prey, hazards, difficulty, scheduled / manual events
//   IV  uniform spatial grid (fast neighbour search), snapshot support

import { makeRng, type Rng } from './random';

export const SIM_VERSION = 2;

 // Every trait is 0..1. Each one has a benefit AND a cost (see `derived`),
// so nothing can simply evolve to "maximum" for free.
export const GENE_KEYS = [
  'speed',
  'vision',
  'metabolism',
  'efficiency',
  'reproduction',
  'lifespan',
] as const;
export type GeneKey = (typeof GENE_KEYS)[number];
export type Genome = Record<GeneKey, number>;
export type Inheritance = 'asexual' | 'crossover';

export type Species = 0 | 1;
export const PREY: Species = 0;
export const PREDATOR: Species = 1;

export const EVENT_KINDS = ['famine', 'bloom', 'stress', 'hazards', 'cleanse', 'predators'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export interface ScheduledEvent {
  tick: number;
  kind: EventKind;
}
export interface EventRecord {
  tick: number;
  kind: EventKind;
}

export type FounderRanges = Partial<Record<GeneKey, [number, number]>>;

export interface Config {
  width: number;
  height: number;
  seed: number;
  population: number;      // starting prey
  maxPopulation: number;   // hard cap on everything, so the browser never freezes
  foodCap: number;         // max food on the map
  foodEnergy: number;      // base energy per food (efficiency scales it)
  foodSpawnRate: number;   // expected new food per tick (can be above 1)
  startEnergy: number;
  mutationRate: number;    // chance that each gene mutates in a child
  mutationSize: number;    // max change when a gene mutates
  inheritance: Inheritance;
  predators: number;       // starting predators (0 = none)
  maxPredators: number;
  hazardCount: number;     // poison zones at the start
  hazardRadius: number;
  hazardDamage: number;    // energy lost per tick inside a zone
  difficulty: number;      // 0..1, raises everyone's energy upkeep
  founder: FounderRanges;  // starting gene ranges (default 0..1 for every gene)
  schedule: ScheduledEvent[]; // events fired automatically at given ticks
}

export const defaultConfig: Config = {
  width: 800,
  height: 500,
  seed: 12345,
  population: 60,
  maxPopulation: 300,
  foodCap: 150,
  foodEnergy: 30,
  foodSpawnRate: 0.6,
  startEnergy: 50,
  mutationRate: 0.15,
  mutationSize: 0.08,
  inheritance: 'asexual',
  predators: 0,
  maxPredators: 40,
  hazardCount: 0,
  hazardRadius: 45,
  hazardDamage: 0.35,
  difficulty: 0,
  founder: {},
  schedule: [],
};

export interface Organism {
  id: number;
  x: number;
  y: number;
  angle: number;
  energy: number;
  age: number;
  generation: number;
  lastBred: number; // tick of last reproduction (cooldown)
  species: Species;
  dead: boolean;    // killed this tick, removed at the end of it
  genes: Genome;
}

export interface Food {
  x: number;
  y: number;
  eaten: boolean;
}

export interface Hazard {
  x: number;
  y: number;
  r: number;
}

export interface Modifiers {
  foodMul: number;
  foodMulUntil: number;
  upkeepMul: number;
  upkeepUntil: number;
}

export interface Stats {
  tick: number;
  population: number;
  prey: number;
  predators: number;
  births: number;
  deaths: number;
  kills: number;
  mutations: number;
  foodCount: number;
  hazards: number;
  avgEnergy: number;       // prey
  avgAge: number;          // prey
  avgGeneration: number;   // prey
  maxGeneration: number;   // everyone
  avgGenes: Genome;        // prey
  avgGenesPredator: Genome;
  diversity: number;       // mean variance of the prey genes (0 = identical)
}

export interface HistoryPoint {
  tick: number;
  pop: number;
  prey: number;
  predators: number;
  food: number;
  diversity: number;
  genes: Genome;
}

export interface SavedOrganism {
  id: number;
  x: number;
  y: number;
  angle: number;
  energy: number;
  age: number;
  generation: number;
  lastBred: number;
  species: Species;
  genes: Genome;
}

export interface Snapshot {
  version: number;
  config: Config;
  tick: number;
  births: number;
  deaths: number;
  kills: number;
  mutations: number;
  nextId: number;
  rngState: number;
  organisms: SavedOrganism[];
  food: { x: number; y: number }[];
  hazards: Hazard[];
  modifiers: Modifiers;
  eventLog: EventRecord[];
}

export const MAX_ENERGY = 100;
const EAT_RADIUS = 6;
const KILL_RADIUS = 7;
const MATE_RADIUS = 30;
const MIN_BREED_AGE = 60;
const BREED_COOLDOWN = 40;
const GRID_SIZE = 40;
const GRID_MARGIN = 4; // organisms move a little during a tick
const PRED_SPEED = 1.0;
const PRED_UPKEEP = 0.5;
const PRED_GAIN = 35; // base energy from a kill (plus half of the prey's energy)
// A full predator stops hunting. This keeps predators from wiping out all the
// prey, which would starve them too (tuned by running many seeds headlessly).
const PRED_SATIATED = 60;

// 0..1 genes -> real values used by the simulation
export const derived = {
  pxPerTick: (g: Genome) => (0.6 + g.speed * 2.4) * (0.7 + g.metabolism * 0.6),
  visionRadius: (g: Genome) => 25 + g.vision * 110,
  maxAge: (g: Genome) => 900 + g.lifespan * 1800,
  foodGain: (g: Genome, base: number) => base * (0.6 + g.efficiency * 0.8),
  breedEnergy: (g: Genome) => 35 + g.reproduction * 55, // energy needed to reproduce
  // energy burned per tick: every useful trait costs something
  upkeep: (g: Genome) =>
    0.03 +
    g.metabolism * 0.08 +
    derived.pxPerTick(g) * 0.025 +
    g.vision * 0.03 +
    g.efficiency * 0.04 +
    g.lifespan * 0.03,
};

// stride of the packed organism array sent to the renderer
export const ORG_GENE_OFFSET = 5; // x, y, energy, species, generation, then the genes
export const ORG_STRIDE = ORG_GENE_OFFSET + GENE_KEYS.length;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const emptyGenome = (): Genome => ({
  speed: 0,
  vision: 0,
  metabolism: 0,
  efficiency: 0,
  reproduction: 0,
  lifespan: 0,
});
const alive = (o: Organism) => !o.dead;
const uneaten = (f: Food) => !f.eaten;

   
class Grid<T extends { x: number; y: number }> {
  private cols: number;
  private rows: number;
  private cells: T[][];

  constructor(width: number, height: number, private size = GRID_SIZE) {
    this.cols = Math.ceil(width / size);
    this.rows = Math.ceil(height / size);
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  clear() {
    for (const c of this.cells) c.length = 0;
  }

  private cx(x: number) {
    return Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.size)));
  }
  private cy(y: number) {
    return Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.size)));
  }

  add(item: T) {
    this.cells[this.cy(item.y) * this.cols + this.cx(item.x)].push(item);
  }

  /** nearest item within radius r that passes `ok` (uses current positions) */
  nearest(x: number, y: number, r: number, ok: (t: T) => boolean): T | null {
    const reach = r + GRID_MARGIN;
    const x0 = this.cx(x - reach);
    const x1 = this.cx(x + reach);
    const y0 = this.cy(y - reach);
    const y1 = this.cy(y + reach);
    let best: T | null = null;
    let bestD = r * r;
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        for (const t of this.cells[j * this.cols + i]) {
          if (!ok(t)) continue;
          const dx = t.x - x;
          const dy = t.y - y;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = t;
          }
        }
      }
    }
    return best;
  }
}

export class Simulation {
  config: Config;
  rng: Rng;
  tick = 0;
  births = 0;
  deaths = 0;
  kills = 0;
  mutations = 0;
  organisms: Organism[] = [];
  food: Food[] = [];
  hazards: Hazard[] = [];
  modifiers: Modifiers = { foodMul: 1, foodMulUntil: 0, upkeepMul: 1, upkeepUntil: 0 };
  eventLog: EventRecord[] = [];
  private nextId = 1;
  private foodGrid: Grid<Food>;
  private preyGrid: Grid<Organism>;
  private predGrid: Grid<Organism>;
  private predCount = 0;

  constructor(config: Config, snapshot?: Snapshot) {
    this.config = clone(snapshot ? snapshot.config : config);
    this.rng = makeRng(this.config.seed);
    this.foodGrid = new Grid<Food>(this.config.width, this.config.height);
    this.preyGrid = new Grid<Organism>(this.config.width, this.config.height);
    this.predGrid = new Grid<Organism>(this.config.width, this.config.height);
    if (snapshot) this.load(snapshot);
    else this.populate();
  }

  static restore(snapshot: Snapshot): Simulation {
    return new Simulation(snapshot.config, snapshot);
  }

  /** settings that are safe to change while the simulation is running */
  setConfig(patch: Partial<Config>) {
    const c = this.config;
    if (patch.foodSpawnRate !== undefined) c.foodSpawnRate = patch.foodSpawnRate;
    if (patch.foodCap !== undefined) c.foodCap = patch.foodCap;
    if (patch.foodEnergy !== undefined) c.foodEnergy = patch.foodEnergy;
    if (patch.mutationRate !== undefined) c.mutationRate = patch.mutationRate;
    if (patch.mutationSize !== undefined) c.mutationSize = patch.mutationSize;
    if (patch.maxPopulation !== undefined) c.maxPopulation = patch.maxPopulation;
    if (patch.maxPredators !== undefined) c.maxPredators = patch.maxPredators;
    if (patch.inheritance !== undefined) c.inheritance = patch.inheritance;
    if (patch.difficulty !== undefined) c.difficulty = patch.difficulty;
    if (patch.hazardDamage !== undefined) c.hazardDamage = patch.hazardDamage;
  }

 
  private populate() {
    const { config } = this;
    for (let i = 0; i < Math.floor(config.foodCap * 0.6); i++) this.spawnFood();
    for (let i = 0; i < config.hazardCount; i++) this.spawnHazard();
    for (let i = 0; i < config.population; i++) this.organisms.push(this.createFounder(PREY));
    for (let i = 0; i < config.predators; i++) this.organisms.push(this.createFounder(PREDATOR));
  }

  private load(s: Snapshot) {
    this.tick = s.tick;
    this.births = s.births;
    this.deaths = s.deaths;
    this.kills = s.kills;
    this.mutations = s.mutations;
    this.nextId = s.nextId;
    this.rng.setState(s.rngState);
    this.organisms = s.organisms.map((o) => ({ ...o, genes: { ...o.genes }, dead: false }));
    this.food = s.food.map((f) => ({ x: f.x, y: f.y, eaten: false }));
    this.hazards = s.hazards.map((h) => ({ ...h }));
    this.modifiers = { ...s.modifiers };
    this.eventLog = s.eventLog.map((e) => ({ ...e }));
  }

  private spawnFood() {
    this.food.push({
      x: this.rng() * this.config.width,
      y: this.rng() * this.config.height,
      eaten: false,
    });
  }

  private spawnHazard() {
    this.hazards.push({
      x: this.rng() * this.config.width,
      y: this.rng() * this.config.height,
      r: this.config.hazardRadius,
    });
  }

  // generation 0: random genes inside the founder ranges
  private createFounder(species: Species): Organism {
    const r = this.rng;
    const x = r() * this.config.width;
    const y = r() * this.config.height;
    const angle = r() * Math.PI * 2;
    const genes = emptyGenome();
    for (const k of GENE_KEYS) {
      const range = this.config.founder[k];
      const lo = range ? range[0] : 0;
      const hi = range ? range[1] : 1;
      genes[k] = lo + r() * (hi - lo);
    }
    return {
      id: this.nextId++,
      x,
      y,
      angle,
      energy: this.config.startEnergy,
      age: 0,
      generation: 0,
      lastBred: -999,
      species,
      dead: false,
      genes,
    };
  }

 
  triggerEvent(kind: EventKind) {
    const m = this.modifiers;
    switch (kind) {
      case 'famine': {
        const kept: Food[] = [];
        for (const f of this.food) if (this.rng() >= 0.7) kept.push(f);
        this.food = kept;
        m.foodMul = 0.3;
        m.foodMulUntil = this.tick + 500;
        break;
      }
      case 'bloom':
        m.foodMul = 3;
        m.foodMulUntil = this.tick + 300;
        for (let i = 0; i < 50 && this.food.length < this.config.foodCap; i++) this.spawnFood();
        break;
      case 'stress':
        m.upkeepMul = 1.5;
        m.upkeepUntil = this.tick + 500;
        break;
      case 'hazards':
        for (let i = 0; i < 3 && this.hazards.length < 30; i++) this.spawnHazard();
        break;
      case 'cleanse':
        this.hazards = [];
        break;
      case 'predators': {
        const have = this.organisms.filter((o) => o.species === PREDATOR).length;
        for (let i = 0; i < 8 && have + i < this.config.maxPredators; i++) {
          this.organisms.push(this.createFounder(PREDATOR));
        }
        break;
      }
    }
    this.eventLog.push({ tick: this.tick, kind });
    if (this.eventLog.length > 500) this.eventLog.shift();
  }

 
  step() {
    if (this.organisms.length === 0) return;
    const { config, rng } = this;

    for (const ev of config.schedule) if (ev.tick === this.tick) this.triggerEvent(ev.kind);

    // food grows back
    const foodMul = this.tick < this.modifiers.foodMulUntil ? this.modifiers.foodMul : 1;
    const rate = config.foodSpawnRate * foodMul;
    let n = Math.floor(rate);
    if (rng() < rate - n) n++;
    for (let i = 0; i < n && this.food.length < config.foodCap; i++) this.spawnFood();

    // rebuild the spatial grids
    this.foodGrid.clear();
    this.preyGrid.clear();
    this.predGrid.clear();
    for (const f of this.food) this.foodGrid.add(f);
    this.predCount = 0;
    for (const o of this.organisms) {
      if (o.species === PREDATOR) {
        this.predGrid.add(o);
        this.predCount++;
      } else this.preyGrid.add(o);
    }

    const upkeepMul =
      (1 + config.difficulty * 0.6) *
      (this.tick < this.modifiers.upkeepUntil ? this.modifiers.upkeepMul : 1);

    for (const o of this.organisms) if (!o.dead) this.act(o, upkeepMul);
    this.reproduce();

    // cleanup: eaten food, kills, starvation, old age
    this.food = this.food.filter(uneaten);
    const survivors = this.organisms.filter(
      (o) => !o.dead && o.energy > 0 && o.age < derived.maxAge(o.genes)
    );
    this.deaths += this.organisms.length - survivors.length;
    this.organisms = survivors;
    this.tick++;
  }

  private act(o: Organism, upkeepMul: number) {
    const { config, rng } = this;
    const g = o.genes;
    const isPred = o.species === PREDATOR;
    const vr = derived.visionRadius(g);

    let foodTarget: Food | null = null;
    let preyTarget: Organism | null = null;

    // 1. decide where to go
    if (isPred) {
      preyTarget = o.energy < PRED_SATIATED ? this.preyGrid.nearest(o.x, o.y, vr, alive) : null;
      if (preyTarget) o.angle = Math.atan2(preyTarget.y - o.y, preyTarget.x - o.x);
      else o.angle += (rng() - 0.5) * 0.7;
    } else {
      const threat =
        this.predCount > 0 ? this.predGrid.nearest(o.x, o.y, 30 + g.vision * 50, alive) : null;
      if (threat) {
        o.angle = Math.atan2(o.y - threat.y, o.x - threat.x); // run away
      } else {
        foodTarget = this.foodGrid.nearest(o.x, o.y, vr, uneaten);
        if (foodTarget) o.angle = Math.atan2(foodTarget.y - o.y, foodTarget.x - o.x);
        else o.angle += (rng() - 0.5) * 0.7;
      }
    }

    // 2. move, bouncing off the walls
    const s = derived.pxPerTick(g) * (isPred ? PRED_SPEED : 1);
    o.x += Math.cos(o.angle) * s;
    o.y += Math.sin(o.angle) * s;
    if (o.x < 0) { o.x = 0; o.angle = Math.PI - o.angle; }
    else if (o.x > config.width) { o.x = config.width; o.angle = Math.PI - o.angle; }
    if (o.y < 0) { o.y = 0; o.angle = -o.angle; }
    else if (o.y > config.height) { o.y = config.height; o.angle = -o.angle; }

    // 3. eat
    if (foodTarget && !foodTarget.eaten) {
      if (Math.hypot(foodTarget.x - o.x, foodTarget.y - o.y) < EAT_RADIUS) {
        foodTarget.eaten = true;
        o.energy = Math.min(MAX_ENERGY, o.energy + derived.foodGain(g, config.foodEnergy));
      }
    }
    if (preyTarget && !preyTarget.dead) {
      if (Math.hypot(preyTarget.x - o.x, preyTarget.y - o.y) < KILL_RADIUS) {
        preyTarget.dead = true;
        this.kills++;
        o.energy = Math.min(MAX_ENERGY, o.energy + PRED_GAIN + preyTarget.energy * 0.5);
      }
    }

    // 4. hazard zones hurt
    for (const h of this.hazards) {
      if (Math.hypot(h.x - o.x, h.y - o.y) < h.r) o.energy -= config.hazardDamage;
    }

    // 5. pay upkeep and age
    o.energy -= derived.upkeep(g) * upkeepMul * (isPred ? PRED_UPKEEP : 1);
    o.age++;
  }

 
  private canBreed(o: Organism): boolean {
    return (
      !o.dead &&
      o.age >= MIN_BREED_AGE &&
      this.tick - o.lastBred >= BREED_COOLDOWN &&
      o.energy >= derived.breedEnergy(o.genes)
    );
  }

  private reproduce() {
    const { config } = this;
    const parents = this.organisms;
    let total = parents.length;
    let predTotal = this.predCount;
    const babies: Organism[] = [];

    for (let i = 0; i < parents.length; i++) {
      if (total >= config.maxPopulation) break;
      const a = parents[i];
      if (a.species === PREDATOR && predTotal >= config.maxPredators) continue;
      if (!this.canBreed(a)) continue;

      let mate: Organism | null = null;
      if (config.inheritance === 'crossover') {
        const grid = a.species === PREDATOR ? this.predGrid : this.preyGrid;
        mate = grid.nearest(a.x, a.y, MATE_RADIUS, (o) => o !== a && this.canBreed(o));
        if (!mate) continue; // crossover needs a partner nearby
      }

      babies.push(this.makeChild(a, mate));
      total++;
      if (a.species === PREDATOR) predTotal++;
    }

    for (const b of babies) this.organisms.push(b);
  }

  private makeChild(a: Organism, b: Organism | null): Organism {
    const { rng, config } = this;
    const genes = emptyGenome();

    for (const k of GENE_KEYS) {
      // inheritance: copy from one parent, or pick each gene from either parent
      let v = b === null || rng() < 0.5 ? a.genes[k] : b.genes[k];
      // mutation: small random change, kept inside 0..1
      if (rng() < config.mutationRate) {
        v = clamp01(v + (rng() * 2 - 1) * config.mutationSize);
        this.mutations++;
      }
      genes[k] = v;
    }

    // energy is conserved: the parent(s) hand part of their energy to the child
    let energy: number;
    if (b === null) {
      energy = a.energy / 2;
      a.energy -= energy;
    } else {
      const fromA = a.energy * 0.3;
      const fromB = b.energy * 0.3;
      a.energy -= fromA;
      b.energy -= fromB;
      energy = fromA + fromB;
      b.lastBred = this.tick;
    }
    a.lastBred = this.tick;
    this.births++;

    return {
      id: this.nextId++,
      x: Math.min(config.width, Math.max(0, a.x + (rng() - 0.5) * 16)),
      y: Math.min(config.height, Math.max(0, a.y + (rng() - 0.5) * 16)),
      angle: rng() * Math.PI * 2,
      energy,
      age: 0,
      generation: Math.max(a.generation, b ? b.generation : 0) + 1,
      lastBred: this.tick,
      species: a.species,
      dead: false,
      genes,
    };
  }

 
  stats(): Stats {
    const prey = this.organisms.filter((o) => o.species === PREY);
    const preds = this.organisms.filter((o) => o.species === PREDATOR);
    const mean = (list: Organism[], f: (o: Organism) => number) =>
      list.length === 0 ? 0 : list.reduce((s, o) => s + f(o), 0) / list.length;

    const avgGenes = emptyGenome();
    const avgGenesPredator = emptyGenome();
    let diversity = 0;
    for (const k of GENE_KEYS) {
      const m = mean(prey, (o) => o.genes[k]);
      avgGenes[k] = m;
      avgGenesPredator[k] = mean(preds, (o) => o.genes[k]);
      diversity += mean(prey, (o) => (o.genes[k] - m) ** 2);
    }
    diversity /= GENE_KEYS.length;

    return {
      tick: this.tick,
      population: this.organisms.length,
      prey: prey.length,
      predators: preds.length,
      births: this.births,
      deaths: this.deaths,
      kills: this.kills,
      mutations: this.mutations,
      foodCount: this.food.length,
      hazards: this.hazards.length,
      avgEnergy: mean(prey, (o) => o.energy),
      avgAge: mean(prey, (o) => o.age),
      avgGeneration: mean(prey, (o) => o.generation),
      maxGeneration: this.organisms.reduce((m, o) => Math.max(m, o.generation), 0),
      avgGenes,
      avgGenesPredator,
      diversity,
    };
  }

  historyPoint(): HistoryPoint {
    const s = this.stats();
    return {
      tick: s.tick,
      pop: s.population,
      prey: s.prey,
      predators: s.predators,
      food: s.foodCount,
      diversity: s.diversity,
      genes: s.avgGenes,
    };
  }

 
  /** packed arrays for the renderer (cheap to transfer from the worker) */
  render() {
    const orgs = new Float32Array(this.organisms.length * ORG_STRIDE);
    let i = 0;
    for (const o of this.organisms) {
      orgs[i++] = o.x;
      orgs[i++] = o.y;
      orgs[i++] = o.energy;
      orgs[i++] = o.species;
      orgs[i++] = o.generation;
      for (const k of GENE_KEYS) orgs[i++] = o.genes[k];
    }
    const food = new Float32Array(this.food.length * 2);
    this.food.forEach((f, j) => {
      food[j * 2] = f.x;
      food[j * 2 + 1] = f.y;
    });
    return { orgs, food, hazards: this.hazards.map((h) => ({ ...h })) };
  }

  serialize(): Snapshot {
    return {
      version: SIM_VERSION,
      config: clone(this.config),
      tick: this.tick,
      births: this.births,
      deaths: this.deaths,
      kills: this.kills,
      mutations: this.mutations,
      nextId: this.nextId,
      rngState: this.rng.getState(),
      organisms: this.organisms.map((o) => ({
        id: o.id,
        x: o.x,
        y: o.y,
        angle: o.angle,
        energy: o.energy,
        age: o.age,
        generation: o.generation,
        lastBred: o.lastBred,
        species: o.species,
        genes: { ...o.genes },
      })),
      food: this.food.map((f) => ({ x: f.x, y: f.y })),
      hazards: this.hazards.map((h) => ({ ...h })),
      modifiers: { ...this.modifiers },
      eventLog: this.eventLog.map((e) => ({ ...e })),
    };
  }
}
