import { clamp, easeInOut } from "./random.js";

export class PanZoom {
  constructor(element, options = {}) {
    this.el = element;
    this.onChange = options.onChange || (() => {});
    this.minK = options.minK || 0.06;
    this.maxK = options.maxK || 8;
    this.enabled = options.enabled || (() => true);
    this.reduced = options.reducedMotion || (() => false);

    this.view = { x: 0, y: 0, k: 1 };
    this.pointers = new Map();
    this.drag = null;
    this.pinch = null;
    this.swallowClick = false;
    this.anim = null;

    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onClickCapture = this.onClickCapture.bind(this);

    element.addEventListener("pointerdown", this.onDown);
    element.addEventListener("pointermove", this.onMove);
    element.addEventListener("pointerup", this.onUp);
    element.addEventListener("pointercancel", this.onUp);
    element.addEventListener("wheel", this.onWheel, { passive: false });
    element.addEventListener("click", this.onClickCapture, true);
  }

  destroy() {
    const el = this.el;
    el.removeEventListener("pointerdown", this.onDown);
    el.removeEventListener("pointermove", this.onMove);
    el.removeEventListener("pointerup", this.onUp);
    el.removeEventListener("pointercancel", this.onUp);
    el.removeEventListener("wheel", this.onWheel);
    el.removeEventListener("click", this.onClickCapture, true);
    cancelAnimationFrame(this.anim && this.anim.raf);
  }

  rectPoint(e) {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  set(view, silent) {
    this.view = {
      x: view.x,
      y: view.y,
      k: clamp(view.k, this.minK, this.maxK),
    };
    if (!silent) this.onChange(this.view);
  }

  zoomAt(px, py, factor) {
    const k0 = this.view.k;
    const k1 = clamp(k0 * factor, this.minK, this.maxK);
    if (k1 === k0) return;
    const f = k1 / k0;
    this.set({
      k: k1,
      x: px - (px - this.view.x) * f,
      y: py - (py - this.view.y) * f,
    });
  }

  zoomCenter(factor) {
    const r = this.el.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, factor);
  }

  animateTo(target, ms = 520) {
    cancelAnimationFrame(this.anim && this.anim.raf);
    if (this.reduced() || ms <= 0) {
      this.set(target);
      return;
    }
    const from = { ...this.view };
    const t0 = performance.now();
    const step = (now) => {
      const u = clamp((now - t0) / ms, 0, 1);
      const e = easeInOut(u);
      this.set({
        k: from.k + (target.k - from.k) * e,
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
      });
      if (u < 1) this.anim.raf = requestAnimationFrame(step);
    };
    this.anim = { raf: requestAnimationFrame(step) };
  }

  onDown(e) {
    if (!this.enabled()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    cancelAnimationFrame(this.anim && this.anim.raf);
    this.pointers.set(e.pointerId, this.rectPoint(e));
    if (this.pointers.size === 1) {
      const p = this.rectPoint(e);
      this.drag = {
        id: e.pointerId,
        sx: p.x,
        sy: p.y,
        vx: this.view.x,
        vy: this.view.y,
        moved: false,
      };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        k: this.view.k,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        vx: this.view.x,
        vy: this.view.y,
      };
      if (this.drag) this.drag.moved = true;
    }
  }

  onMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.rectPoint(e);
    this.pointers.set(e.pointerId, p);

    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const k1 = clamp(
        this.pinch.k * (dist / this.pinch.dist),
        this.minK,
        this.maxK,
      );
      const f = k1 / this.pinch.k;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      this.set({
        k: k1,
        x: cx - (this.pinch.cx - this.pinch.vx) * f,
        y: cy - (this.pinch.cy - this.pinch.vy) * f,
      });
      this.swallowClick = true;
      return;
    }
    if (!this.drag || this.drag.id !== e.pointerId) return;
    const dx = p.x - this.drag.sx;
    const dy = p.y - this.drag.sy;
    if (!this.drag.moved && Math.hypot(dx, dy) > 5) {
      this.drag.moved = true;
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
      this.el.classList.add("is-panning");
    }
    if (this.drag.moved) {
      this.set({ k: this.view.k, x: this.drag.vx + dx, y: this.drag.vy + dy });
    }
  }

  onUp(e) {
    this.pointers.delete(e.pointerId);
    if (this.drag && this.drag.id === e.pointerId) {
      if (this.drag.moved) this.swallowClick = true;
      this.drag = null;
      this.el.classList.remove("is-panning");
      try {
        this.el.releasePointerCapture(e.pointerId);
      } catch {
        /* not captured */
      }
    }
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0)
      setTimeout(() => (this.swallowClick = false), 0);
  }

  onClickCapture(e) {
    if (this.swallowClick) {
      e.stopPropagation();
      e.preventDefault();
      this.swallowClick = false;
    }
  }

  onWheel(e) {
    if (!this.enabled()) return;
    e.preventDefault();
    const p = this.rectPoint(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.zoomAt(p.x, p.y, Math.exp(-delta * 0.0016));
  }
}
