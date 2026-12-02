import { buildDisplayTree, layoutTree } from "../lib/organism/tree-layout.js";
import { serializeLayout } from "../lib/organism/layout-serialize.js";

let root = null;

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === "init") {
    root = msg.root;
    return;
  }
  if (msg.type !== "layout") return;
  try {
    if (!root) throw new Error("the worker has no manifest yet");
    const o = msg.options || {};
    const top = buildDisplayTree(root, {
      expanded: new Set(o.expanded || []),
      forceOpen: new Set(o.forceOpen || []),
      ghosts: new Map(o.ghosts || []),
      filter: o.filter || "all",
    });
    self.postMessage({
      id: msg.id,
      ok: true,
      layout: serializeLayout(layoutTree(top)),
    });
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: String(err && err.message ? err.message : err),
    });
  }
};
