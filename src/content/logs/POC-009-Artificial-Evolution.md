---
title: "POC-009: Artificial Evolution, What I'm Actually Testing"
status: experimenting
pubDate: 2026-11-29
tags: ["astro", "artificial-life", "simulation", "web-workers", "indexeddb", "experiment", "documentation"]
summary: "The purpose, goal, concept and honest limits of the artificial evolution experiment: can a static website host a living-looking ecosystem with no server?"
---

- **Date:** 2026-11-29
- **Project:** POC-009, Artificial Evolution Simulator
- **Concept, proposal and direction:** Stella Jane (@astrid.serenova)
- **Implementation:** Stella Jane (@astrid.serenova) from my proposal
- **Stack:** Astro, TypeScript, HTML5 Canvas, Web Workers, IndexedDB
- **Status:** experimenting (it is built and tested in pieces, but not yet proven on a real static host, see section 10)
- **Try it:** [open the simulation](/experiments/artificial-evolution/)

> Preface: this note is about the *idea* behind the experiment. The simulation is only the test subject. The thing being tested is the website.

---

## 1. Purpose

I wanted to find out what a static website can really do.

Most people picture a static site as pages of text and pictures. No database, no server running behind it, nothing that "computes" while you watch. This project is a deliberate attempt to push on that picture and see where it breaks.

The purpose is **not** to make a pretty animation, and it is not to prove that digital creatures are alive. The purpose is to treat the browser as a place where real computation happens, and to use an artificial ecosystem as a hard enough workload to find out whether that works.

---

## 2. The Central Question

> How far can a statically deployed website be pushed when the browser is treated as a computational environment, not just a document viewer?

Everything else in the project exists to answer that.

---

## 3. The Hypothesis

**Hypothesis:** A static Astro website, with no backend server, can host an interactive artificial life simulation that has:

1. autonomous agents that move, eat, and die on their own
2. inheritance and mutation, so traits change over generations
3. heavy computation that does not freeze the page
4. saved state that survives closing the tab
5. reproducible runs, so the same settings give the same result

If all five work on a real static host, the hypothesis holds. If any one fails, that failure is the finding, and it tells me exactly where the limits of a static site are.

What this hypothesis does **not** claim:

- That the organisms are alive.
- That this is a new kind of discovery in biology.
- That evolution "happening" in the simulation proves anything about real evolution. I wrote the rules, so the results mostly reflect my rules.

---

## 4. The Concept

### 4.1 Artificial life

Artificial life is a real field of computer science. The idea is to build small, simple rule-following agents and watch what group behavior comes out of them, without scripting that behavior in advance. Nobody tells an organism where to go. It only follows its own rules, and the pattern of the whole population is what we observe.

### 4.2 Agent-based modeling

Each organism is an independent agent with its own state: position, energy, age and genes. Each tick of the simulation, every agent does the same few things:

1. look around for food (or for prey, if it's a predator)
2. decide where to move
3. move
4. eat if it reached something
5. pay an energy cost just for being alive
6. age, and possibly die or reproduce

### 4.3 A genetic algorithm, but nobody is learning

Each organism carries a genome: six numbers between 0 and 1. When an organism reproduces, the child inherits those numbers, and some of them get a small random change (a mutation).

This is the same basic idea as a genetic algorithm, a classic technique in evolutionary computation. The key point is that **no organism ever learns or improves itself.** It has no brain. What changes is the *population*: organisms whose genes help them find food and survive long enough to reproduce leave more children, so those genes become more common over time.

That is natural selection in its simplest form: variation, inheritance, and differential survival.

### 4.4 Why it counts as AI-adjacent but is not machine learning

There is no neural network and no training. It is plain code with simple rules plus a seeded random number generator. It belongs to artificial life and evolutionary computation, which sit near AI, but it does not "think".

---

## 5. How the Simulation Works

### 5.1 The world

An 800 by 500 bounded rectangle. Food appears at random and has a fixed energy value. Organisms bounce off the walls. Optional poison zones (hazards) drain energy from anything inside them.

### 5.2 The genome

| Gene | What it does | What it costs |
|---|---|---|
| speed | moves faster, reaches food sooner | moving fast burns more energy |
| vision | sees food (and predators) from farther away | costs energy every tick |
| metabolism | faster pace of life, moves quicker | costs energy every tick |
| efficiency | gets more energy from each food | costs energy every tick |
| breed at | the energy needed before reproducing | breed early and children are weak, breed late and chances are missed |
| lifespan | can live longer before dying of old age | costs energy every tick |

The point of the costs is that no gene can simply evolve to "maximum" for free. Every advantage has to be paid for.

### 5.3 Life and death

An organism dies when its energy hits zero, when it reaches its maximum age, or when a predator catches it. An organism can reproduce once it is old enough, has enough energy, and is past its cooldown.

### 5.4 Reproduction and inheritance

There are two modes:

- **Asexual:** the parent splits its energy in half with a clone, and each gene may mutate.
- **Crossover:** two nearby parents each give part of their energy to a child, and each gene is picked from one parent or the other, then may mutate.

Energy is conserved. Children are never created from nothing. Their energy comes from their parents.

Mutation has two settings I can change: how often a gene mutates, and how big the change can be. Genes always stay between 0 and 1.

### 5.5 Predators, hazards and events

- **Predators** hunt prey. Prey run away from predators that get close.
- **A full predator stops hunting.** Without this rule my early tests had predators eat every last prey and then starve to extinction. Adding it let both populations coexist across several test seeds.
- **Hazards** are poison zones.
- **Events** are things I can trigger or schedule: famine, a food bloom, metabolic stress, new hazards, clearing hazards, adding predators.
- **Difficulty** raises everyone's energy cost.

### 5.6 Reproducibility

The random numbers come from a seeded generator, not from `Math.random()`. Same seed plus same settings should give the same run. A saved snapshot also stores exactly where the random sequence was, so a restored simulation continues as if it had never stopped.

---

## 6. The Architecture (and Why It Proves the Point)

```
src/
  pages/experiments/artificial-evolution/
    index.astro          the page layout only
  lib/evolution/
    engine.ts            the simulation: world, organisms, genes, predators
    random.ts            seeded random numbers
    protocol.ts          messages between the page and the worker
    validate.ts          checks settings and imported files
    presets.ts           ready-made experiments
    persistence.ts       saving to the browser (IndexedDB)
    app.ts               the page controller: controls, graphs, buttons
  workers/
    evolution.worker.ts  runs the simulation in the background
  styles/
    evolution.css        styles for this page only
  content/logs/
    artificial-evolution.md   this note
```

How the pieces map to the five things the hypothesis needs:

| Requirement | What provides it |
|---|---|
| autonomous agents | `engine.ts` |
| inheritance and mutation | genes and `makeChild` in `engine.ts` |
| heavy work without freezing | the Web Worker plus a spatial grid so organisms only look at nearby food |
| saved state | snapshots stored in IndexedDB by `persistence.ts` |
| reproducible runs | seeded random numbers, plus exact snapshot restore |

The simulation exists only while the browser runs it. There is no server doing any of it.

---

## 7. The Experiments

The simulation is a tool. These are the questions I can actually ask with it. Each one is designed so I can run it twice with the same seed and compare the two runs.

| Experiment | Question | How to run it |
|---|---|---|
| A: resource scarcity | Does limited food change which genes survive? | run "abundance" and "scarcity", compare the gene graphs |
| B: mutation rate | How does mutation affect diversity and stability? | run "low mutation" and "high mutation", compare the diversity number |
| C: environmental change | How does a stable population react to a sudden shock? | run "famine at tick 3000" and watch recovery or extinction |
| D: reproductive strategy | Do early breeders and late breeders end up different? | run "early breeders" and "late breeders" |
| E: predator and prey | Can two populations rise and fall together? | run "predator and prey" |

To compare two runs: run one, press save, run the other, then pick the saved run under "compare with" to overlay its population line.

---

## 8. What Counts as Proof

The goal is not "the creatures are visible and moving". The proposal sets the bar higher:

- [ ] the simulation loads from the deployed static site
- [ ] organisms move, eat, and die on their own
- [ ] offspring inherit genes and mutations can be measured
- [ ] population statistics add up correctly
- [ ] the simulation runs in a Web Worker
- [ ] runs can be saved and restored
- [ ] the same seed reproduces the same run
- [ ] at least three experiments are completed and documented
- [ ] results can be exported

The population accounting check is a simple one: population now equals population before, plus births, minus deaths. If those numbers ever disagree, the simulation has a bug.

---

## 9. What I Learned While Building It

- **Outcomes depend on the rules.** Predators wiped out all the prey until I added the "full predators stop hunting" rule. That is a lesson about modeling, not about biology.
- **Every advantage needs a cost.** Without costs, genes just drift to their maximum.
- **A static site can be more than text.** Workers, canvas drawing and browser storage are all available with no server.
- **Reproducibility is a design decision.** It only works if every random choice comes from the seeded generator.
- **Clean separation helps.** The engine knows nothing about the page, which is why it could be tested on its own.

---

## 10. What Has Been Tested, and What Has Not

Honesty section.

**Tested so far (outside the browser, in a test harness):**

- the same seed gives an identical result
- a saved snapshot restores and continues identically
- population accounting adds up
- imported files with bad data are rejected
- predators and prey coexisted across several test seeds after tuning

**Not tested yet:**

- the drawing and controls in a real browser
- IndexedDB saving in a real browser
- the production build with the worker bundled
- running on an actual static host
- whether different browsers give identical results for the same seed

Until the second list is done, "this works on a static site" is a prediction, not a result.

---

## 11. Known Limitations

- This is a simulation of rules, not biology. Nothing in it is alive.
- The results depend on the numbers I chose for costs and benefits.
- Browser resources are limited. Large populations will slow down weaker devices.
- Each visitor runs their own private simulation. There is no shared world.
- Identical seeds can still differ between browsers if math functions round slightly differently. This needs checking.
- A saved snapshot only works with the same simulation version.

---

## 12. Next Steps

- [ ] Run the production build and open it from a plain file server
- [ ] Deploy to a static host and repeat the checks there
- [ ] Complete experiments A, B and D with several seeds each
- [ ] Add a short fingerprint of the world state to compare browsers
- [ ] Record the real findings here, including the ones that disagree with my guesses

---

## 13. Credits

- **Project concept, proposal and direction:** Stella Jane (@astrid.serenova)
- **Implementation:** written by Stella Jane (@astrid.serenova), working from the POC-009 proposal
- **Site:** the Lab Notes Astro site documented in the first entry

---

*End of document. No evolutionary outcome is assumed in advance. The result will come from the runs.*
