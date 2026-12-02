import { mulberry32, clamp, lerp } from "./random.js";

export const GRID_W = 72;
export const GRID_H = 64;
const CX = 36; // body centre, in cells
const CY = 38;
const RX = 24; // body half-width, in cells
const RY = 21; // body half-height
const FLAT = 0.6; // the lower half is flatter than the upper half: a slime sits down
const POKES_TO_BURST = 5;
const POKE_WINDOW = 3.0; // seconds in which pokes count together

const mixc = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

export class Slime {
  constructor({ seed = 7, reducedMotion = false } = {}) {
    this.rand = mulberry32(seed);
    this.reduced = reducedMotion;
    this.t = 0;

    // spring state: x/y squash, sideways lean, vertical hop
    this.sx = 1;
    this.vsx = 0;
    this.sy = 1;
    this.vsy = 0;
    this.lean = 0;
    this.vlean = 0;
    this.hop = 0;
    this.vhop = 0;
    this.wobble = 0;

    // face
    this.blink = 0;
    this.nextBlink = 1.5 + this.rand() * 2.5;
    this.expression = "smile";
    this.nextExpression = 4 + this.rand() * 4;
    this.look = { x: 0, y: 0 };
    this.lookTarget = { x: 0, y: 0 };
    this.idleLookTimer = 2;
    this.lastPointerAt = -99;
    this.startledUntil = 0;

    // behaviour inputs
    this.pokes = [];
    this.agitation = 0; // 0..1
    this.charge = 0; // 0..1 while the visitor holds the slime
    this.activating = 0; // 0..1 during the first moment of the transformation
    this.worried = false; // true when the architecture could not be loaded

    this.bubbles = [];
    this.canvas = null;
    this.ctx = null;
    this.image = null;
  }

  /* where the body's middle sits when at rest, in cell coordinates */
  center() {
    return { x: CX, y: CY };
  }
  hitRadius() {
    return RX * 1.05;
  }

  /* a poke. Returns { count, burst } where burst means "that was the last straw". */
  poke(strength = 1) {
    this.pokes.push(this.t);
    this.pokes = this.pokes.filter((p) => this.t - p <= POKE_WINDOW);
    this.agitation = clamp(this.pokes.length / POKES_TO_BURST, 0, 1);
    this.startledUntil = this.t + 0.45;
    const k = this.reduced ? 0.25 : 1;
    this.vsy -= 5.5 * strength * k;
    this.vsx += 3.6 * strength * k;
    this.vhop += 3 * strength * k;
    this.blink = 0;
    return {
      count: this.pokes.length,
      burst: this.pokes.length >= POKES_TO_BURST,
    };
  }

  /* the slime "plops" when it re-forms after collapsing */
  plop() {
    this.vsy -= 7;
    this.vsx += 4.5;
    this.pokes = [];
    this.agitation = 0;
  }

  setPointer(nx, ny, inside) {
    // nx, ny: pointer position relative to the slime, roughly -1..1 across its body
    if (inside) this.lastPointerAt = this.t;
    if (this.reduced) return;
    const mag = Math.hypot(nx, ny) || 1;
    const lim = Math.min(1, mag);
    this.lookTarget.x = (nx / mag) * lim;
    this.lookTarget.y = (ny / mag) * lim * 0.8;
  }

  /* advance the animation by dt seconds */
  update(dt) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const t = this.t;

    // old pokes fade out of memory
    if (this.pokes.length) {
      this.pokes = this.pokes.filter((p) => t - p <= POKE_WINDOW);
      this.agitation = lerp(
        this.agitation,
        clamp(this.pokes.length / POKES_TO_BURST, 0, 1),
        0.2,
      );
    } else {
      this.agitation = Math.max(0, this.agitation - dt * 0.6);
    }

    // targets for the springs
    const breathe = this.reduced ? 0 : Math.sin(t * 1.9) * 0.026;
    const shake = this.reduced ? 0 : this.agitation * 0.04 + this.charge * 0.05;
    const act = this.activating;
    let ty =
      1 +
      breathe -
      0.26 * this.charge -
      0.3 * Math.sin(act * Math.PI * 0.5) +
      0.38 * Math.max(0, act - 0.55) * 2;
    let tx =
      1 -
      breathe * 0.6 +
      0.2 * this.charge +
      0.28 * Math.sin(act * Math.PI * 0.5) -
      0.34 * Math.max(0, act - 0.55) * 2;
    ty += Math.sin(t * 38) * shake;
    tx += Math.cos(t * 41) * shake;

    // semi-implicit springs: squash/stretch, lean, hop
    const spring = (pos, vel, target, k, c) => {
      vel += (-k * (pos - target) - c * vel) * dt;
      return [pos + vel * dt, vel];
    };
    [this.sx, this.vsx] = spring(this.sx, this.vsx, tx, 150, 9);
    [this.sy, this.vsy] = spring(this.sy, this.vsy, ty, 150, 9);
    const leanTarget = this.reduced ? 0 : this.look.x * 0.5;
    [this.lean, this.vlean] = spring(this.lean, this.vlean, leanTarget, 60, 8);
    [this.hop, this.vhop] = spring(this.hop, this.vhop, 0, 130, 10);
    this.wobble = this.reduced
      ? 0
      : Math.min(
          1,
          this.wobble * 0.985 +
            Math.abs(this.vsy) * 0.004 +
            Math.abs(this.vsx) * 0.004,
        );

    // eyes
    const pointerRecent = t - this.lastPointerAt < 5;
    if (!this.reduced && !pointerRecent) {
      this.idleLookTimer -= dt;
      if (this.idleLookTimer <= 0) {
        this.idleLookTimer = 1.6 + this.rand() * 2.6;
        this.lookTarget.x = (this.rand() - 0.5) * 1.4;
        this.lookTarget.y = (this.rand() - 0.5) * 0.7;
      }
    }
    if (this.reduced) {
      this.look.x = 0;
      this.look.y = 0;
    } else {
      const f = 1 - Math.exp(-dt * 9);
      this.look.x += (this.lookTarget.x - this.look.x) * f;
      this.look.y += (this.lookTarget.y - this.look.y) * f;
    }

    // blinking
    if (!this.reduced) {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0 && this.blink === 0) {
        this.blink = 0.0001;
        this.nextBlink = 2 + this.rand() * 3.5;
      }
      if (this.blink > 0) {
        this.blink += dt / 0.16;
        if (this.blink >= 1) this.blink = 0;
      }
    }

    // expressions
    if (!this.reduced) {
      this.nextExpression -= dt;
      if (this.nextExpression <= 0) {
        this.nextExpression = 4 + this.rand() * 5;
        const calm = ["smile", "smile", "happy", "flat", "smile", "happy"];
        this.expression = calm[Math.floor(this.rand() * calm.length)];
      }
    }

    // bubbles drifting up through the body
    if (!this.reduced) {
      if (this.bubbles.length < 5 && this.rand() < dt * 0.9) {
        this.bubbles.push({
          x: CX + (this.rand() - 0.5) * RX * 1.1,
          y: CY + RY * FLAT * 0.8,
          r: 1 + this.rand() * 1.4,
          vy: 2 + this.rand() * 2.5,
          wob: this.rand() * 6,
        });
      }
      for (const b of this.bubbles) {
        b.y -= b.vy * dt;
        b.x += Math.sin(t * 2 + b.wob) * dt * 1.5;
      }
      this.bubbles = this.bubbles.filter((b) => b.y > CY - RY * 0.6);
    }
  }

  /* what face is it making right now? */
  currentExpression() {
    if (this.worried) return "worried";
    if (
      this.activating > 0 ||
      this.charge > 0.15 ||
      this.t < this.startledUntil
    )
      return "o";
    if (this.agitation > 0.55) return "wavy";
    if (this.agitation > 0.25) return "o";
    return this.expression;
  }

  ensureCanvas() {
    if (this.canvas) return;
    this.canvas = document.createElement("canvas");
    this.canvas.width = GRID_W;
    this.canvas.height = GRID_H;
    this.ctx = this.canvas.getContext("2d");
    this.image = this.ctx.createImageData(GRID_W, GRID_H);
  }

  render(palette) {
    this.ensureCanvas();
    const px = this.image.data;
    px.fill(0);
    const t = this.t;
    const dark = [18, 10, 16];

    const wob = this.wobble;
    const rx = RX * this.sx;
    const ry = RY * this.sy;
    const cx =
      CX +
      this.lean * 3 +
      (this.reduced ? 0 : Math.sin(t * 40) * this.agitation * 0.45);
    const cy = CY - this.hop * 1.6 + (RY - ry) * FLAT; // keep the underside planted on the ground

    const set = (x, y, c, a = 255) => {
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return;
      const i = (y * GRID_W + x) * 4;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
      px[i + 3] = a;
    };

    const outline = mixc(palette.p3, dark, 0.42);
    const lowTone = mixc(palette.p2, palette.p3, 0.28);
    const highTone = mixc(palette.p2, palette.p1, 0.22);
    const w1 = 0.035 + 0.07 * wob;
    const w2 = 0.02 + 0.04 * wob;

    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const u = (x + 0.5 - cx) / rx;
        const v = (y + 0.5 - cy) / ry;
        const vv = v >= 0 ? v / FLAT : v;
        const q = Math.sqrt(u * u + vv * vv);
        if (q > 1.2) continue;
        const ang = Math.atan2(vv, u);
        let R =
          1 +
          w1 * Math.sin(3 * ang + t * 2.1) +
          w2 * Math.sin(5 * ang - t * 1.5);
        if (v > 0) R += 0.045 * Math.sin(x * 0.95 + 1.3) * Math.min(1, v * 2); // an uneven, squishy underside
        if (q > R) continue;
        const e = 1 - q / R; // 0 at the skin, 1 in the middle

        let color;
        let alpha = 236;
        if (e < 0.085) {
          color = outline;
          alpha = 255;
        } else if (e < 0.19 && u + vv * 0.6 > 0.15) {
          color = palette.p3;
          alpha = 250;
        } else {
          const checker = (x + y) & 1;
          color =
            v < -0.05
              ? checker
                ? palette.p2
                : highTone
              : v > 0.28
                ? checker
                  ? lowTone
                  : palette.p2
                : palette.p2;
          // the gel is a little see-through: a few cells in the lower half let the background show
          if (v > 0.1 && (x * 7 + y * 13) % 11 === 0) alpha = 176;
        }
        // shine: a bright arc on the upper left, and one hot spot
        const ds = Math.hypot(u + 0.46, vv + 0.5);
        if (e >= 0.085 && ds < 0.15) {
          color = palette.strong;
          alpha = 255;
        } else if (e >= 0.085 && ds < 0.3) {
          color = palette.p1;
          alpha = 250;
        } else if (e > 0.085 && e < 0.2 && u + vv < -0.75) {
          color = palette.p1;
          alpha = 245;
        }
        set(x, y, color, alpha);
      }
    }

    if (this.agitation > 0.05 || this.charge > 0.05) {
      const amount = Math.max(this.agitation, this.charge);
      const vein = mixc(palette.p3, dark, 0.25);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + 0.4;
        const len = (0.14 + 0.62 * amount) * (0.75 + 0.25 * Math.sin(k * 2.3));
        const bend = Math.sin(k * 1.7 + t * 1.2) * 0.25;
        for (let s = 0.12; s < len; s += 0.035) {
          const aa = a + bend * s;
          set(
            cx + Math.cos(aa) * s * rx,
            cy - 1 + Math.sin(aa) * s * ry * (Math.sin(aa) > 0 ? FLAT : 1),
            vein,
            120,
          );
        }
      }
    }

    // bubbles
    for (const b of this.bubbles) {
      const r = b.r;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy <= r * r)
            set(b.x + dx, b.y + dy, palette.p1, 215);
        }
      }
      set(b.x - r * 0.4, b.y - r * 0.4, palette.strong, 255);
    }

    this.drawFace(set, palette, dark, cx, cy, rx, ry);

    this.ctx.putImageData(this.image, 0, 0);
    return this.canvas;
  }

  drawFace(set, palette, dark, cx, cy, rx, ry) {
    const expr = this.currentExpression();
    const wide =
      this.activating > 0 ||
      this.charge > 0.2 ||
      expr === "o" ||
      expr === "wavy";
    const eyeY = cy - ry * 0.1 + this.look.y * 1.4;
    const eyeDX = rx * 0.33;
    const ew = wide ? 2.9 : 2.3; // half-width of an eye
    const eh = wide ? 3.7 : 3.1; // half-height
    const blinkAmt =
      this.blink > 0 ? Math.sin(Math.min(1, this.blink) * Math.PI) : 0;
    const open = expr === "happy" ? 0.62 : 1; // happy eyes are a bit closed, like a smile
    const hh = Math.max(0.55, eh * open * (1 - blinkAmt * 0.92));

    for (const side of [-1, 1]) {
      const ex = cx + side * eyeDX + this.look.x * 2.3;
      for (let dy = -Math.ceil(hh); dy <= Math.ceil(hh); dy++) {
        for (let dx = -Math.ceil(ew); dx <= Math.ceil(ew); dx++) {
          if ((dx * dx) / (ew * ew) + (dy * dy) / (hh * hh) <= 1.05)
            set(ex + dx, eyeY + dy, dark, 255);
        }
      }
      if (hh > 1.6) {
        set(
          ex - 0.8 + this.look.x * 0.9,
          eyeY - hh * 0.45,
          palette.strong,
          255,
        ); // the shine in each eye
        if (hh > 2.6) set(ex + 0.9, eyeY + hh * 0.35, palette.p1, 220);
      }
      // brows for the worried / agitated faces
      if (expr === "worried" || expr === "wavy") {
        for (let b = -2; b <= 2; b++)
          set(
            ex + b,
            eyeY -
              eh -
              2.2 +
              (expr === "worried" ? -side * b * 0.5 : Math.abs(b) * 0.3),
            dark,
            230,
          );
      }
    }

    // cheeks
    if (expr === "happy" || expr === "smile") {
      const blush = mixc(palette.p3, palette.p1, 0.25);
      for (const side of [-1, 1]) {
        const bx = cx + side * (eyeDX + 4.2) + this.look.x * 1.5;
        set(bx, eyeY + eh + 1.8, blush, 200);
        set(bx + 1, eyeY + eh + 1.8, blush, 200);
      }
    }

    const mx = cx + this.look.x * 1.3;
    const my = cy + ry * 0.3 + this.look.y * 0.8;
    switch (expr) {
      case "happy":
        for (let dx = -3; dx <= 3; dx++) {
          const depth = Math.floor(Math.sqrt(Math.max(0, 9 - dx * dx)) * 0.85);
          for (let dy = 0; dy <= depth; dy++)
            set(mx + dx, my + dy - 1, dark, 255);
        }
        set(mx, my + 1.5, palette.p1, 255);
        set(mx - 1, my + 1.5, palette.p1, 255);
        break;
      case "flat":
        for (let dx = -3; dx <= 3; dx++) set(mx + dx, my, dark, 255);
        break;
      case "o":
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -1.5; dx <= 1.5; dx++)
            if ((dx * dx) / 2.5 + (dy * dy) / 5 <= 1)
              set(mx + dx, my + dy + 0.5, dark, 255);
        break;
      case "wavy":
        for (let dx = -5; dx <= 5; dx++)
          set(mx + dx, my + (Math.abs(dx) % 2 === 0 ? 0 : 1), dark, 255);
        break;
      case "worried":
        for (let dx = -4; dx <= 4; dx++)
          set(mx + dx, my + 1 + Math.round((dx * dx) / 9), dark, 255);
        break;
      default: // smile
        for (let dx = -4; dx <= 4; dx++)
          set(mx + dx, my - Math.round((dx * dx) / 9), dark, 255);
    }
  }

  snapshot(stride = 1) {
    this.ensureCanvas();
    const px = this.image.data;
    const xs = [];
    const ys = [];
    const rgba = [];
    let n = 0;
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const i = (y * GRID_W + x) * 4;
        if (px[i + 3] < 60) continue;
        if (stride > 1 && (x % stride !== 0 || y % stride !== 0)) continue;
        xs.push(x);
        ys.push(y);
        rgba.push(px[i], px[i + 1], px[i + 2], px[i + 3]);
        n++;
      }
    }
    return { xs, ys, rgba, count: n };
  }
}
