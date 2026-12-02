import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  SCHEMA_VERSION,
  SCANNER_VERSION,
  DATA_DIR,
  extensionOf,
  categoryOf,
} from "../src/lib/organism/config.js";
import { validateManifest } from "../src/lib/organism/manifest.js";
import { compareManifests } from "../src/lib/organism/comparison.js";
import { validateDependencies } from "../src/lib/organism/graph.js";
import { analyzeDependencies, ANALYZER } from "./lib/dependencies.mjs";

export const ALLOWED_TOP_DIRS = new Set(["src", "public", "scripts"]);

export const ROOT_FILE_ALLOW =
  /^(?:package(?:-lock)?\.json|tsconfig[\w.-]*\.json|jsconfig\.json|astro\.config\.(?:mjs|js|ts|cjs)|[\w.-]+\.config\.(?:mjs|js|ts|cjs)|readme(?:\.md)?|license[\w.-]*|\.gitignore|\.prettierrc[\w.]*|\.editorconfig|\.nvmrc|render\.yaml|netlify\.toml|vercel\.json)$/i;

export const EXCLUDED_DIRS = new Set([
  "node_modules",
  ".git",
  ".astro",
  "dist",
  "build",
  ".vercel",
  ".netlify",
  ".cache",
  ".parcel-cache",
  ".turbo",
  ".next",
  ".svelte-kit",
  "coverage",
  ".idea",
  ".vscode",
  "__pycache__",
]);

export const EXCLUDED_FILE_RULES = [
  [/^\.env(\..*)?$/i, "environment file"],
  [/\.(pem|key|pfx|p12|keystore|jks|crt|cer|der)$/i, "key or certificate"],
  [/^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, "ssh key"],
  [/^\.(npmrc|netrc|htpasswd|pypirc)$/i, "credentials file"],
  [/secret/i, "secret"],
  [/credential/i, "credential"],
  [/(^|[-_.])(token|apikey|api-key)(\.|$)/i, "token"],
  [/^\.ds_store$/i, "system junk"],
  [/^thumbs\.db$/i, "system junk"],
  [/\.(log|tmp|swp|bak)$/i, "temporary file"],
  [/~$/, "temporary file"],
];

const OUTPUT_PREFIX = `public/${DATA_DIR}`;

const TEXT_EXT = new Set([
  "astro",
  "js",
  "mjs",
  "cjs",
  "ts",
  "mts",
  "cts",
  "jsx",
  "tsx",
  "vue",
  "svelte",
  "css",
  "scss",
  "sass",
  "less",
  "md",
  "mdx",
  "markdown",
  "txt",
  "json",
  "csv",
  "yaml",
  "yml",
  "xml",
  "toml",
  "html",
  "svg",
  "webmanifest",
]);
const HASH_MAX_BYTES = 25 * 1024 * 1024;
const MAX_ENTRIES = 40000;

export function excludedFileReason(name) {
  for (const [re, reason] of EXCLUDED_FILE_RULES)
    if (re.test(name)) return reason;
  return null;
}

const sortByName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function fingerprint(abs, ext, size) {
  if (size > HASH_MAX_BYTES) return undefined;
  let data;
  try {
    data = fs.readFileSync(abs);
  } catch {
    return undefined;
  }

  if (TEXT_EXT.has(ext))
    data = Buffer.from(data.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
  return crypto.createHash("sha1").update(data).digest("hex").slice(0, 16);
}

export function scanProject(rootDir, { mtimes = false } = {}) {
  const skipped = { "not in allowlist": 0, "excluded folder": 0, symlink: 0 };
  let count = 0;

  const walk = (relDir) => {
    const abs = path.join(rootDir, ...relDir.split("/").filter(Boolean));
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return [];
    }
    entries.sort(sortByName);

    const dirs = [];
    const files = [];
    for (const e of entries) {
      const name = e.name;
      const rel = relDir ? `${relDir}/${name}` : name;

      if (e.isSymbolicLink()) {
        skipped.symlink++;
        continue;
      }
      if (rel === OUTPUT_PREFIX || rel.startsWith(`${OUTPUT_PREFIX}/`))
        continue;

      if (e.isDirectory()) {
        if (EXCLUDED_DIRS.has(name)) {
          skipped["excluded folder"]++;
          continue;
        }
        if (relDir === "" && !ALLOWED_TOP_DIRS.has(name)) {
          skipped["not in allowlist"]++;
          continue;
        }
        if (++count > MAX_ENTRIES)
          throw new Error(
            `more than ${MAX_ENTRIES} entries: refusing to continue`,
          );
        const children = walk(rel);
        if (
          children.length === 0 &&
          (rel === OUTPUT_PREFIX || OUTPUT_PREFIX.startsWith(`${rel}/`))
        )
          continue;
        dirs.push({
          id: `d:${rel}`,
          name,
          path: rel,
          type: "directory",
          children,
        });
      } else if (e.isFile()) {
        const reason = excludedFileReason(name);
        if (reason) {
          skipped[reason] = (skipped[reason] || 0) + 1;
          continue;
        }
        if (relDir === "" && !ROOT_FILE_ALLOW.test(name)) {
          skipped["not in allowlist"]++;
          continue;
        }
        if (++count > MAX_ENTRIES)
          throw new Error(
            `more than ${MAX_ENTRIES} entries: refusing to continue`,
          );
        let stat;
        try {
          stat = fs.statSync(path.join(abs, name));
        } catch {
          continue;
        }
        const ext = extensionOf(name);
        const node = {
          id: `f:${rel}`,
          name,
          path: rel,
          type: "file",
          extension: ext,
          size: stat.size,
          category: categoryOf(rel, name),
        };
        const hash = fingerprint(path.join(abs, name), ext, stat.size);
        if (hash) node.hash = hash;
        if (mtimes) node.modified = new Date(stat.mtimeMs).toISOString();
        files.push(node);
      }
    }
    return [...dirs, ...files];
  };

  return {
    root: {
      id: "d:",
      name: path.basename(rootDir),
      path: "",
      type: "directory",
      children: walk(""),
    },
    skipped,
  };
}

export function flattenFiles(root) {
  const files = [];
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (n.type === "file") files.push(n);
    else for (const c of n.children) stack.push(c);
  }
  return files;
}

export function computeTreeHash(root) {
  const lines = [
    `scanner:${SCANNER_VERSION}`,
    `schema:${SCHEMA_VERSION}`,
    `analyzer:${ANALYZER}`,
  ];
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (n.path !== "")
      lines.push(
        n.type === "directory"
          ? `d|${n.path}`
          : `f|${n.path}|${n.hash || `size:${n.size}`}`,
      );
    if (n.children) for (const c of n.children) stack.push(c);
  }
  lines.sort();
  return crypto.createHash("sha1").update(lines.join("\n")).digest("hex");
}

function countTree(root) {
  let files = 0;
  let directories = 0;
  let bytes = 0;
  const stack = [...root.children];
  while (stack.length) {
    const n = stack.pop();
    if (n.type === "directory") {
      directories++;
      stack.push(...n.children);
    } else {
      files++;
      bytes += n.size;
    }
  }
  return { files, directories, bytes };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

const pad = (n) => String(n).padStart(3, "0");

function writeDependencies(rootDir, tree, depsFile, buildId, generatedAt) {
  const result = analyzeDependencies({ rootDir, files: flattenFiles(tree) });
  const out = {
    schemaVersion: SCHEMA_VERSION,
    buildId,
    generatedAt,
    analyzer: ANALYZER,
    analyzed: result.analyzed,
    edges: result.edges,
    external: result.external,
    metrics: result.metrics,
  };
  if (!validateDependencies(out).ok)
    throw new Error("the scanner produced an invalid dependencies file");
  writeJson(depsFile, out);
  return result.metrics;
}

export function generate(options = {}) {
  const rootDir = path.resolve(options.root || process.cwd());
  const outDir = path.resolve(
    options.out || path.join(rootDir, "public", ...DATA_DIR.split("/")),
  );
  const keep = Math.max(1, Number(options.keep) || 12);
  const log = options.quiet ? () => {} : (msg) => console.log(msg);

  let packageName = path.basename(rootDir);
  const pkg = readJson(path.join(rootDir, "package.json"));
  if (pkg && typeof pkg.name === "string" && pkg.name)
    packageName = pkg.name.slice(0, 60);

  const { root: tree, skipped } = scanProject(rootDir, {
    mtimes: !!options.mtimes,
  });
  tree.name = packageName;
  const treeHash = computeTreeHash(tree);
  const totals = countTree(tree);

  const currentFile = path.join(outDir, "current.json");
  const previousFile = path.join(outDir, "previous.json");
  const depsFile = path.join(outDir, "dependencies.json");
  const histDir = path.join(outDir, "history");
  const indexFile = path.join(histDir, "index.json");

  const existingRaw = readJson(currentFile);
  const existing = existingRaw ? validateManifest(existingRaw) : { ok: false };
  const sameTree = existing.ok && existing.manifest.treeHash === treeHash;
  const depsOk =
    options.deps === false ||
    (fs.existsSync(depsFile) && validateDependencies(readJson(depsFile)).ok);

  if (sameTree && depsOk) {
    log(
      `architecture unchanged (${existing.manifest.buildId}): ${totals.files} files, ${totals.directories} folders`,
    );
    return { changed: false, manifest: existing.manifest, totals, skipped };
  }
  if (sameTree && !depsOk && !options.check) {
    const metrics = writeDependencies(
      rootDir,
      tree,
      depsFile,
      existing.manifest.buildId,
      existing.manifest.generatedAt,
    );
    log(
      `dependencies regenerated for ${existing.manifest.buildId} (${metrics.confirmed} confirmed, ${metrics.inferred} inferred, ${metrics.unresolved} unresolved)`,
    );
    return {
      changed: false,
      manifest: existing.manifest,
      totals,
      skipped,
      metrics,
    };
  }
  if (options.check) {
    log(
      "architecture manifest is out of date. Run: node scripts/generate-architecture.mjs",
    );
    return { changed: true, check: true, totals, skipped };
  }

  const indexRaw = readJson(indexFile);
  const knownSeqs = [];
  if (existing.ok) knownSeqs.push(existing.manifest.seq);
  if (indexRaw && Array.isArray(indexRaw.builds))
    for (const b of indexRaw.builds)
      if (Number.isInteger(b.seq)) knownSeqs.push(b.seq);
  const seq = (knownSeqs.length ? Math.max(...knownSeqs) : 0) + 1;
  const buildId = `build-${pad(seq)}-${treeHash.slice(0, 8)}`;

  const draft = {
    schemaVersion: SCHEMA_VERSION,
    projectName: packageName,
    buildId,
    seq,
    treeHash,
    generatedAt: new Date().toISOString(),
    previousBuildId: existing.ok ? existing.manifest.buildId : null,
    changes: null,
    totals,
    root: tree,
  };

  const checked = validateManifest(draft);
  if (!checked.ok)
    throw new Error(
      `the scanner produced an invalid manifest: ${checked.errors[0].message}`,
    );

  let comparison = null;
  if (existing.ok) {
    comparison = compareManifests(existing.manifest, checked.manifest);
    const s = comparison.summary;
    draft.changes = {
      added: s.added + s.addedDirs,
      removed: s.removed + s.removedDirs,
      modified: s.modified,
      renamed: s.renamed,
    };
  }

  writeJson(path.join(histDir, `build-${pad(seq)}.json`), draft);
  if (existingRaw && existing.ok) writeJson(previousFile, existingRaw);
  writeJson(currentFile, draft);

  const builds = [];
  if (indexRaw && Array.isArray(indexRaw.builds)) {
    for (const b of indexRaw.builds) {
      if (
        b &&
        typeof b.file === "string" &&
        /^build-\d{3,}\.json$/.test(b.file) &&
        Number.isInteger(b.seq) &&
        fs.existsSync(path.join(histDir, b.file))
      )
        builds.push(b);
    }
  }
  builds.push({
    buildId,
    seq,
    generatedAt: draft.generatedAt,
    treeHash,
    file: `build-${pad(seq)}.json`,
    files: totals.files,
    directories: totals.directories,
    bytes: totals.bytes,
    changes: draft.changes,
  });
  builds.sort((a, b) => a.seq - b.seq);
  while (builds.length > keep) {
    const old = builds.shift();
    try {
      fs.unlinkSync(path.join(histDir, old.file));
    } catch {
      /* already gone */
    }
  }
  writeJson(indexFile, { schemaVersion: SCHEMA_VERSION, builds });

  const depsInfo =
    options.deps !== false
      ? writeDependencies(rootDir, tree, depsFile, buildId, draft.generatedAt)
      : null;

  log(
    `architecture ${existing.ok ? "updated" : "created"} (${buildId}): ${totals.files} files, ${totals.directories} folders`,
  );
  if (draft.changes) {
    const c = draft.changes;
    log(
      `  since ${draft.previousBuildId}: +${c.added} new, ${c.modified} modified, ${c.renamed} renamed, ${c.removed} removed`,
    );
  }
  if (depsInfo) {
    log(
      `  dependencies: ${depsInfo.confirmed} confirmed, ${depsInfo.inferred} inferred, ${depsInfo.unresolved} unresolved, ${depsInfo.cycles.length} cycle(s)`,
    );
  }
  const skippedTotal = Object.values(skipped).reduce((a, b) => a + b, 0);
  if (skippedTotal) {
    log(
      `  skipped ${skippedTotal} item(s): ` +
        Object.entries(skipped)
          .filter(([, n]) => n)
          .map(([k, n]) => `${n} ${k}`)
          .join(", "),
    );
  }
  return {
    changed: true,
    manifest: checked.manifest,
    totals,
    skipped,
    comparison,
    metrics: depsInfo,
  };
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") opts.root = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--keep") opts.keep = argv[++i];
    else if (a === "--mtimes") opts.mtimes = true;
    else if (a === "--no-deps") opts.deps = false;
    else if (a === "--check") opts.check = true;
    else if (a === "--quiet") opts.quiet = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else {
      console.error(`unknown option: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      fs
        .readFileSync(fileURLToPath(import.meta.url), "utf8")
        .split("*/")[0]
        .replace(/^#!.*\n/, "")
        .replace(/^\/\* ?/, ""),
    );
    process.exit(0);
  }
  try {
    const result = generate(opts);
    if (opts.check && result.changed) process.exit(1);
  } catch (e) {
    console.error(`architecture scan failed: ${e.message}`);
    process.exit(1);
  }
}
