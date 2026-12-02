import { filamentPath } from "./tree-layout.js";
import { categoryLabel } from "./config.js";

const NS = "http://www.w3.org/2000/svg";
const MAX_FILAMENTS = 1600;

function el(name, attrs, className) {
  const e = document.createElementNS(NS, name);
  if (attrs) for (const k of Object.keys(attrs)) e.setAttribute(k, attrs[k]);
  if (className) e.setAttribute("class", className);
  return e;
}

const shorten = (s, n = 26) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const hex = (r, n) => {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(" ");
};
const star = (r) => {
  const pts = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI / 8) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r * 1.25 : r * 0.78;
    pts.push(
      `${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`,
    );
  }
  return pts.join(" ");
};

function shapeFor(d) {
  const r = d.r;
  if (d.depth === 0) {
    const g = el("g", null, "shape root-shape");
    g.appendChild(el("circle", { r: r * 1.35 }, "root-aura"));
    g.appendChild(el("circle", { r }, "body"));
    g.appendChild(el("circle", { r: r * 0.55 }, "nucleus"));
    g.appendChild(el("circle", { r: r * 0.2 }, "core"));
    return g;
  }
  if (d.node.type === "directory") {
    const g = el("g", null, "shape dir-shape");
    g.appendChild(el("circle", { r }, "body"));
    g.appendChild(el("circle", { r: r * 0.42 }, "core"));
    return g;
  }
  const g = el("g", null, "shape file-shape");
  switch (d.node.category) {
    case "source":
      g.appendChild(
        el(
          "rect",
          { x: -r, y: -r, width: r * 2, height: r * 2, rx: r * 0.5 },
          "body",
        ),
      );
      g.appendChild(
        el(
          "rect",
          {
            x: -r * 0.4,
            y: -r * 0.4,
            width: r * 0.8,
            height: r * 0.8,
            rx: r * 0.2,
          },
          "core",
        ),
      );
      break;
    case "config": {
      g.appendChild(el("polygon", { points: star(r) }, "body"));
      g.appendChild(el("circle", { r: r * 0.42 }, "core"));
      break;
    }
    case "style":
      g.appendChild(
        el(
          "rect",
          {
            x: -r,
            y: -r,
            width: r * 2,
            height: r * 2,
            rx: r * 0.35,
            transform: "rotate(45)",
          },
          "body",
        ),
      );
      break;
    case "content":
    case "doc":
      g.appendChild(el("polygon", { points: hex(r * 1.12) }, "body"));
      g.appendChild(el("circle", { r: r * 0.3 }, "core"));
      break;
    case "data":
      g.appendChild(
        el(
          "rect",
          {
            x: -r * 1.3,
            y: -r * 0.72,
            width: r * 2.6,
            height: r * 1.44,
            rx: r * 0.72,
          },
          "body",
        ),
      );
      break;
    case "asset":
      g.appendChild(el("circle", { r }, "body"));
      break;
    default:
      g.appendChild(el("circle", { r }, "body"));
      g.appendChild(el("circle", { r: r * 1.6 }, "ring"));
  }
  return g;
}

const MARKS = { added: "+", modified: "~", renamed: "→", removed: "×" };

export class TreeRenderer {
  constructor(svg, handlers = {}) {
    this.svg = svg;
    this.handlers = handlers;
    this.nodeEls = new Map();
    this.prevPaths = new Set();
    this.view = { x: 0, y: 0, k: 1 };

    svg.textContent = "";
    this.viewport = el("g", null, "viewport");
    this.edgeLayer = el("g", null, "layer-edges");
    this.filamentLayer = el("g", null, "layer-filaments");
    this.nodeLayer = el("g", null, "layer-nodes");
    this.viewport.append(this.edgeLayer, this.filamentLayer, this.nodeLayer);
    svg.appendChild(this.viewport);

    svg.addEventListener("click", (e) => {
      const n = e.target.closest && e.target.closest(".node");
      if (n) handlers.onActivate && handlers.onActivate(n.dataset.path, e);
      else handlers.onBackground && handlers.onBackground(e);
    });
    svg.addEventListener("pointerover", (e) => {
      const n = e.target.closest && e.target.closest(".node");
      if (n && handlers.onHover) handlers.onHover(n.dataset.path, e);
    });
    svg.addEventListener("pointerout", (e) => {
      const to = e.relatedTarget;
      if (!(to && to.closest && to.closest(".node")) && handlers.onHover)
        handlers.onHover(null, e);
    });
    svg.addEventListener("focusin", (e) => {
      const n = e.target.closest && e.target.closest(".node");
      if (n && handlers.onHover) handlers.onHover(n.dataset.path, e);
    });
    svg.addEventListener("focusout", (e) => {
      if (
        handlers.onHover &&
        !(
          e.relatedTarget &&
          e.relatedTarget.closest &&
          e.relatedTarget.closest(".node")
        )
      )
        handlers.onHover(null, e);
    });
    svg.addEventListener("keydown", (e) => {
      const n = e.target.closest && e.target.closest(".node");
      if (n && handlers.onKey) handlers.onKey(n.dataset.path, e);
    });
  }

  setView(view) {
    this.view = view;
    this.viewport.setAttribute(
      "transform",
      `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`,
    );
    this.svg.dataset.zoom =
      view.k < 0.5 ? "far" : view.k < 1.25 ? "mid" : "near";
  }

  render(layout, state = {}, animate = "none") {
    const {
      changes = null,
      mode = "structure",
      graph = null,
      metrics = null,
      selectedPath = null,
      matches = null,
    } = state;
    const depsMode = mode === "dependencies" && graph;
    this.edgeLayer.textContent = "";
    this.filamentLayer.textContent = "";
    this.nodeLayer.textContent = "";
    this.nodeEls = new Map();

    const maxDepth = layout.maxDepth || 1;
    const cycleFiles = new Set();
    if (metrics)
      for (const group of metrics.cycles)
        for (const p of group) cycleFiles.add(p);
    const hubSet = new Set(metrics ? metrics.hubs.map((h) => h.path) : []);
    const orphanSet = new Set(metrics ? metrics.orphans : []);

    for (const e of layout.edges) {
      const child = layout.byPath.get(e.to);
      const isNew =
        animate === "reveal" ||
        (animate === "incremental" && !this.prevPaths.has(e.to));
      const cls = ["edge", e.dir ? "dir" : "file"];
      if (e.ghost) cls.push("st-removed");
      if (isNew) cls.push("grow");
      if (depsMode) cls.push("dim");
      const st = changes && changes.get(e.to);
      if (st && st.status !== "unchanged" && st.status !== "changed")
        cls.push(`st-${st.status}`);
      const p = el(
        "path",
        { d: e.d, pathLength: 1, "data-to": e.to },
        cls.join(" "),
      );
      const delay =
        animate === "reveal"
          ? child.delay || 0
          : animate === "incremental"
            ? 40
            : 0;
      p.style.setProperty("--delay", `${delay}ms`);
      p.style.setProperty(
        "--rdelay",
        `${Math.round((maxDepth - e.depth) * 190 + (child.delay % 140))}ms`,
      );
      p.style.strokeWidth = String(e.width);
      this.edgeLayer.appendChild(p);
    }

    if (depsMode) {
      let count = 0;
      for (const [from, list] of graph.out) {
        const a = layout.byPath.get(from);
        if (!a) continue;
        for (const edge of list) {
          const b = layout.byPath.get(edge.to);
          if (!b || a === b) continue;
          if (++count > MAX_FILAMENTS) break;
          const cls = [
            "filament",
            `conf-${edge.confidence}`,
            `kind-${edge.kind}`,
          ];
          if (cycleFiles.has(from) && cycleFiles.has(edge.to))
            cls.push("cycle");
          const f = el(
            "path",
            { d: filamentPath(a, b), "data-from": from, "data-to": edge.to },
            cls.join(" "),
          );
          f.style.setProperty("--delay", `${animate === "none" ? 0 : 60}ms`);
          this.filamentLayer.appendChild(f);
        }
      }
      for (const [from, list] of graph.unresolved) {
        const a = layout.byPath.get(from);
        if (!a || !list.length) continue;
        const ang = a.pangle || 0;
        const len = 26;
        const f = el(
          "path",
          {
            d: `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${(a.x + Math.cos(ang) * len).toFixed(1)} ${(a.y + Math.sin(ang) * len).toFixed(1)}`,
            "data-from": from,
          },
          "filament conf-unresolved stub",
        );
        this.filamentLayer.appendChild(f);
      }
    }

    for (const d of layout.nodes) {
      const isDir = d.node.type === "directory" && !d.ghost;
      const st = changes && changes.get(d.path);
      const status = d.ghost ? "removed" : st ? st.status : null;
      const cls = ["node", d.depth === 0 ? "root" : isDir ? "dir" : "file"];
      if (d.node.category) cls.push(`cat-${d.node.category}`);
      if (d.ghost) cls.push("ghost");
      if (isDir) cls.push(d.collapsed ? "collapsed" : "open");
      if (status && status !== "unchanged") cls.push(`st-${status}`);
      if (depsMode && !isDir) {
        if (hubSet.has(d.path)) cls.push("hub");
        if (orphanSet.has(d.path)) cls.push("orphan");
        if (cycleFiles.has(d.path)) cls.push("cycle");
      }
      if (d.path === selectedPath) cls.push("selected");
      if (matches) cls.push(matches.has(d.path) ? "match" : "dim");

      const outer = el(
        "g",
        {
          transform: `translate(${d.x.toFixed(1)} ${d.y.toFixed(1)})`,
          "data-path": d.path,
          tabindex: "0",
          role: "treeitem",
          "aria-level": d.depth + 1,
          "aria-label": this.describe(d, status),
          "aria-selected": d.path === selectedPath ? "true" : "false",
        },
        cls.join(" "),
      );
      if (isDir)
        outer.setAttribute("aria-expanded", d.collapsed ? "false" : "true");
      outer.__r = d.r;

      const isNew =
        animate === "reveal" ||
        (animate === "incremental" && !this.prevPaths.has(d.path));
      const inner = el("g", null, `pop${isNew ? " grow" : ""}`);
      const delay =
        animate === "reveal"
          ? (d.delay || 0) + 180
          : animate === "incremental"
            ? 80
            : 0;
      inner.style.setProperty("--delay", `${delay}ms`);
      inner.style.setProperty(
        "--rdelay",
        `${Math.round((maxDepth - d.depth) * 190)}ms`,
      );

      let scale = 1;
      if (depsMode && !isDir && graph) {
        const inDeg = new Set((graph.into.get(d.path) || []).map((x) => x.from))
          .size;
        scale = 1 + Math.min(6, inDeg) * 0.13;
      }
      const shape = shapeFor(d);
      if (scale !== 1)
        shape.setAttribute("transform", `scale(${scale.toFixed(2)})`);
      inner.appendChild(shape);

      if (d.ghost)
        inner.appendChild(el("circle", { r: d.r + 4 }, "ghost-ring"));
      if (status && MARKS[status] && d.depth > 0) {
        const mk = el(
          "g",
          {
            transform: `translate(${(d.r + 3).toFixed(1)} ${(-d.r - 3).toFixed(1)})`,
          },
          "mark",
        );
        mk.appendChild(el("circle", { r: 5.5 }, "mark-bg"));
        const t = el("text", { y: 2.4 }, "mark-text");
        t.textContent = MARKS[status];
        mk.appendChild(t);
        inner.appendChild(mk);
      }
      if (d.depth === 0 || isDir) {
        if (d.collapsed && d.hidden > 0) {
          const b = el("text", { y: 3.5 }, "badge");
          b.textContent = d.hidden > 99 ? "99+" : String(d.hidden);
          inner.appendChild(b);
        }
      }
      const label = el(
        "text",
        { y: d.r * (d.depth === 0 ? 1.35 : 1) + 13 },
        "label",
      );
      label.textContent = shorten(
        d.depth === 0 ? d.node.name : d.node.name,
        d.depth === 0 ? 30 : 26,
      );
      inner.appendChild(label);
      if (d.path === selectedPath)
        inner.appendChild(el("circle", { r: d.r + 7 }, "sel-ring"));

      outer.appendChild(inner);
      this.nodeLayer.appendChild(outer);
      this.nodeEls.set(d.path, outer);
    }

    this.prevPaths = new Set(layout.nodes.map((n) => n.path));
  }

  describe(d, status) {
    const name = d.depth === 0 ? `${d.node.name}, project root` : d.node.name;
    if (d.ghost) return `${name}, removed since the previous build`;
    if (d.node.type === "directory") {
      const n = d.node.children ? d.node.children.length : 0;
      return `${name}, directory, ${d.collapsed ? "collapsed" : "expanded"}, ${n} item${n === 1 ? "" : "s"}${status && status !== "unchanged" ? `, ${status}` : ""}`;
    }
    return `${name}, ${categoryLabel(d.node.category)}${status && status !== "unchanged" ? `, ${status}` : ""}`;
  }

  setSelected(path) {
    for (const [p, e] of this.nodeEls) {
      const on = p === path;
      e.classList.toggle("selected", on);
      e.setAttribute("aria-selected", on ? "true" : "false");
      const inner = e.firstChild;
      const ring = inner.querySelector(".sel-ring");
      if (on && !ring) {
        inner.appendChild(el("circle", { r: (e.__r || 8) + 7 }, "sel-ring"));
      } else if (!on && ring) {
        ring.remove();
      }
    }
  }

  setMatches(set) {
    for (const [p, e] of this.nodeEls) {
      e.classList.toggle("match", !!set && set.has(p));
      e.classList.toggle("dim", !!set && !set.has(p));
    }
    this.svg.classList.toggle("searching", !!set);
  }

  highlight(paths) {
    const on = !!paths && paths.size > 0;
    this.svg.classList.toggle("has-focus", on);
    for (const f of this.filamentLayer.children) {
      const hit =
        on &&
        paths.has(f.getAttribute("data-from")) &&
        (paths.has(f.getAttribute("data-to")) || !f.getAttribute("data-to"));
      f.classList.toggle("hl", hit);
    }
    for (const [p, e] of this.nodeEls)
      e.classList.toggle("related", on && paths.has(p));
  }

  retract() {
    this.svg.classList.remove("revealing");
    this.svg.classList.add("retracting");
  }

  reveal() {
    this.svg.classList.remove("retracting");
    this.svg.classList.add("revealing");
  }

  clearMotion() {
    this.svg.classList.remove("revealing", "retracting");
  }

  focusNode(path) {
    const e = this.nodeEls.get(path);
    if (e) e.focus({ preventScroll: true });
  }
}
