

import {
  loadManifest,
  loadHistoryIndex,
  loadBuild,
  fetchJson,
  indexNodes,
  subtreeStats,
  ancestorsOf,
  parentPathOf,
} from "./manifest.js";
import { compareManifests, describeChanges } from "./comparison.js";
import {
  validateDependencies,
  buildGraph,
  computeMetrics,
  neighborsOf,
} from "./graph.js";
import {
  autoExpand,
  allDirectoryPaths,
  matchNodes,
  fitView,
} from "./tree-layout.js";
import { LayoutClient } from "./layout-client.js";
import { Slime, GRID_W, GRID_H } from "./creature.js";
import { Transformation } from "./transformation.js";
import { PanZoom } from "./panzoom.js";
import { TreeRenderer } from "./tree-renderer.js";
import { Inspector } from "./inspector.js";
import { DATA_DIR } from "./config.js";
import { clamp } from "./random.js";

const $ = (id) => document.getElementById(id);


const stage = $("organism-stage");
const canvas = $("organism-canvas");
const svg = $("anatomy-svg");
if (!stage || !canvas || !svg)
  throw new Error("organism: the page is missing its stage");

const params = new URLSearchParams(location.search);
const DEBUG = params.has("debug");
const SPEED = Number(params.get("speed")) > 0 ? Number(params.get("speed")) : 1;
const BASE = (
  ((import.meta.env && import.meta.env.BASE_URL) || "/") + "/"
).replace(/\/+$/, "/");
const DATA = `${BASE}${DATA_DIR}/`;

const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");
const coarseQuery = matchMedia("(pointer: coarse)");
const narrowQuery = matchMedia("(max-width: 800px)");
const reduced = () => reducedQuery.matches;

const ctx = canvas.getContext("2d");
const message = $("organism-message");
const hint = $("organism-hint");
const summaryEl = $("organism-summary");
const sbEl = $("organism-sb");
const tooltip = $("organism-tooltip");

const el = {
  controls: $("organism-controls"),
  reveal: $("ctl-reveal"),
  expandAll: $("ctl-expand"),
  collapseAll: $("ctl-collapse-all"),
  reset: $("ctl-reset"),
  fit: $("ctl-fit"),
  zoomIn: $("ctl-zoom-in"),
  zoomOut: $("ctl-zoom-out"),
  search: $("ctl-search"),
  searchCount: $("ctl-search-count"),
  mode: $("ctl-mode"),
  filter: $("ctl-filter"),
  changes: $("ctl-changes"),
  base: $("ctl-base"),
  legendBtn: $("ctl-legend"),
  legend: $("organism-legend"),
};

const S = {
  manifest: null,
  index: null,
  prev: null,
  compare: null,
  deps: null,
  graph: null,
  metrics: null,
  history: [],
  baseKey: "previous",
  expanded: new Set(),
  selected: null,
  matches: null,
  matchList: [],
  matchCursor: -1,
  mode: "structure",
  filter: "all",
  showChanges: true,
  layout: null,
  layoutToken: 0,
  revealing: false,
  loadError: null,
  loading: true,
  fromKeyboard: false,
  w: 800,
  h: 600,
  dpr: 1,
  cs: 6,
};

const slime = new Slime({ seed: 11, reducedMotion: reduced() });
const layoutClient = new LayoutClient({
  mode:
    params.get("worker") === "1"
      ? "worker"
      : params.get("worker") === "0"
        ? "inline"
        : "auto",
});
if (params.has("threshold"))
  layoutClient.threshold = Number(params.get("threshold"));


function parseColor(str) {
  const s = String(str || "").trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split("").map((c) => parseInt(c + c, 16));
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [255, 143, 192];
}

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const get = (n) => parseColor(cs.getPropertyValue(n));
  return {
    p1: get("--p1"),
    p2: get("--p2"),
    p3: get("--p3"),
    strong: get("--strong"),
    bg: get("--bg"),
  };
}
let palette = readPalette();
new MutationObserver(() => {
  palette = readPalette();
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-mode", "data-accent"],
});


function homeView() {
  return { x: S.w / 2, y: S.h / 2 - Math.min(24, S.h * 0.04), k: 1 };
}

function resize() {
  const r = stage.getBoundingClientRect();
  S.w = Math.max(200, Math.round(r.width));
  S.h = Math.max(200, Math.round(r.height));
  S.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(S.w * S.dpr);
  canvas.height = Math.round(S.h * S.dpr);
  canvas.style.width = `${S.w}px`;
  canvas.style.height = `${S.h}px`;
  svg.setAttribute("width", S.w);
  svg.setAttribute("height", S.h);
  svg.setAttribute("viewBox", `0 0 ${S.w} ${S.h}`);
  S.cs = clamp(Math.floor(Math.min(S.w * 0.78, S.h * 0.6) / GRID_W), 3, 9);
  T.cs = S.cs;
  if (T.state === "DORMANT") {
    T.setHome(homeView());
    T.view = homeView();
    renderer.setView(T.view);
  }
}


const renderer = new TreeRenderer(svg, {
  onActivate: (path) => activateNode(path),
  onHover: (path, e) => hoverNode(path, e),
  onKey: (path, e) => nodeKey(path, e),
  onBackground: () => {},
});

const inspector = new Inspector($("inspector"), {
  onJump: (path) => jumpTo(path),
  onClose: () => deselect(),
});

const panzoom = new PanZoom(stage, {
  enabled: () => T.state === "ANATOMICAL",
  reducedMotion: reduced,
  onChange: (view) => {
    T.view = view;
    renderer.setView(view);
  },
});

const T = new Transformation({
  slime,
  cellSize: S.cs,
  speed: SPEED,
  reducedMotion: reduced(),
  coarse: coarseQuery.matches,
  hooks: {
    onState: (next, prev) => stateChanged(next, prev),
    onView: (view) => {
      renderer.setView(view);
      panzoom.set(view, true);
    },
    onExpanding: () => {
      svg.hidden = false;
      renderer.render(S.layout, renderState(), reduced() ? "none" : "reveal");
      renderer.reveal();
    },
    onAnatomical: () => {
      renderer.clearMotion();
      svg.classList.toggle("no-motion", reduced());
      if (S.fromKeyboard) {
        const root = renderer.nodeEls.get("");
        if (root) root.focus({ preventScroll: true });
      }
    },
    onCollapsing: () => {
      renderer.retract();
      inspector.hide();
      tooltip.hidden = true;
    },
    onDormant: () => {
      svg.hidden = true;
      renderer.clearMotion();
      S.selected = null;
      S.revealing = false;
      setHint();
      if (S.fromKeyboard) canvas.focus({ preventScroll: true });
    },
  },
});


function say(text, kind) {
  message.textContent = text || "";
  message.hidden = !text;
  message.dataset.kind = kind || "";
}

function setHint() {
  if (S.loadError) {
    hint.textContent =
      "it does not look well. its anatomy could not be loaded.";
    return;
  }
  if (S.loading) {
    hint.textContent = "waking up…";
    return;
  }
  const n = slime.pokes.length;
  const tap = coarseQuery.matches ? "tap" : "poke";
  const lines = [
    `${tap} it. keep ${tap === "tap" ? "tapping" : "poking"}.`,
    "hehe. again?",
    "hm.",
    "okay okay, that is enough.",
    "no really…",
  ];
  hint.textContent = lines[Math.min(n, lines.length - 1)];
}

function stateLabel(s) {
  return {
    DORMANT: "resting",
    ACTIVATING: "waking",
    DEFORMING: "deforming",
    DISINTEGRATING: "breaking apart",
    EXPANDING: "growing",
    ANATOMICAL: "anatomy",
    COLLAPSING: "collapsing",
  }[s];
}

function stateChanged(next) {
  stage.dataset.state = next;
  document.body.dataset.organismState = next;
  if (sbEl) sbEl.textContent = `♡ organism · ${stateLabel(next)}`;
  const revealed =
    next === "ANATOMICAL" || next === "COLLAPSING" || next === "EXPANDING";
  el.controls.classList.toggle("revealed", next === "ANATOMICAL");
  hint.hidden = next !== "DORMANT";
  canvas.setAttribute("tabindex", next === "DORMANT" ? "0" : "-1");
  el.reveal.hidden = next !== "DORMANT";
  stage.classList.toggle("is-revealed", revealed);
  updateControls();
}

function updateSummary() {
  if (!S.manifest) {
    summaryEl.textContent = "";
    return;
  }
  const m = S.manifest;
  const bits = [
    `${m.buildId}`,
    `${m.totals.files} files, ${m.totals.directories} folders`,
  ];
  if (S.compare && S.prev) {
    bits.push(`${describeChanges(S.compare.summary)} since ${S.prev.buildId}`);
  } else {
    bits.push("first recorded build");
  }
  summaryEl.textContent = bits.join(" · ");
}

function updateControls() {
  const live = T.state === "ANATOMICAL";
  for (const b of [
    el.expandAll,
    el.collapseAll,
    el.reset,
    el.fit,
    el.zoomIn,
    el.zoomOut,
    el.search,
    el.filter,
    el.legendBtn,
  ])
    b.disabled = !live;
  el.mode.disabled = !live || !S.graph;
  el.mode.title = S.graph
    ? "switch between structural anatomy and dependency anatomy"
    : "no dependency data was generated for this build";
  el.changes.disabled = !live || !S.compare;
  el.base.disabled = !live || el.base.options.length < 2;
  el.mode.textContent = S.mode === "structure" ? "structure" : "dependencies";
  el.mode.setAttribute(
    "aria-pressed",
    S.mode === "dependencies" ? "true" : "false",
  );
}


async function loadAll() {
  S.loading = true;
  setHint();
  const settled = await Promise.allSettled([
    loadManifest(`${DATA}current.json`),
    loadManifest(`${DATA}previous.json`),
    fetchJson(`${DATA}dependencies.json`),
    loadHistoryIndex(DATA),
  ]);
  const [cur, prev, deps, hist] = settled;

  if (cur.status === "rejected") {
    S.loadError = cur.reason;
    S.loading = false;
    slime.worried = true;
    const code = cur.reason && cur.reason.code;
    const detail =
      code === "http"
        ? "The architecture manifest was not found. Run  npm run architecture  and reload the page."
        : code === "parse"
          ? "The architecture manifest is damaged or is not JSON. Run  npm run architecture  again."
          : code === "newer-schema"
            ? "The manifest was made by a newer scanner than this page understands."
            : `The architecture manifest could not be loaded. ${cur.reason && cur.reason.message ? cur.reason.message : ""}`;
    say(detail, "error");
    setHint();
    updateControls();
    return;
  }

  S.manifest = cur.value;
  S.index = indexNodes(S.manifest.root);
  layoutClient.setManifest(S.manifest.root, S.index);
  S.expanded = autoExpand(S.manifest.root, narrowQuery.matches ? 60 : 140);

  if (prev.status === "fulfilled") {
    S.prev = prev.value;
    S.compare = compareManifests(S.prev, S.manifest);
    S.showChanges = S.compare.hasChanges;
  }

  if (deps.status === "fulfilled") {
    const v = validateDependencies(deps.value);
    if (v.ok) {
      S.deps = v.deps;
      S.graph = buildGraph(v.deps, new Set(S.index.keys()));
      S.metrics = computeMetrics(
        v.deps,
        v.deps.analyzed.filter((p) => S.index.has(p)),
      );
    }
  }

  if (hist.status === "fulfilled") S.history = hist.value;
  fillBaseSelect();

  S.loading = false;
  el.changes.checked = S.showChanges;
  updateSummary();
  setHint();
  updateControls();
  say("", "");
  if (DEBUG)
    console.info(
      "organism: manifest ready",
      S.manifest.buildId,
      S.manifest.totals,
    );
}

function fillBaseSelect() {
  el.base.textContent = "";
  const add = (value, text) => {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    el.base.appendChild(o);
  };
  if (S.prev) add("previous", `previous build (${S.prev.buildId.slice(0, 9)})`);
  const currentSeq = S.manifest ? S.manifest.seq : 0;
  for (const b of S.history) {
    if (b.seq >= currentSeq) continue;
    if (S.prev && b.seq === S.prev.seq) continue;
    add(b.file, `${b.buildId.slice(0, 9)} · ${b.generatedAt.slice(0, 10)}`);
  }
  el.base.value = "previous";
}


function ghostsByParent() {
  const map = new Map();
  if (!S.showChanges || !S.compare) return map;
  for (const g of S.compare.ghosts) {
    if (!map.has(g.parentPath)) map.set(g.parentPath, []);
    map.get(g.parentPath).push(g);
  }
  return map;
}

function layoutOptions() {
  const forceOpen = new Set();
  if (S.matches && S.matches.size)
    for (const p of S.matches) for (const a of ancestorsOf(p)) forceOpen.add(a);
  if (S.mode === "dependencies" && S.graph) {
    const touch = (p) => {
      if (S.index.has(p)) for (const a of ancestorsOf(p)) forceOpen.add(a);
    };
    for (const [from, list] of S.graph.out) {
      touch(from);
      for (const e of list) touch(e.to);
    }
  }
  return {
    expanded: S.expanded,
    forceOpen,
    ghosts: ghostsByParent(),
    filter: S.filter,
  };
}

function renderState() {
  return {
    changes: S.showChanges && S.compare ? S.compare.status : null,
    mode: S.mode,
    graph: S.graph,
    metrics: S.metrics,
    selectedPath: S.selected,
    matches: S.matches,
  };
}

function insets() {
  const panel = inspector.isOpen && !narrowQuery.matches ? 340 : 0;
  return {
    top: 58,
    bottom: narrowQuery.matches ? 150 : 92,
    right: panel,
    left: 0,
  };
}

function computeFit(layout) {
  return fitView(layout.bounds, S.w, S.h, insets(), { maxK: 1.2, padding: 40 });
}

async function relayout({ animate = "incremental", refit = false } = {}) {
  const token = ++S.layoutToken;
  let layout;
  try {
    layout = await layoutClient.layout(layoutOptions());
  } catch (e) {
    say(`Could not lay out the anatomy: ${e.message}`, "error");
    return null;
  }
  if (token !== S.layoutToken) return null; 
  S.layout = layout;
  T.setLayout(layout);
  if (T.state === "ANATOMICAL") {
    renderer.render(layout, renderState(), reduced() ? "none" : animate);
    if (refit) panzoom.animateTo(computeFit(layout), 600);
  }
  return layout;
}


async function reveal(fromKeyboard = false) {
  if (S.revealing || T.state !== "DORMANT") return;
  if (S.loading) {
    say("Still waking up. Try again in a moment.", "info");
    slime.poke(0.6);
    return;
  }
  if (S.loadError || !S.manifest) {
    slime.worried = true;
    slime.poke(0.6);
    return;
  }
  S.revealing = true;
  S.fromKeyboard = fromKeyboard;
  S.matches = null;
  const layout = await relayout({ animate: "reveal" });
  if (!layout || T.state !== "DORMANT") {
    S.revealing = false;
    return;
  }
  T.activate({
    layout,
    fitView: computeFit(layout),
    homeView: homeView(),
    palette,
  });
}

function collapse() {
  const r = T.collapse({ layout: S.layout });
  if (r === "queued")
    say("It will fold back as soon as it has finished growing.", "info");
}


function nodeInfo(path) {
  const ghost =
    S.layout && S.layout.byPath.get(path) && S.layout.byPath.get(path).ghost
      ? S.layout.byPath.get(path).node
      : null;
  const node = ghost || S.index.get(path);
  if (!node) return null;
  const entry = S.compare ? S.compare.status.get(path) : null;
  const info = {
    path,
    node,
    ghost: !!ghost,
    status: entry ? entry.status : null,
    from: entry ? entry.from : null,
    buildId: S.manifest.buildId,
    stats: node.type === "directory" && !ghost ? subtreeStats(node) : null,
    deps: null,
    flags: null,
  };
  if (S.graph && node.type === "file" && !ghost) {
    info.deps = neighborsOf(S.graph, path);
    const m = S.metrics;
    if (m) {
      const hub = m.hubs.find((h) => h.path === path);
      info.flags = {
        hub: !!hub,
        hubCount: hub ? hub.usedBy : 0,
        orphan: m.orphans.includes(path),
        cycle: m.cycles.some((c) => c.includes(path)),
      };
    }
  }
  return info;
}

function select(path) {
  S.selected = path;
  renderer.setSelected(path);
  const info = nodeInfo(path);
  if (info) {
    const wasOpen = inspector.isOpen;
    inspector.show(info);
    stage.classList.add("inspecting");
    if (!wasOpen && !narrowQuery.matches && T.state === "ANATOMICAL") {
      panzoom.animateTo(computeFit(S.layout), 500);
    }
  }
  if (S.mode === "dependencies" && S.graph) {
    const set = new Set([path]);
    for (const e of S.graph.out.get(path) || []) set.add(e.to);
    for (const e of S.graph.into.get(path) || []) set.add(e.from);
    renderer.highlight(set);
  }
}

function deselect() {
  S.selected = null;
  renderer.setSelected(null);
  renderer.highlight(null);
  inspector.hide();
  stage.classList.remove("inspecting");
  if (T.state === "ANATOMICAL") panzoom.animateTo(computeFit(S.layout), 500);
}

async function toggleExpand(path, forceOpen) {
  const open = S.expanded.has(path);
  if (forceOpen === true && open) return;
  if (open) S.expanded.delete(path);
  else S.expanded.add(path);
  await relayout({ animate: "incremental" });
}

async function activateNode(path) {
  if (T.state !== "ANATOMICAL") return;
  const d = S.layout.byPath.get(path);
  if (!d) return;
  const isDir = d.node.type === "directory" && !d.ghost;
  if (isDir && path !== "") {
    const alreadySelected = S.selected === path;
    select(path);
    if (d.collapsed) await toggleExpand(path, true);
    else if (alreadySelected) await toggleExpand(path);
    renderer.focusNode(path);
  } else {
    select(path);
  }
}

async function jumpTo(path) {
  if (T.state !== "ANATOMICAL") return;
  if (
    path !== "" &&
    !S.index.has(path) &&
    !(S.layout.byPath.get(path) || {}).ghost
  )
    return;
  let d = S.layout.byPath.get(path);
  if (!d) {
    for (const a of ancestorsOf(path)) if (a !== "") S.expanded.add(a);
    await relayout({ animate: "incremental" });
    d = S.layout && S.layout.byPath.get(path);
  }
  if (!d) return;
  select(path);
  const k = Math.max(T.view.k, 0.9);
  const free = insets();
  panzoom.animateTo(
    {
      k,
      x: (S.w - free.right) / 2 - d.x * k,
      y: (S.h + free.top - free.bottom) / 2 - d.y * k,
    },
    520,
  );
  renderer.focusNode(path);
}

function hoverNode(path, e) {
  if (!path) {
    tooltip.hidden = true;
    if (S.mode === "dependencies" && S.selected === null)
      renderer.highlight(null);
    return;
  }
  const d = S.layout && S.layout.byPath.get(path);
  if (!d) return;
  tooltip.textContent =
    path === "" ? `${S.manifest.projectName} (project root)` : path;
  const x = d.x * T.view.k + T.view.x;
  const y = d.y * T.view.k + T.view.y;
  tooltip.style.left = `${clamp(x, 12, S.w - 12)}px`;
  tooltip.style.top = `${clamp(y - (d.r + 16) * T.view.k, 8, S.h - 8)}px`;
  tooltip.hidden = false;
  if (S.mode === "dependencies" && S.graph && S.selected === null) {
    const set = new Set([path]);
    for (const ed of S.graph.out.get(path) || []) set.add(ed.to);
    for (const ed of S.graph.into.get(path) || []) set.add(ed.from);
    renderer.highlight(set);
  }
}

function nodeKey(path, e) {
  const d = S.layout.byPath.get(path);
  if (!d) return;
  const isDir = d.node.type === "directory" && !d.ghost;
  const focus = (target) => target && renderer.focusNode(target.path);
  switch (e.key) {
    case "Enter":
    case " ":
      e.preventDefault();
      activateNode(path);
      break;
    case "ArrowRight":
      e.preventDefault();
      if (isDir && d.collapsed)
        toggleExpand(path, true).then(() => renderer.focusNode(path));
      else if (d.children.length) focus(d.children[0]);
      break;
    case "ArrowLeft":
      e.preventDefault();
      if (isDir && !d.collapsed && path !== "")
        toggleExpand(path).then(() => renderer.focusNode(path));
      else focus(d.parent);
      break;
    case "ArrowDown":
    case "ArrowUp": {
      e.preventDefault();
      if (!d.parent) break;
      const sib = d.parent.children;
      const i = sib.indexOf(d) + (e.key === "ArrowDown" ? 1 : -1);
      focus(sib[(i + sib.length) % sib.length]);
      break;
    }
  }
}


async function setMode(mode) {
  if (mode === "dependencies" && !S.graph) return;
  S.mode = mode;
  svg.dataset.mode = mode;
  renderer.highlight(null);
  updateControls();
  el.legend.dataset.mode = mode;
  await relayout({ animate: "incremental", refit: true });
  if (S.selected) select(S.selected);
}

el.reveal.addEventListener("click", () => reveal(true));
el.reset.addEventListener("click", collapse);
el.fit.addEventListener(
  "click",
  () => S.layout && panzoom.animateTo(computeFit(S.layout), 500),
);
el.zoomIn.addEventListener("click", () => panzoom.zoomCenter(1.3));
el.zoomOut.addEventListener("click", () => panzoom.zoomCenter(1 / 1.3));
el.expandAll.addEventListener("click", async () => {
  S.expanded = allDirectoryPaths(S.manifest.root);
  await relayout({ animate: "incremental", refit: true });
});
el.collapseAll.addEventListener("click", async () => {
  S.expanded = new Set();
  await relayout({ animate: "none", refit: true });
});
el.mode.addEventListener("click", () =>
  setMode(S.mode === "structure" ? "dependencies" : "structure"),
);
el.filter.addEventListener("change", async () => {
  S.filter = el.filter.value;
  await relayout({ animate: "none", refit: true });
});
el.changes.addEventListener("change", async () => {
  S.showChanges = el.changes.checked;
  await relayout({ animate: "none" });
});
el.legendBtn.addEventListener("click", () => {
  const open = el.legend.hidden;
  el.legend.hidden = !open;
  el.legendBtn.setAttribute("aria-expanded", open ? "true" : "false");
});

el.base.addEventListener("change", async () => {
  const key = el.base.value;
  const previousKey = S.baseKey;
  try {
    let base;
    if (key === "previous") {
      base = await loadManifest(`${DATA}previous.json`);
    } else {
      const entry = S.history.find((b) => b.file === key);
      base = await loadBuild(DATA, entry);
    }
    S.prev = base;
    S.compare = compareManifests(base, S.manifest);
    S.baseKey = key;
    updateSummary();
    say("", "");
    await relayout({ animate: "none" });
  } catch (e) {
    el.base.value = previousKey;
    say(`That build could not be loaded: ${e.message}`, "error");
  }
});

let searchTimer = 0;
function runSearch() {
  const q = el.search.value.trim();
  if (!q) {
    clearSearch();
    return;
  }
  S.matchList = matchNodes(S.manifest.root, q);
  S.matches = new Set(S.matchList);
  S.matchCursor = -1;
  el.searchCount.textContent =
    S.matchList.length === 0
      ? "no matches"
      : `${S.matchList.length} match${S.matchList.length === 1 ? "" : "es"}`;
  relayout({ animate: "none" }).then(() => {
    if (S.matchList.length && S.layout) {
      renderer.setMatches(S.matches);
      panzoom.animateTo(computeFit(S.layout), 500);
    }
  });
}
function clearSearch() {
  el.search.value = "";
  el.searchCount.textContent = "";
  if (S.matches) {
    S.matches = null;
    S.matchList = [];
    renderer.setMatches(null);
    relayout({ animate: "none" });
  }
}
el.search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 140);
});
el.search.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && S.matchList.length) {
    e.preventDefault();
    S.matchCursor =
      (S.matchCursor + (e.shiftKey ? -1 : 1) + S.matchList.length) %
      S.matchList.length;
    jumpTo(S.matchList[S.matchCursor]);
  } else if (e.key === "Escape") {
    e.stopPropagation();
    clearSearch();
    el.search.blur();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented) return;
  const typing = e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  if (e.key === "Escape") {
    if (T.state === "ANATOMICAL") {
      if (S.matches) clearSearch();
      else if (S.selected !== null) deselect();
      else collapse();
    } else if (T.machine.busy) {
      collapse();
    }
    return;
  }
  if (typing) return;
  if (T.state === "ANATOMICAL") {
    if (e.key === "/") {
      e.preventDefault();
      el.search.focus();
    } else if (e.key === "+" || e.key === "=") panzoom.zoomCenter(1.3);
    else if (e.key === "-" || e.key === "_") panzoom.zoomCenter(1 / 1.3);
    else if (e.key === "0")
      S.layout && panzoom.animateTo(computeFit(S.layout), 500);
  }
});


const pointer = {
  inside: false,
  down: false,
  downAt: 0,
  id: null,
  moved: 0,
  sx: 0,
  sy: 0,
};

function slimeScreen() {
  const c = slime.center();
  return { x: T.view.x, y: T.view.y, rx: slime.hitRadius() * S.cs };
}

function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function overSlime(p) {
  if (T.state !== "DORMANT") return false;
  const s = slimeScreen();
  const dx = (p.x - s.x) / s.rx;
  const dy = (p.y - s.y - S.cs * 3) / (s.rx * 0.9);
  return dx * dx + dy * dy <= 1;
}

canvas.addEventListener("pointermove", (e) => {
  if (T.state !== "DORMANT") return;
  const p = canvasPoint(e);
  const s = slimeScreen();
  const inside = overSlime(p);
  pointer.inside = inside;
  canvas.style.cursor = inside ? "pointer" : "default";
  slime.setPointer(
    (p.x - s.x) / (s.rx * 0.85),
    (p.y - s.y) / (s.rx * 0.85),
    true,
  );
  if (pointer.down)
    pointer.moved = Math.max(
      pointer.moved,
      Math.hypot(p.x - pointer.sx, p.y - pointer.sy),
    );
});

canvas.addEventListener("pointerleave", () => {
  pointer.inside = false;
  if (!pointer.down) slime.setPointer(0, 0, false);
});

canvas.addEventListener("pointerdown", (e) => {
  if (T.state !== "DORMANT") return;
  const p = canvasPoint(e);
  if (!overSlime(p)) return;
  e.preventDefault();
  pointer.down = true;
  pointer.downAt = performance.now();
  pointer.id = e.pointerId;
  pointer.moved = 0;
  pointer.sx = p.x;
  pointer.sy = p.y;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
  }
});

function endPress(e, cancelled) {
  if (!pointer.down) return;
  pointer.down = false;
  slime.charge = 0;
  try {
    canvas.releasePointerCapture(pointer.id);
  } catch {
  }
  if (cancelled || T.state !== "DORMANT") return;
  const held = performance.now() - pointer.downAt;
  if (pointer.moved > 14) return; // it was a drag, not a poke
  const result = slime.poke(held > 300 ? 0.5 : 1);
  setHint();
  if (result.burst) reveal(false);
}
canvas.addEventListener("pointerup", (e) => endPress(e, false));
canvas.addEventListener("pointercancel", (e) => endPress(e, true));

canvas.addEventListener("keydown", (e) => {
  if (T.state !== "DORMANT") return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    reveal(true);
  }
});


let lastNow = performance.now();
let raf = 0;

function drawSlime() {
  const k = T.view.k;
  const cell = S.cs * k;
  const c = slime.center();
  const x = Math.round(T.view.x - c.x * cell);
  const y = Math.round(T.view.y - c.y * cell);
  const buf = slime.render(palette);

  const sy = T.view.y + 21 * 0.6 * cell + cell * 3.4;
  ctx.save();
  ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  const grad = ctx.createRadialGradient(
    T.view.x,
    sy,
    2,
    T.view.x,
    sy,
    30 * cell,
  );
  const dark = document.documentElement.dataset.mode === "light" ? 0.16 : 0.5;
  grad.addColorStop(0, `rgba(0,0,0,${dark})`);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(T.view.x, sy, 27 * cell, 4.2 * cell, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buf, x, y, GRID_W * cell, GRID_H * cell);
  ctx.restore();
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(now - lastNow, 50);
  lastNow = now;
  if (document.hidden) return;

  if (pointer.down && T.state === "DORMANT") {
    const held = now - pointer.downAt;
    slime.charge = clamp((held - 220) / 700, 0, 1);
    if (slime.charge >= 1) {
      pointer.down = false;
      slime.charge = 0;
      reveal(false);
    }
  }

  if (T.showsSlime()) slime.update(dt / 1000);
  T.update(dt);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (T.showsSlime()) drawSlime();
  else T.draw(ctx, T.view, S.dpr);
}


new ResizeObserver(() => {
  resize();
  if (T.state === "ANATOMICAL" && S.layout) panzoom.set(computeFit(S.layout));
}).observe(stage);

reducedQuery.addEventListener("change", () => {
  slime.reduced = reduced();
  T.reduced = reduced();
  svg.classList.toggle("no-motion", reduced());
});

window.addEventListener("pagehide", () => layoutClient.destroy());

resize();
stage.dataset.state = "DORMANT";
document.body.dataset.organismState = "DORMANT";
if (sbEl) sbEl.textContent = "♡ organism · resting";
svg.hidden = true;
updateControls();
setHint();
raf = requestAnimationFrame(frame);
loadAll();

if (DEBUG) {
  window.__organism = {
    S,
    T,
    slime,
    renderer,
    panzoom,
    layoutClient,
    inspector,
    state: () => T.state,
    rejected: () => T.machine.rejected,
    poke: () => slime.poke(),
    reveal: () => reveal(false),
    collapse,
    select,
    jumpTo,
    ready: () => !S.loading,
    visibleCount: () => (S.layout ? S.layout.nodes.length : 0),
    engine: () => layoutClient.lastEngine,
  };
}
