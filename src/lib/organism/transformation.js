import {
  clamp,
  lerp,
  easeInOut,
  easeOut,
  easeIn,
  mulberry32,
  unitFromString,
} from "./random.js";
import { sampleCubic } from "./tree-layout.js";
import { GRID_W, GRID_H } from "./creature.js";

export const STATES = [
  "DORMANT",
  "ACTIVATING",
  "DEFORMING",
  "DISINTEGRATING",
  "EXPANDING",
  "ANATOMICAL",
  "COLLAPSING",
];

const NEXT = {
  DORMANT: "ACTIVATING",
  ACTIVATING: "DEFORMING",
  DEFORMING: "DISINTEGRATING",
  DISINTEGRATING: "EXPANDING",
  EXPANDING: "ANATOMICAL",
  ANATOMICAL: "COLLAPSING",
  COLLAPSING: "DORMANT",
};

export class OrganismMachine {
  constructor(onChange) {
    this.state = "DORMANT";
    this.pendingCollapse = false;
    this.onChange = onChange || (() => {});
    this.rejected = 0;
  }

  advance() {
    const next = NEXT[this.state];
    const prev = this.state;
    this.state = next;
    this.onChange(next, prev);
    if (next === "ANATOMICAL" && this.pendingCollapse) {
      this.pendingCollapse = false;
      this.advance();
    }
    return next;
  }

  requestActivate() {
    if (this.state !== "DORMANT") {
      this.rejected++;
      return "ignored";
    }
    this.advance();
    return "started";
  }

  requestCollapse() {
    if (this.state === "ANATOMICAL") {
      this.advance();
      return "started";
    }
    if (
      this.state === "ACTIVATING" ||
      this.state === "DEFORMING" ||
      this.state === "DISINTEGRATING" ||
      this.state === "EXPANDING"
    ) {
      this.pendingCollapse = true;
      return "queued";
    }
    this.rejected++;
    return "ignored";
  }

  get busy() {
    return this.state !== "DORMANT" && this.state !== "ANATOMICAL";
  }
}

const BASE_MS = { ACTIVATING: 560, DEFORMING: 950, DISINTEGRATING: 1000 };
const MAX_ROOT_SHARE = 0.1;

export class Transformation {
  /* options: { slime, cellSize, speed, reducedMotion, coarse, hooks } */
  constructor(options) {
    this.slime = options.slime;
    this.cs = options.cellSize || 6;
    this.speed = options.speed || 1;
    this.reduced = !!options.reducedMotion;
    this.coarse = !!options.coarse;
    this.hooks = options.hooks || {};
    this.rand = mulberry32(99);

    this.t = 0;
    this.duration = 0;
    this.particles = [];
    this.ambient = [];
    this.layout = null;
    this.view = { x: 0, y: 0, k: 1 };
    this.startView = { x: 0, y: 0, k: 1 };
    this.fitView = { x: 0, y: 0, k: 1 };
    this.homeView = { x: 0, y: 0, k: 1 };
    this.palette = null;
    this.tendrils = [];
    this.expandMs = 2400;
    this.collapseMs = 1900;

    this.machine = new OrganismMachine((next, prev) =>
      this.onState(next, prev),
    );
  }

  get state() {
    return this.machine.state;
  }

  setHome(view) {
    this.homeView = { ...view };
    if (this.state === "DORMANT") this.view = { ...view };
  }

  activate(context) {
    if (this.machine.state !== "DORMANT") return this.machine.requestActivate();
    this.layout = context.layout;
    this.fitView = { ...context.fitView };
    this.homeView = { ...context.homeView };
    this.palette = context.palette;
    return this.machine.requestActivate();
  }

  collapse(context) {
    if (context && context.layout) this.layout = context.layout;
    return this.machine.requestCollapse();
  }

  setLayout(layout) {
    this.layout = layout;
    this.rebuildAmbient();
  }

  onState(next, prev) {
    this.t = 0;
    const ms = (n) => (this.reduced ? 1 : n / this.speed);
    switch (next) {
      case "ACTIVATING":
        this.duration = ms(BASE_MS.ACTIVATING);
        this.startView = { ...this.view };
        break;
      case "DEFORMING":
        this.slime.activating = 0;
        this.makeParticles();
        this.duration = ms(BASE_MS.DEFORMING);
        break;
      case "DISINTEGRATING":
        this.freezeDeformed();
        this.assignTargets();
        this.duration = ms(BASE_MS.DISINTEGRATING);
        break;
      case "EXPANDING": {
        let maxDelay = 0;
        for (const p of this.particles) maxDelay = Math.max(maxDelay, p.delay);
        this.expandMs = Math.max(2200, maxDelay + 1500);
        this.duration = ms(this.expandMs);
        this.startView = { ...this.view };
        if (this.hooks.onExpanding) this.hooks.onExpanding();
        break;
      }
      case "ANATOMICAL":
        this.duration = 0;
        this.view = { ...this.fitView };
        this.applyView();
        this.settleParticles();
        this.rebuildAmbient();
        if (this.hooks.onAnatomical) this.hooks.onAnatomical();
        break;
      case "COLLAPSING": {
        this.planCollapse();
        this.duration = ms(this.collapseMs);
        this.startView = { ...this.view };
        this.ambient = [];
        if (this.hooks.onCollapsing)
          this.hooks.onCollapsing(this.collapseMs / this.speed);
        break;
      }
      case "DORMANT":
        this.duration = 0;
        this.particles = [];
        this.ambient = [];
        this.view = { ...this.homeView };
        this.applyView();
        this.slime.plop();
        if (this.hooks.onDormant) this.hooks.onDormant();
        break;
    }
    if (this.hooks.onState) this.hooks.onState(next, prev);
  }

  applyView() {
    if (this.hooks.onView) this.hooks.onView(this.view);
  }

  makeParticles() {
    const palette = this.palette;
    this.slime.render(palette);
    const snap = this.slime.snapshot(this.coarse ? 2 : 1);
    const c = this.slime.center();
    const cs = this.cs;
    const size = this.coarse ? 2 : 1;
    const ps = [];
    let maxR = 1;
    for (let i = 0; i < snap.count; i++) {
      const x = (snap.xs[i] + 0.5 - c.x) * cs;
      const y = (snap.ys[i] + 0.5 - c.y) * cs;
      maxR = Math.max(maxR, Math.hypot(x, y));
      const o = i * 4;
      ps.push({
        ox: x,
        oy: y,
        x,
        y,
        r: snap.rgba[o],
        g: snap.rgba[o + 1],
        b: snap.rgba[o + 2],
        css: `rgb(${snap.rgba[o]},${snap.rgba[o + 1]},${snap.rgba[o + 2]})`,
        a: snap.rgba[o + 3] / 255,
        size: size,
        angle: Math.atan2(y, x),
        dist: Math.hypot(x, y),
        seed: this.rand(),
        seed2: this.rand(),
        alive: true,
        alpha: 1,
        node: null,
        tx: 0,
        ty: 0,
        delay: 0,
        mx: 0,
        my: 0,
        cx: 0,
        cy: 0,
        dx: x,
        dy: y,
        sx: x,
        sy: y,
      });
    }
    this.maxR = maxR;
    this.particles = ps;

    const top = this.layout.top;
    this.tendrils = top.children
      .map((c) => c.pangle)
      .filter((a) => typeof a === "number");
    if (!this.tendrils.length) this.tendrils = [0];
  }

  deformedPosition(p, s) {
    const e = easeInOut(s);
    // stretch toward the nearest branch direction
    let w = 0;
    for (const a of this.tendrils) {
      let d = Math.abs(p.angle - a) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      w = Math.max(w, Math.exp(-Math.pow(d / 0.32, 2)));
    }
    const rel = p.dist / this.maxR;
    const stretch = 1 + e * (0.18 + (0.7 + 1.5 * w) * Math.pow(rel, 1.3));
    // the whole body heaves: wide, then tall
    const heaveX = 1 + 0.2 * Math.sin(s * Math.PI * 2.2) * e;
    const heaveY = 1 - 0.14 * Math.sin(s * Math.PI * 2.2) * e;
    // pixels start to slip out of place
    const slip = e * e * 7;
    return {
      x: p.ox * stretch * heaveX + (p.seed - 0.5) * slip,
      y: p.oy * stretch * heaveY + (p.seed2 - 0.5) * slip,
    };
  }

  freezeDeformed() {
    for (const p of this.particles) {
      const d = this.deformedPosition(p, 1);
      p.dx = d.x;
      p.dy = d.y;
      p.x = d.x;
      p.y = d.y;
    }
  }

  assignTargets() {
    const nodes = this.layout.nodes;
    const ps = this.particles.slice();
    const rootShare = Math.min(MAX_ROOT_SHARE, 40 / Math.max(1, ps.length));
    const root = nodes[0];

    ps.sort((a, b) => a.dist - b.dist);
    const nRoot = Math.max(1, Math.round(ps.length * rootShare));
    for (let i = 0; i < nRoot; i++) {
      const p = ps[i];
      p.node = root;
      p.tx = root.x;
      p.ty = root.y;
      p.delay = 0;
    }

    const rest = ps.slice(nRoot).sort((a, b) => a.angle - b.angle);
    const others = nodes.slice(1).sort((a, b) => a.pangle - b.pangle);
    const wt = others.map(
      (n) => (n.node.type === "directory" ? 2.4 : 1) * (n.ghost ? 0.5 : 1),
    );
    const total = wt.reduce((s, v) => s + v, 0) || 1;
    let acc = 0;
    let pi = 0;
    others.forEach((n, i) => {
      acc += (wt[i] / total) * rest.length;
      const upto = Math.min(rest.length, Math.round(acc));
      const end = Math.max(upto, Math.min(rest.length, pi + 1));
      for (; pi < end; pi++) {
        const p = rest[pi];
        p.node = n;
        p.tx = n.x + (p.seed - 0.5) * 6;
        p.ty = n.y + (p.seed2 - 0.5) * 6;
        p.delay = n.delay || 0;
      }
    });
    for (; pi < rest.length; pi++) {
      const n = others[others.length - 1] || root;
      const p = rest[pi];
      p.node = n;
      p.tx = n.x;
      p.ty = n.y;
      p.delay = n.delay || 0;
    }

    for (const p of this.particles) {
      p.mx =
        lerp(p.dx, p.tx, 0.3) + Math.cos(p.angle) * 14 + (p.seed - 0.5) * 18;
      p.my =
        lerp(p.dy, p.ty, 0.3) + Math.sin(p.angle) * 14 + (p.seed2 - 0.5) * 18;
      const bend = (p.seed - 0.5) * 70;
      const ang = Math.atan2(p.ty - p.my, p.tx - p.mx) + Math.PI / 2;
      p.cx = (p.mx + p.tx) / 2 + Math.cos(ang) * bend;
      p.cy = (p.my + p.ty) / 2 + Math.sin(ang) * bend;
      p.alive = true;
      p.alpha = 1;
    }
  }

  settleParticles() {
    this.particles = [];
  }

  rebuildAmbient() {
    if (this.reduced || !this.layout) {
      this.ambient = [];
      return;
    }
    const edges = this.layout.edges.filter((e) => !e.ghost);
    if (!edges.length) {
      this.ambient = [];
      return;
    }
    const want = Math.min(this.coarse ? 36 : 90, Math.max(12, edges.length));
    const out = [];
    for (let i = 0; i < want; i++) {
      const pick = Math.floor(Math.pow(this.rand(), 1.8) * edges.length);
      out.push({
        edge: pick,
        s: this.rand(),
        speed: 0.12 + this.rand() * 0.22,
        size: 1 + (this.rand() < 0.25 ? 1 : 0),
        phase: this.rand() * 6.28,
      });
    }
    this.ambient = out;
    this.ambientEdges = edges;
  }

  planCollapse() {
    const nodes = this.layout.nodes;
    const ps = this.particles.length ? this.particles : this.regrowParticles();
    this.particles = ps;
    const maxDepth = this.layout.maxDepth || 1;
    const sorted = ps.slice().sort((a, b) => a.angle - b.angle);
    const others = nodes.slice(1).sort((a, b) => a.pangle - b.pangle);
    let pi = 0;
    const per = Math.max(
      1,
      Math.floor(sorted.length / Math.max(1, others.length)),
    );
    others.forEach((n, i) => {
      const end =
        i === others.length - 1
          ? sorted.length
          : Math.min(sorted.length, pi + per);
      for (; pi < end; pi++) this.depart(sorted[pi], n, maxDepth);
    });
    for (; pi < sorted.length; pi++)
      this.depart(sorted[pi], nodes[0], maxDepth);
    this.collapseMs = Math.max(1700, 330 + maxDepth * 230 + 1000);
  }

  depart(p, n, maxDepth) {
    p.node = n;
    p.sx = n.x + (p.seed - 0.5) * 8;
    p.sy = n.y + (p.seed2 - 0.5) * 8;
    p.tx = p.ox;
    p.ty = p.oy;
    p.x = p.sx;
    p.y = p.sy;
    p.alpha = 0;
    p.alive = true;
    p.depart = (maxDepth - n.depth) * 230 * 0.8 + p.seed2 * 220;
    const ang = Math.atan2(p.ty - p.sy, p.tx - p.sx) + Math.PI / 2;
    const bend = (p.seed - 0.5) * 80;
    p.cx = (p.sx + p.tx) / 2 + Math.cos(ang) * bend;
    p.cy = (p.sy + p.ty) / 2 + Math.sin(ang) * bend;
    p.travel = 850 + p.seed * 250;
  }

  regrowParticles() {
    this.slime.render(this.palette);
    const snap = this.slime.snapshot(this.coarse ? 2 : 1);
    const c = this.slime.center();
    const out = [];
    for (let i = 0; i < snap.count; i++) {
      const x = (snap.xs[i] + 0.5 - c.x) * this.cs;
      const y = (snap.ys[i] + 0.5 - c.y) * this.cs;
      const o = i * 4;
      out.push({
        ox: x,
        oy: y,
        x,
        y,
        r: snap.rgba[o],
        g: snap.rgba[o + 1],
        b: snap.rgba[o + 2],
        css: `rgb(${snap.rgba[o]},${snap.rgba[o + 1]},${snap.rgba[o + 2]})`,
        a: snap.rgba[o + 3] / 255,
        size: this.coarse ? 2 : 1,
        angle: Math.atan2(y, x),
        dist: Math.hypot(x, y),
        seed: this.rand(),
        seed2: this.rand(),
        alive: true,
        alpha: 0,
      });
    }
    return out;
  }

  update(dt) {
    const s = this.state;
    if (s === "DORMANT") return;

    if (s === "ANATOMICAL") {
      this.updateAmbient(dt / 1000);
      return;
    }

    this.t += dt;
    const p = this.duration > 0 ? clamp(this.t / this.duration, 0, 1) : 1;

    switch (s) {
      case "ACTIVATING":
        this.slime.activating = p;
        break;
      case "DEFORMING":
        for (const q of this.particles) {
          const d = this.deformedPosition(q, p);
          q.x = d.x;
          q.y = d.y;
        }
        break;
      case "DISINTEGRATING": {
        const e = easeOut(p);
        for (const q of this.particles) {
          const swirl = Math.sin(p * Math.PI) * 10 * (q.seed - 0.5);
          q.x = lerp(q.dx, q.mx, e) - Math.sin(q.angle) * swirl;
          q.y = lerp(q.dy, q.my, e) + Math.cos(q.angle) * swirl;
        }
        break;
      }
      case "EXPANDING": {
        const elapsedMs = this.t * this.speed; // back to "unscaled" milliseconds
        for (const q of this.particles) {
          if (!q.alive) continue;
          const arrive = 450 + q.delay + 500 + q.seed * 300;
          const start = 80 + q.seed2 * 120;
          const u = clamp((elapsedMs - start) / (arrive - start), 0, 1);
          const e = easeInOut(u);
          const a = 1 - e;
          // quadratic curve: waypoint -> bend -> node
          q.x = a * a * q.mx + 2 * a * e * q.cx + e * e * q.tx;
          q.y = a * a * q.my + 2 * a * e * q.cy + e * e * q.ty;
          q.alpha = u > 0.82 ? (1 - u) / 0.18 : 1;
          if (u >= 1) q.alive = false;
        }
        // the camera pulls back as the body grows
        const cam = easeInOut(clamp(p / 0.78, 0, 1));
        this.view = {
          k: lerp(this.startView.k, this.fitView.k, cam),
          x: lerp(this.startView.x, this.fitView.x, cam),
          y: lerp(this.startView.y, this.fitView.y, cam),
        };
        this.applyView();
        break;
      }
      case "COLLAPSING": {
        const elapsedMs = this.t * this.speed;
        for (const q of this.particles) {
          const u = clamp((elapsedMs - q.depart) / q.travel, 0, 1);
          const e = easeInOut(u);
          const a = 1 - e;
          q.x = a * a * q.sx + 2 * a * e * q.cx + e * e * q.tx;
          q.y = a * a * q.sy + 2 * a * e * q.cy + e * e * q.ty;
          q.alpha = elapsedMs < q.depart ? 0 : Math.min(1, u * 8);
        }
        const cam = easeInOut(clamp((p - 0.3) / 0.65, 0, 1));
        this.view = {
          k: lerp(this.startView.k, this.homeView.k, cam),
          x: lerp(this.startView.x, this.homeView.x, cam),
          y: lerp(this.startView.y, this.homeView.y, cam),
        };
        this.applyView();
        break;
      }
    }

    if (this.t >= this.duration) this.machine.advance();
  }

  updateAmbient(dt) {
    if (!this.ambient.length || !this.ambientEdges) return;
    for (const a of this.ambient) {
      a.s += a.speed * dt;
      if (a.s >= 1) {
        a.s = 0;
        a.edge = Math.floor(
          Math.pow(this.rand(), 1.8) * this.ambientEdges.length,
        );
      }
    }
  }

  draw(ctx, view, dpr) {
    const s = this.state;
    if (s === "DORMANT" || s === "ACTIVATING") return;
    const k = view.k;
    const size = this.cs * k;

    if (s === "ANATOMICAL") {
      if (!this.ambient.length) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pal = this.palette;
      for (const a of this.ambient) {
        const e = this.ambientEdges[a.edge];
        if (!e) continue;
        const pt = sampleCubic(e.cubic, a.s);
        const fade = Math.sin(a.s * Math.PI);
        ctx.globalAlpha =
          0.15 + 0.7 * fade * (0.6 + 0.4 * Math.sin(a.phase + this.t * 0.004));
        ctx.fillStyle =
          a.size > 1
            ? `rgb(${pal.strong[0]},${pal.strong[1]},${pal.strong[2]})`
            : `rgb(${pal.p1[0]},${pal.p1[1]},${pal.p1[2]})`;
        const sz = Math.max(1.5, 2.1 * Math.min(1.6, k + 0.4)) * a.size;
        ctx.fillRect(
          Math.round(pt.x * k + view.x - sz / 2),
          Math.round(pt.y * k + view.y - sz / 2),
          sz,
          sz,
        );
      }
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of this.particles) {
      if (!p.alive || p.alpha <= 0.01) continue;
      ctx.globalAlpha = p.alpha * p.a;
      ctx.fillStyle = p.css;
      const sz = Math.max(1.6, size * p.size);
      ctx.fillRect(
        Math.round(p.x * k + view.x - sz / 2),
        Math.round(p.y * k + view.y - sz / 2),
        sz,
        sz,
      );
    }
    ctx.restore();
  }

  /* is the procedural slime the thing to draw right now? (otherwise it is particles) */
  showsSlime() {
    const s = this.state;
    return s === "DORMANT" || s === "ACTIVATING";
  }
}

export { GRID_W, GRID_H };
