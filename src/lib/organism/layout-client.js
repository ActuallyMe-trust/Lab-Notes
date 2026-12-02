import { buildDisplayTree, layoutTree } from "./tree-layout.js";
import { hydrateLayout } from "./layout-serialize.js";

export class LayoutClient {
  constructor({ threshold = 700, mode = "auto" } = {}) {
    this.threshold = threshold;
    this.mode = mode; // 'auto' | 'worker' | 'inline'
    this.worker = null;
    this.workerFailed = false;
    this.nextId = 1;
    this.pending = new Map();
    this.root = null;
    this.index = null;
    this.total = 0;
    this.lastEngine = "inline";
  }

  setManifest(root, index) {
    this.root = root;
    this.index = index;
    this.total = index.size;
    if (this.worker) this.worker.postMessage({ type: "init", root });
  }

  wantsWorker() {
    if (
      this.mode === "inline" ||
      this.workerFailed ||
      typeof Worker === "undefined"
    )
      return false;
    return this.mode === "worker" || this.total > this.threshold;
  }

  startWorker() {
    if (this.worker) return this.worker;
    try {
      this.worker = new Worker(
        new URL("../../workers/layout.worker.js", import.meta.url),
        { type: "module" },
      );
    } catch {
      this.workerFailed = true;
      return null;
    }
    this.worker.onmessage = (e) => {
      const { id, ok, layout, error } = e.data;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (ok) p.resolve(hydrateLayout(layout, this.index));
      else p.reject(new Error(error || "layout worker failed"));
    };
    this.worker.onerror = () => {
      this.workerFailed = true;
      const waiting = [...this.pending.values()];
      this.pending.clear();
      this.worker = null;
      for (const p of waiting) p.retry();
    };
    this.worker.postMessage({ type: "init", root: this.root });
    return this.worker;
  }

  layout(options) {
    if (this.wantsWorker() && this.startWorker()) {
      const id = this.nextId++;
      this.lastEngine = "worker";
      return new Promise((resolve, reject) => {
        this.pending.set(id, {
          resolve,
          reject,
          retry: () => {
            this.lastEngine = "inline";
            try {
              resolve(this.inline(options));
            } catch (e) {
              reject(e);
            }
          },
        });
        this.worker.postMessage({
          type: "layout",
          id,
          options: {
            expanded: [...(options.expanded || [])],
            forceOpen: [...(options.forceOpen || [])],
            ghosts: [...(options.ghosts || new Map()).entries()],
            filter: options.filter || "all",
          },
        });
      });
    }
    this.lastEngine = "inline";
    return Promise.resolve(this.inline(options));
  }

  inline(options) {
    return layoutTree(buildDisplayTree(this.root, options));
  }

  destroy() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
