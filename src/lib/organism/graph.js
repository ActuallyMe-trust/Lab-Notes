import { LIMITS } from "./config.js";

export const CONFIDENCE = ["confirmed", "inferred", "unresolved"];
export const EDGE_KINDS = [
  "import",
  "export-from",
  "dynamic-import",
  "require",
  "css-import",
  "asset",
  "worker",
  "link",
  "url",
];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max = 200) =>
  String(v == null ? "" : v)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, max);

export function validateDependencies(raw) {
  if (!isObj(raw) || !Array.isArray(raw.edges))
    return { ok: false, deps: null };
  const edges = [];
  for (const e of raw.edges.slice(0, LIMITS.maxEdges)) {
    if (!isObj(e) || typeof e.from !== "string") continue;
    if (e.to !== null && typeof e.to !== "string") continue;
    if (!CONFIDENCE.includes(e.confidence)) continue;
    edges.push({
      from: text(e.from, 400),
      to: e.to === null ? null : text(e.to, 400),
      kind: EDGE_KINDS.includes(e.kind) ? e.kind : "import",
      confidence: e.confidence,
      specifier: text(e.specifier, 200),
    });
  }
  const external = {};
  if (isObj(raw.external)) {
    for (const [file, list] of Object.entries(raw.external).slice(
      0,
      LIMITS.maxNodes,
    )) {
      if (Array.isArray(list))
        external[text(file, 400)] = list.slice(0, 200).map((s) => text(s, 120));
    }
  }
  const analyzed = Array.isArray(raw.analyzed)
    ? raw.analyzed.slice(0, LIMITS.maxNodes).map((p) => text(p, 400))
    : [];
  return {
    ok: true,
    deps: {
      buildId: text(raw.buildId, 60),
      analyzer: text(raw.analyzer, 40),
      edges,
      external,
      analyzed,
    },
  };
}

export function buildGraph(deps, existingPaths) {
  const out = new Map();
  const into = new Map();
  const unresolved = new Map();
  const confirmedAdj = new Map();
  const exists = existingPaths ? (p) => existingPaths.has(p) : () => true;

  for (const e of deps.edges) {
    if (!exists(e.from)) continue;
    if (e.to === null || !exists(e.to)) {
      if (!unresolved.has(e.from)) unresolved.set(e.from, []);
      unresolved.get(e.from).push(e);
      continue;
    }
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from).push(e);
    if (!into.has(e.to)) into.set(e.to, []);
    into.get(e.to).push(e);
    if (e.confidence === "confirmed") {
      if (!confirmedAdj.has(e.from)) confirmedAdj.set(e.from, new Set());
      confirmedAdj.get(e.from).add(e.to);
    }
  }
  return { out, into, unresolved, confirmedAdj, external: deps.external || {} };
}

export function findCycles(adjacency) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  let counter = 0;

  const nodes = new Set(adjacency.keys());
  for (const targets of adjacency.values())
    for (const t of targets) nodes.add(t);

  for (const start of [...nodes].sort()) {
    if (index.has(start)) continue;
    const work = [
      {
        v: start,
        it: [...(adjacency.get(start) || [])].sort()[Symbol.iterator](),
      },
    ];
    index.set(start, counter);
    low.set(start, counter);
    counter++;
    stack.push(start);
    onStack.add(start);

    while (work.length) {
      const frame = work[work.length - 1];
      const next = frame.it.next();
      if (!next.done) {
        const w = next.value;
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter);
          counter++;
          stack.push(w);
          onStack.add(w);
          work.push({
            v: w,
            it: [...(adjacency.get(w) || [])].sort()[Symbol.iterator](),
          });
        } else if (onStack.has(w)) {
          low.set(frame.v, Math.min(low.get(frame.v), index.get(w)));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1].v;
          low.set(parent, Math.min(low.get(parent), low.get(frame.v)));
        }
        if (low.get(frame.v) === index.get(frame.v)) {
          const group = [];
          let w;
          do {
            w = stack.pop();
            onStack.delete(w);
            group.push(w);
          } while (w !== frame.v);
          const selfLoop =
            group.length === 1 &&
            (adjacency.get(group[0]) || new Set()).has(group[0]);
          if (group.length > 1 || selfLoop) cycles.push(group.sort());
        }
      }
    }
  }
  return cycles.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export function computeMetrics(deps, analyzedPaths) {
  const paths = new Set(analyzedPaths || deps.analyzed || []);
  const g = buildGraph(deps, paths.size ? paths : null);

  let confirmed = 0;
  let inferred = 0;
  let unresolved = 0;
  for (const e of deps.edges) {
    if (e.confidence === "confirmed") confirmed++;
    else if (e.confidence === "inferred") inferred++;
    else unresolved++;
  }

  const inCount = new Map();
  for (const [to, list] of g.into) {
    const sources = new Set(
      list.filter((e) => e.from !== to).map((e) => e.from),
    );
    inCount.set(to, sources.size);
  }
  const hubs = [...inCount.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 8)
    .map(([path, usedBy]) => ({ path, usedBy }));

  const orphans = [];
  for (const p of [...paths].sort()) {
    const hasOut = (g.out.get(p) || []).length > 0;
    const hasIn = (g.into.get(p) || []).length > 0;
    if (!hasOut && !hasIn) orphans.push(p);
  }

  const externalPackages = new Set();
  for (const list of Object.values(g.external))
    for (const s of list) externalPackages.add(s);

  return {
    confirmed,
    inferred,
    unresolved,
    hubs,
    orphans,
    cycles: findCycles(g.confirmedAdj),
    externalPackages: [...externalPackages].sort(),
  };
}

export function neighborsOf(graph, path) {
  const uses = [];
  const usedBy = [];
  const seenUse = new Set();
  for (const e of graph.out.get(path) || []) {
    const key = `${e.to}|${e.confidence}`;
    if (!seenUse.has(key)) {
      seenUse.add(key);
      uses.push({ path: e.to, confidence: e.confidence, kind: e.kind });
    }
  }
  const seenBy = new Set();
  for (const e of graph.into.get(path) || []) {
    const key = `${e.from}|${e.confidence}`;
    if (!seenBy.has(key)) {
      seenBy.add(key);
      usedBy.push({ path: e.from, confidence: e.confidence, kind: e.kind });
    }
  }
  return {
    uses,
    usedBy,
    unresolved: graph.unresolved.get(path) || [],
    external: graph.external[path] || [],
  };
}
