import { indexNodes, parentPathOf, ancestorsOf } from "./manifest.js";

const contentKey = (n) => (n.hash && n.size > 0 ? `${n.hash}|${n.size}` : null);
const baseName = (p) => p.slice(p.lastIndexOf("/") + 1);

function fileChanged(a, b) {
  if (a.hash && b.hash) return a.hash !== b.hash;
  return a.size !== b.size;
}

export function compareManifests(prev, curr) {
  const status = new Map();
  const empty = {
    status,
    ghosts: [],
    renames: [],
    summary: {
      added: 0,
      removed: 0,
      modified: 0,
      renamed: 0,
      addedDirs: 0,
      removedDirs: 0,
    },
    hasChanges: false,
  };
  if (!prev || !curr) return empty;

  const before = indexNodes(prev.root);
  const after = indexNodes(curr.root);

  const addedFiles = [];
  const removedFiles = [];
  const modifiedPaths = [];

  for (const [path, node] of after) {
    if (path === "") continue;
    const old = before.get(path);
    if (!old || old.type !== node.type) {
      status.set(path, { status: "added" });
      if (node.type === "file") addedFiles.push(node);
    } else if (node.type === "file") {
      if (fileChanged(old, node)) {
        status.set(path, { status: "modified" });
        modifiedPaths.push(path);
      } else {
        status.set(path, { status: "unchanged" });
      }
    } else {
      status.set(path, { status: "unchanged" });
    }
  }

  const removedNodes = [];
  for (const [path, node] of before) {
    if (path === "") continue;
    const now = after.get(path);
    if (!now || now.type !== node.type) {
      removedNodes.push(node);
      if (node.type === "file") removedFiles.push(node);
    }
  }

  const renames = [];
  const removedByKey = new Map();
  for (const f of removedFiles) {
    const key = contentKey(f);
    if (!key) continue;
    if (!removedByKey.has(key)) removedByKey.set(key, []);
    removedByKey.get(key).push(f);
  }
  const renamedAway = new Set();
  for (const f of addedFiles) {
    const key = contentKey(f);
    const pool = key && removedByKey.get(key);
    if (!pool || !pool.length) continue;
    let idx = pool.findIndex((c) => baseName(c.path) === baseName(f.path));
    if (idx < 0) idx = 0;
    const from = pool.splice(idx, 1)[0];
    renames.push({ from: from.path, to: f.path });
    renamedAway.add(from.path);
    status.set(f.path, { status: "renamed", from: from.path });
  }

  const removedPaths = new Set(removedNodes.map((n) => n.path));
  const ghosts = [];
  let removedFileCount = 0;
  let removedDirCount = 0;
  for (const node of removedNodes) {
    if (node.type === "file" && !renamedAway.has(node.path)) removedFileCount++;
    if (node.type === "directory") removedDirCount++;

    const parent = parentPathOf(node.path);
    if (removedPaths.has(parent)) continue;
    if (node.type === "file" && renamedAway.has(node.path)) continue;
    const parentNow = after.get(parent);
    if (!parentNow || parentNow.type !== "directory") continue;
    if (after.has(node.path)) continue;
    let descendantFiles = 0;
    if (node.type === "directory") {
      const stack = [...node.children];
      while (stack.length) {
        const n = stack.pop();
        if (n.type === "directory") stack.push(...n.children);
        else descendantFiles++;
      }
    }
    ghosts.push({
      path: node.path,
      name: node.name,
      type: node.type,
      parentPath: parent,
      extension: node.extension,
      category: node.category,
      size: node.size,
      descendantFiles,
    });
    status.set(node.path, { status: "removed" });
  }
  ghosts.sort((a, b) => (a.path < b.path ? -1 : 1));

  const touched = [];
  for (const [path, s] of status) {
    if (
      s.status === "added" ||
      s.status === "modified" ||
      s.status === "renamed"
    )
      touched.push(path);
  }
  for (const g of ghosts) touched.push(g.path);
  for (const path of touched) {
    for (const dir of ancestorsOf(path)) {
      if (dir === "") continue;
      const s = status.get(dir);
      if (s && s.status === "unchanged") status.set(dir, { status: "changed" });
    }
  }

  const summary = {
    added: addedFiles.length - renames.length,
    removed: removedFileCount,
    modified: modifiedPaths.length,
    renamed: renames.length,
    addedDirs: [...status.entries()].filter(
      ([p, s]) => s.status === "added" && after.get(p).type === "directory",
    ).length,
    removedDirs: removedDirCount,
  };
  const hasChanges =
    summary.added +
      summary.removed +
      summary.modified +
      summary.renamed +
      summary.addedDirs +
      summary.removedDirs >
    0;

  return { status, ghosts, renames, summary, hasChanges };
}

export function describeChanges(summary) {
  const parts = [];
  const added = summary.added + summary.addedDirs;
  const removed = summary.removed + summary.removedDirs;
  if (added) parts.push(`+${added} new`);
  if (summary.modified) parts.push(`${summary.modified} modified`);
  if (summary.renamed) parts.push(`${summary.renamed} renamed`);
  if (removed) parts.push(`${removed} removed`);
  return parts.length ? parts.join(", ") : "no structural changes";
}
