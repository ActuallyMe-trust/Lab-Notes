import {
  SCHEMA_VERSION,
  LIMITS,
  CATEGORIES,
  extensionOf,
  categoryOf,
} from "./config.js";

export class ManifestError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.name = "ManifestError";
    this.code = code; // network | http | too-large | parse | schema | newer-schema | shape | limits
    this.detail = detail;
  }
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isFinite(v) && v >= 0;
const BAD_NAME = /[\/\\\u0000-\u001f\u007f]/;

function cleanText(value, max = 80) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, max);
}

export function compareNodes(a, b) {
  if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

export function validateManifest(raw) {
  const errors = [];
  const warnings = [];
  const fail = (code, message) => {
    errors.push({ code, message });
    return { ok: false, errors, warnings };
  };

  if (!isObj(raw)) return fail("shape", "the manifest is not an object");
  if (!Number.isInteger(raw.schemaVersion))
    return fail("schema", "schemaVersion is missing");
  if (raw.schemaVersion > SCHEMA_VERSION) {
    return fail(
      "newer-schema",
      `this manifest uses schema ${raw.schemaVersion}; this page understands up to ${SCHEMA_VERSION}`,
    );
  }
  if (raw.schemaVersion < 1)
    return fail("schema", "schemaVersion must be 1 or higher");
  if (!isObj(raw.root) || raw.root.type !== "directory")
    return fail("shape", "root must be a directory");

  const projectName =
    cleanText(raw.projectName || raw.root.name || "project", 60) || "project";
  const root = {
    id: "d:",
    name: projectName,
    path: "",
    type: "directory",
    children: [],
  };

  let count = 0;
  let files = 0;
  let dirs = 0;
  let bytes = 0;

  const stack = [{ src: raw.root, dst: root, depth: 0 }];
  while (stack.length) {
    const { src, dst, depth } = stack.pop();
    if (depth > LIMITS.maxDepth)
      return fail(
        "limits",
        `the tree is deeper than ${LIMITS.maxDepth} levels`,
      );
    const kids = Array.isArray(src.children) ? src.children : [];
    const seen = new Set();

    for (const k of kids) {
      if (!isObj(k)) return fail("shape", "a child entry is not an object");
      if (++count > LIMITS.maxNodes)
        return fail("limits", `more than ${LIMITS.maxNodes} entries`);

      const name = k.name;
      if (
        typeof name !== "string" ||
        !name ||
        name.length > LIMITS.maxNameLength ||
        BAD_NAME.test(name) ||
        name === "." ||
        name === ".."
      ) {
        return fail("shape", "an entry has an invalid name");
      }
      if (seen.has(name))
        return fail(
          "shape",
          `duplicate name "${cleanText(name, 40)}" in one directory`,
        );
      seen.add(name);

      const path = dst.path ? `${dst.path}/${name}` : name;
      if (typeof k.path === "string" && k.path !== path) {
        return fail(
          "shape",
          `path "${cleanText(k.path, 60)}" does not match its position "${cleanText(path, 60)}"`,
        );
      }

      if (k.type === "directory") {
        dirs++;
        const node = {
          id: `d:${path}`,
          name,
          path,
          type: "directory",
          children: [],
        };
        dst.children.push(node);
        stack.push({ src: k, dst: node, depth: depth + 1 });
      } else if (k.type === "file") {
        files++;
        const size = isCount(k.size) ? Math.floor(k.size) : 0;
        bytes += size;
        const ext =
          typeof k.extension === "string" && k.extension.length <= 16
            ? k.extension.toLowerCase()
            : extensionOf(name);
        const node = {
          id: `f:${path}`,
          name,
          path,
          type: "file",
          extension: ext,
          size,
          category: CATEGORIES.includes(k.category)
            ? k.category
            : categoryOf(path, name),
        };
        if (typeof k.hash === "string" && /^[0-9a-f]{6,64}$/i.test(k.hash))
          node.hash = k.hash.toLowerCase();
        if (typeof k.modified === "string" && k.modified.length <= 40)
          node.modified = k.modified;
        dst.children.push(node);
      } else {
        return fail("shape", "an entry has an unknown type");
      }
    }
    dst.children.sort(compareNodes);
  }

  const totals = { files, directories: dirs, bytes };
  if (isObj(raw.totals)) {
    if (raw.totals.files !== files || raw.totals.directories !== dirs) {
      warnings.push({
        code: "totals",
        message: "the stated totals do not match the tree; using the tree",
      });
    }
  }

  const manifest = {
    schemaVersion: raw.schemaVersion,
    projectName,
    buildId: cleanText(raw.buildId || "unknown", 60),
    seq: Number.isInteger(raw.seq) && raw.seq >= 0 ? raw.seq : 0,
    treeHash:
      typeof raw.treeHash === "string" ? cleanText(raw.treeHash, 64) : "",
    generatedAt:
      typeof raw.generatedAt === "string" ? cleanText(raw.generatedAt, 40) : "",
    previousBuildId: raw.previousBuildId
      ? cleanText(raw.previousBuildId, 60)
      : null,
    changes: isObj(raw.changes)
      ? {
          added: Number(raw.changes.added) || 0,
          removed: Number(raw.changes.removed) || 0,
          modified: Number(raw.changes.modified) || 0,
          renamed: Number(raw.changes.renamed) || 0,
        }
      : null,
    totals,
    root,
  };
  if (!manifest.generatedAt)
    warnings.push({ code: "generatedAt", message: "generatedAt is missing" });

  return { ok: true, manifest, errors, warnings };
}

export function indexNodes(root) {
  const map = new Map();
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    map.set(n.path, n);
    if (n.children) for (const c of n.children) stack.push(c);
  }
  return map;
}

export function subtreeStats(node) {
  let files = 0;
  let directories = 0;
  let bytes = 0;
  const stack = node.children ? [...node.children] : [];
  while (stack.length) {
    const n = stack.pop();
    if (n.type === "directory") {
      directories++;
      for (const c of n.children) stack.push(c);
    } else {
      files++;
      bytes += n.size || 0;
    }
  }
  return { files, directories, bytes };
}

export function ancestorsOf(path) {
  const out = [];
  let p = path;
  while (p.includes("/")) {
    p = p.slice(0, p.lastIndexOf("/"));
    out.push(p);
  }
  out.push("");
  return out;
}

export function parentPathOf(path) {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
}

export async function fetchJson(
  url,
  { timeoutMs = 8000, maxBytes = LIMITS.maxBytes } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { signal: controller.signal, cache: "no-cache" });
  } catch (e) {
    throw new ManifestError(
      "network",
      "could not reach the manifest (offline, blocked or too slow)",
      String(e),
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok)
    throw new ManifestError(
      "http",
      `the manifest request failed (${res.status})`,
      String(res.status),
    );

  const declared = Number(res.headers.get("content-length"));
  if (declared && declared > maxBytes)
    throw new ManifestError(
      "too-large",
      "the manifest is too large to load safely",
    );

  let text;
  try {
    text = await res.text();
  } catch (e) {
    throw new ManifestError(
      "network",
      "the manifest download was interrupted",
      String(e),
    );
  }
  if (text.length > maxBytes)
    throw new ManifestError(
      "too-large",
      "the manifest is too large to load safely",
    );

  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ManifestError(
      "parse",
      "the manifest is not valid JSON (the file may be a web page or damaged)",
      String(e),
    );
  }
}

export async function loadManifest(url) {
  const raw = await fetchJson(url);
  const result = validateManifest(raw);
  if (!result.ok) {
    const first = result.errors[0];
    throw new ManifestError(
      first.code,
      `the manifest was refused: ${first.message}`,
    );
  }
  return result.manifest;
}

const BUILD_FILE = /^build-\d{3,}\.json$/;

export function validateHistoryIndex(raw) {
  if (!isObj(raw) || !Array.isArray(raw.builds))
    return { ok: false, builds: [] };
  const builds = [];
  for (const b of raw.builds.slice(0, 200)) {
    if (!isObj(b) || typeof b.file !== "string" || !BUILD_FILE.test(b.file))
      continue;
    builds.push({
      buildId: cleanText(b.buildId, 60),
      seq: Number.isInteger(b.seq) ? b.seq : 0,
      generatedAt:
        typeof b.generatedAt === "string" ? cleanText(b.generatedAt, 40) : "",
      file: b.file,
      files: Number(b.files) || 0,
      directories: Number(b.directories) || 0,
    });
  }
  builds.sort((a, b) => a.seq - b.seq);
  return { ok: true, builds };
}

export async function loadHistoryIndex(baseUrl) {
  const raw = await fetchJson(`${baseUrl}history/index.json`, {
    timeoutMs: 6000,
  });
  return validateHistoryIndex(raw).builds;
}

export async function loadBuild(baseUrl, entry) {
  if (!entry || !BUILD_FILE.test(entry.file))
    throw new ManifestError("shape", "that build entry is not valid");
  return loadManifest(`${baseUrl}history/${entry.file}`);
}
