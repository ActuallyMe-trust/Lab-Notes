import { unitFromString, clamp } from "./random.js";

export const LAYOUT = {
  spacing: 31, // minimum room for one node along its ring
  stepRoot: 152, // distance from the root to the first ring
  step: 118, // distance between later rings
  minFraction: 0.012,
  rootRadius: 30,
};

const TAU = Math.PI * 2;

export function buildDisplayTree(root, opts = {}) {
  const expanded = opts.expanded || new Set();
  const forceOpen = opts.forceOpen || new Set();
  const ghosts = opts.ghosts || new Map();
  const filter = opts.filter || "all";

  const make = (node, depth, ghost = false) => ({
    path: node.path,
    node,
    depth,
    ghost,
    children: [],
    collapsed: false,
    hidden: 0,
  });

  const top = make(root, 0);
  const stack = [top];
  while (stack.length) {
    const d = stack.pop();
    if (d.ghost || d.node.type !== "directory") continue;

    let kids = d.node.children;
    if (filter === "dirs") kids = kids.filter((k) => k.type === "directory");
    const gh = ghosts.get(d.path) || [];
    const open = d.depth === 0 || expanded.has(d.path) || forceOpen.has(d.path);

    d.hidden = kids.length + gh.length;
    if (!open) {
      d.collapsed = d.hidden > 0;
      continue;
    }
    for (const k of kids) {
      const c = make(k, d.depth + 1);
      d.children.push(c);
      if (k.type === "directory") stack.push(c);
    }
    if (filter !== "dirs") {
      for (const g of gh) d.children.push(make(g, d.depth + 1, true));
    }
  }
  return top;
}

export function autoExpand(root, maxVisible = 140) {
  const expanded = new Set();
  let visible = 1 + root.children.length;
  let level = root.children.filter((c) => c.type === "directory");
  while (level.length) {
    const add = level.reduce((n, d) => n + d.children.length, 0);
    if (visible + add > maxVisible) break;
    for (const d of level) expanded.add(d.path);
    visible += add;
    level = level.flatMap((d) =>
      d.children.filter((c) => c.type === "directory"),
    );
  }
  return expanded;
}

export function allDirectoryPaths(root) {
  const out = new Set();
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (n.type !== "directory") continue;
    if (n.path !== "") out.add(n.path);
    for (const c of n.children) stack.push(c);
  }
  return out;
}

export function matchNodes(root, query, limit = 500) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q) return [];
  const out = [];
  const stack = [root];
  while (stack.length && out.length < limit) {
    const n = stack.pop();
    if (
      n.path !== "" &&
      (n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q))
    )
      out.push(n.path);
    if (n.children)
      for (let i = n.children.length - 1; i >= 0; i--)
        stack.push(n.children[i]);
  }
  return out;
}

const FILE_RADIUS = {
  source: 6,
  config: 8,
  style: 5.2,
  content: 5.4,
  doc: 5,
  asset: 3.8,
  data: 5,
  other: 4.4,
};

export function nodeRadius(d) {
  if (d.depth === 0) return LAYOUT.rootRadius;
  if (d.ghost) return d.node.type === "directory" ? 9 : 4.5;
  if (d.node.type === "directory") {
    return clamp(
      8 + Math.log2(1 + (d.node.children ? d.node.children.length : 0)) * 1.8,
      8,
      17,
    );
  }
  return FILE_RADIUS[d.node.category] || 4.4;
}

export function growDelay(depth, path) {
  if (depth <= 0) return 0;
  return Math.round(230 * (depth - 1) + 150 * unitFromString(path, 3));
}

export function layoutTree(top, options = {}) {
  const spacing = options.spacing || LAYOUT.spacing;

  // breadth-first list, with parent links
  const all = [top];
  top.parent = null;
  for (let i = 0; i < all.length; i++) {
    for (const c of all[i].children) {
      c.parent = all[i];
      all.push(c);
    }
  }

  for (let i = all.length - 1; i >= 0; i--) {
    const d = all[i];
    if (d.children.length) {
      d.weight = d.children.reduce((s, c) => s + c.weight, 0);
    } else {
      d.weight = d.collapsed ? 1.9 : d.node.type === "directory" ? 1.3 : 1;
    }
  }

  top.angle = 0;
  top.sectorStart = -Math.PI / 2 + 0.12;
  top.sector = TAU;
  for (const d of all) {
    if (!d.children.length) continue;
    const total = d.weight;
    const raw = d.children.map((c) =>
      Math.max(LAYOUT.minFraction, c.weight / total),
    );
    const norm = raw.reduce((s, f) => s + f, 0);
    let cursor = d.sectorStart;
    d.children.forEach((c, i) => {
      const width = (raw[i] / norm) * d.sector;
      c.sectorStart = cursor;
      c.sector = width;
      c.angle = cursor + width / 2;
      cursor += width;
    });
  }

  const perDepth = [];
  for (const d of all) (perDepth[d.depth] = perDepth[d.depth] || []).push(d);
  const maxDepth = perDepth.length - 1;
  const radii = [0];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const base =
      radii[depth - 1] + (depth === 1 ? LAYOUT.stepRoot : LAYOUT.step);
    const crowd = (perDepth[depth].length * spacing) / TAU;
    radii[depth] = Math.max(base, crowd);
  }

  for (let depth = 1; depth <= maxDepth; depth++) {
    const ring = perDepth[depth].slice().sort((a, b) => a.angle - b.angle);
    const n = ring.length;
    if (n < 2) continue;
    const minGap = Math.min(spacing / radii[depth], (TAU / n) * 0.98);
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < n; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % n];
        let gap = b.angle - a.angle;
        if (i === n - 1) gap += TAU;
        if (gap < minGap) {
          const push = (minGap - gap) / 2;
          a.angle -= push;
          b.angle += push;
        }
      }
    }
  }

  for (const d of all) {
    if (d.depth === 0) {
      d.x = 0;
      d.y = 0;
      d.r = nodeRadius(d);
      d.delay = 0;
      continue;
    }
    const gap = spacing / radii[d.depth];
    const a =
      d.angle + (unitFromString(d.path, 1) - 0.5) * Math.min(0.06, gap * 0.35);
    const rad = radii[d.depth] + (unitFromString(d.path, 2) - 0.5) * 16;
    d.polar = rad;
    d.pangle = a;
    d.x = Math.cos(a) * rad;
    d.y = Math.sin(a) * rad;
    d.r = nodeRadius(d);
    d.delay = growDelay(d.depth, d.path);
  }

  const edges = [];
  const byPath = new Map();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const fmt = (v) => Math.round(v * 10) / 10;

  for (const d of all) {
    byPath.set(d.path, d);
    minX = Math.min(minX, d.x - d.r);
    maxX = Math.max(maxX, d.x + d.r);
    minY = Math.min(minY, d.y - d.r);
    maxY = Math.max(maxY, d.y + d.r);
    if (!d.parent) continue;

    const p = d.parent;
    const pr = p.depth === 0 ? 0 : p.polar;
    const cr = d.polar;
    const mid = (pr + cr) / 2;
    const aP = p.depth === 0 ? d.pangle : p.pangle;
    const aC = d.pangle;
    const c1 = { x: Math.cos(aP) * mid, y: Math.sin(aP) * mid };
    const c2 = { x: Math.cos(aC) * mid, y: Math.sin(aC) * mid };
    const isDir = d.node.type === "directory";
    edges.push({
      from: p.path,
      to: d.path,
      depth: d.depth,
      dir: isDir,
      ghost: d.ghost,
      width: isDir ? clamp(6.4 - d.depth * 1.15, 1.7, 6) : 1.3,
      cubic: [{ x: p.x, y: p.y }, c1, c2, { x: d.x, y: d.y }],
      d: `M${fmt(p.x)} ${fmt(p.y)}C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(d.x)} ${fmt(d.y)}`,
    });
  }

  return {
    top,
    nodes: all,
    edges,
    byPath,
    radii,
    maxDepth,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
  };
}

export function sampleCubic(c, t) {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return {
    x: a * c[0].x + b * c[1].x + d * c[2].x + e * c[3].x,
    y: a * c[0].y + b * c[1].y + d * c[2].y + e * c[3].y,
  };
}

export function filamentPath(a, b) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const pull = 0.28;
  const fmt = (v) => Math.round(v * 10) / 10;
  return `M${fmt(a.x)} ${fmt(a.y)}Q${fmt(mx * pull)} ${fmt(my * pull)} ${fmt(b.x)} ${fmt(b.y)}`;
}

export function fitView(bounds, width, height, insets = {}, opts = {}) {
  const left = insets.left || 0;
  const right = insets.right || 0;
  const top = insets.top || 0;
  const bottom = insets.bottom || 0;
  const pad = opts.padding == null ? 48 : opts.padding;
  const freeW = Math.max(80, width - left - right - pad * 2);
  const freeH = Math.max(80, height - top - bottom - pad * 2);
  const k = clamp(
    Math.min(
      freeW / Math.max(1, bounds.width),
      freeH / Math.max(1, bounds.height),
    ),
    opts.minK || 0.08,
    opts.maxK || 1.35,
  );
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    k,
    x: left + (width - left - right) / 2 - cx * k,
    y: top + (height - top - bottom) / 2 - cy * k,
  };
}
