// Experiment presets. Picking one fills in the controls and resets the run.
// Same preset + same seed = same result, so runs can be compared fairly.
// To compare A (abundant) against A (scarce): run one, save it, run the other,
// then pick the saved run in "compare" to overlay its population line.

import type { Config } from './engine';

export interface Preset {
  id: string;
  label: string;
  note: string;
  config: Partial<Config>;
}

export const PRESETS: Preset[] = [
  {
    id: 'default',
    label: 'default · balanced',
    note: 'Prey only, moderate food. A good first run.',
    config: {},
  },
  {
    id: 'a-abundant',
    label: 'A · resource abundance',
    note: 'Experiment A. Lots of food. Compare with scarcity.',
    config: { foodSpawnRate: 1.2, foodCap: 250 },
  },
  {
    id: 'a-scarce',
    label: 'A · resource scarcity',
    note: 'Experiment A. Little food. Which genes survive?',
    config: { foodSpawnRate: 0.3 },
  },
  {
    id: 'b-low',
    label: 'B · low mutation',
    note: 'Experiment B. Rare mutations: slow change, low diversity.',
    config: { mutationRate: 0.02, mutationSize: 0.05 },
  },
  {
    id: 'b-high',
    label: 'B · high mutation',
    note: 'Experiment B. Frequent big mutations: more diversity, more noise.',
    config: { mutationRate: 0.5, mutationSize: 0.15 },
  },
  {
    id: 'c-famine',
    label: 'C · famine at tick 3000',
    note: 'Experiment C. Stable population, then food collapses. Recovery or extinction?',
    config: { schedule: [{ tick: 3000, kind: 'famine' }] },
  },
  {
    id: 'c-stress',
    label: 'C · metabolic stress at tick 3000',
    note: 'Experiment C. Everyone burns 50% more energy for 500 ticks.',
    config: { schedule: [{ tick: 3000, kind: 'stress' }] },
  },
  {
    id: 'd-low-breed',
    label: 'D · early breeders',
    note: 'Experiment D. Founders reproduce at low energy.',
    config: { founder: { reproduction: [0, 0.25] } },
  },
  {
    id: 'd-high-breed',
    label: 'D · late breeders',
    note: 'Experiment D. Founders wait until they have lots of energy.',
    config: { founder: { reproduction: [0.75, 1] } },
  },
  {
    id: 'e-predator-prey',
    label: 'E · predator and prey',
    note: 'Experiment E. 8 predators hunt the prey. Watch both populations.',
    config: { predators: 8, foodSpawnRate: 0.9 },
  },
  {
    id: 'hazards',
    label: 'hazard zones',
    note: 'Four poison zones. Red circles drain energy.',
    config: { hazardCount: 4 },
  },
  {
    id: 'crossover',
    label: 'crossover inheritance',
    note: 'Two-parent reproduction. Parents must meet, so growth is slower.',
    config: { inheritance: 'crossover', foodSpawnRate: 0.9 },
  },
  {
    id: 'hard',
    label: 'hard mode',
    note: 'Maximum difficulty with predators and hazards. Expect extinctions.',
    config: { difficulty: 0.6, predators: 8, hazardCount: 3, foodSpawnRate: 1.0 },
  },
];
