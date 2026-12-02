import fs from "node:fs";
import path from "node:path";
import { computeMetrics } from "../../src/lib/organism/graph.js";

export const ANALYZER = "static-text-v1";

const JS_EXT = new Set(["js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx"]);
const ANALYZED_EXT = new Set([...JS_EXT, "astro", "css", "scss"]);
const MAX_ANALYZE_BYTES = 1.5 * 1024 * 1024;

export function stripJsComments(src) {
  let out = "";
  const n = src.length;
  let i = 0;
  let state = "code"; // code | sq | dq | tpl
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (state === "code") {
      if (c === "/" && d === "/") {
        while (i < n && src[i] !== "\n") {
          out += " ";
          i++;
        }
        continue;
      }
      if (c === "/" && d === "*") {
        out += "  ";
        i += 2;
        while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
          out += src[i] === "\n" ? "\n" : " ";
          i++;
        }
        out += "  ";
        i += 2;
        continue;
      }
      if (c === "'") state = "sq";
      else if (c === '"') state = "dq";
      else if (c === "`") state = "tpl";
      out += c;
      i++;
      continue;
    }
    if (c === "\\") {
      out += c + (d === undefined ? "" : d);
      i += 2;
      continue;
    }
    if (
      (state === "sq" && c === "'") ||
      (state === "dq" && c === '"') ||
      (state === "tpl" && c === "`")
    ) {
      state = "code";
    } else if ((state === "sq" || state === "dq") && c === "\n") {
      state = "code";
    }
    out += c;
    i++;
  }
  return out;
}

const stripCssComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, " ");

function splitAstro(text) {
  let front = "";
  let rest = text;
  const m = text.match(/^\s*---\r?\n([\s\S]*?)\r?\n---/);
  if (m) {
    front = m[1];
    rest = text.slice(m[0].length);
  }
  const scripts = [];
  rest = rest.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (all, attrs, body) => {
      if (!/type\s*=\s*["']application\/(?:ld\+)?json/i.test(attrs))
        scripts.push(body);
      return " ";
    },
  );
  const styles = [];
  rest = rest.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (all, body) => {
    styles.push(body);
    return " ";
  });
  rest = rest.replace(/<!--[\s\S]*?-->/g, " ");
  return { js: [front, ...scripts], css: styles, markup: rest };
}

const RE = {
  worker:
    /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*(['"])([^'"\n]+)\1\s*,\s*import\.meta\.url/g,
  importFrom: /\bimport\s+(?:type\s+)?[^'"`;()]*?\bfrom\s*(['"])([^'"\n]+)\1/g,
  importSide: /\bimport\s*(['"])([^'"\n]+)\1/g,
  exportFrom: /\bexport\s+(?:type\s+)?[^'"`;()]*?\bfrom\s*(['"])([^'"\n]+)\1/g,
  dynamic: /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  require: /\brequire\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  urlMeta: /new\s+URL\s*\(\s*(['"])([^'"\n]+)\1\s*,\s*import\.meta\.url\s*\)/g,
  locationHref: /\blocation\.href\s*=\s*(['"])(\/[^'"$`\n]*)\1/g,
  cssImport: /@import\s+(?:url\(\s*)?(['"])([^'"\n]+)\1/g,
  cssUrl: /url\(\s*(['"]?)([^'")\s]+)\1\s*\)/g,
  attr: /\b(?:href|src|poster|action)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
};

function matches(re, text, group = 2) {
  const out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) out.push(m[group]);
  return out;
}

function referencesInJs(code) {
  const text = stripJsComments(code);
  const refs = [];
  for (const spec of matches(RE.worker, text))
    refs.push({ spec, kind: "worker" });
  for (const spec of matches(RE.importFrom, text))
    refs.push({ spec, kind: "import" });
  for (const spec of matches(RE.importSide, text))
    refs.push({ spec, kind: "import" });
  for (const spec of matches(RE.exportFrom, text))
    refs.push({ spec, kind: "export-from" });
  for (const spec of matches(RE.dynamic, text))
    refs.push({ spec, kind: "dynamic-import" });
  for (const spec of matches(RE.require, text))
    refs.push({ spec, kind: "require" });
  for (const spec of matches(RE.urlMeta, text))
    refs.push({ spec, kind: "url" });
  for (const spec of matches(RE.locationHref, text))
    refs.push({ spec, kind: "link" });
  const calls = (text.match(/\bimport\s*\(/g) || []).length;
  const literal = matches(RE.dynamic, text).length;
  const computed = Math.max(0, calls - literal);
  return { refs, computed };
}

function referencesInCss(code) {
  const text = stripCssComments(code);
  const refs = [];
  for (const spec of matches(RE.cssImport, text))
    refs.push({ spec, kind: "css-import" });
  for (const spec of matches(RE.cssUrl, text)) {
    if (!/^(data:|#)/i.test(spec)) refs.push({ spec, kind: "asset" });
  }
  return refs;
}

const TRY_EXT = [
  "",
  ".js",
  ".mjs",
  ".ts",
  ".mts",
  ".astro",
  ".css",
  ".json",
  ".jsx",
  ".tsx",
  ".cjs",
];

function findFile(base, files) {
  if (files.has(base)) return base;
  const swaps = {
    ".js": [".ts", ".tsx", ".mts"],
    ".mjs": [".mts"],
    ".jsx": [".tsx"],
  };
  const ext = path.posix.extname(base);
  if (swaps[ext]) {
    const stem = base.slice(0, -ext.length);
    for (const e of swaps[ext]) if (files.has(stem + e)) return stem + e;
  }
  for (const e of TRY_EXT) if (e && files.has(base + e)) return base + e;
  for (const e of TRY_EXT)
    if (e && files.has(`${base}/index${e}`)) return `${base}/index${e}`;
  return null;
}

function resolveRoute(urlPath, files) {
  const p = urlPath.replace(/\/+$/, "");
  const stems =
    p === "" ? ["src/pages/index"] : [`src/pages${p}`, `src/pages${p}/index`];
  for (const stem of stems) {
    for (const e of [".astro", ".md", ".mdx", ".html"])
      if (files.has(stem + e)) return stem + e;
  }
  return null;
}

const cleanSpec = (s) => s.replace(/[?#].*$/, "");
const isUrlLike = (s) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s);

export function analyzeDependencies({ rootDir, files }) {
  const fileSet = new Set(files.map((f) => f.path));
  const edges = [];
  const seen = new Set();
  const external = {};
  const analyzed = [];

  const add = (from, to, kind, confidence, specifier) => {
    const key = `${from}\0${to}\0${kind}\0${specifier}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({
      from,
      to,
      kind,
      confidence,
      specifier: specifier.slice(0, 160),
    });
  };
  const addExternal = (from, spec) => {
    (external[from] = external[from] || new Set()).add(spec.slice(0, 120));
  };

  for (const f of files) {
    if (!ANALYZED_EXT.has(f.extension)) continue;
    const abs = path.join(rootDir, ...f.path.split("/"));
    let text;
    try {
      if (fs.statSync(abs).size > MAX_ANALYZE_BYTES) continue;
      text = fs.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    analyzed.push(f.path);
    const dir = path.posix.dirname(f.path);

    let js = [];
    let css = [];
    let markup = "";
    if (f.extension === "astro") {
      const parts = splitAstro(text);
      js = parts.js;
      css = parts.css;
      markup = parts.markup;
    } else if (f.extension === "css" || f.extension === "scss") {
      css = [text];
    } else {
      js = [text];
    }

    const refs = [];
    let computed = 0;
    for (const code of js) {
      const r = referencesInJs(code);
      refs.push(...r.refs);
      computed += r.computed;
    }
    for (const code of css) refs.push(...referencesInCss(code));

    for (const re of [RE.attr]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(markup))) {
        const value = m[1] !== undefined ? m[1] : m[2];
        if (
          !value ||
          /[{}$]/.test(value) ||
          isUrlLike(value) ||
          value.startsWith("#")
        )
          continue;
        refs.push({ spec: value, kind: "attr" });
      }
    }

    for (const ref of refs) {
      const raw = ref.spec;
      const spec = cleanSpec(raw);
      if (!spec) continue;

      if (ref.kind === "attr" || ref.kind === "link") {
        let target = null;
        const absolute = spec.startsWith("/");
        const rel = spec.startsWith("./") || spec.startsWith("../");
        if (!absolute && !rel) continue;
        const ext = path.posix.extname(spec);
        if (ext && ext !== ".html") {
          const candidate = absolute
            ? `public${spec}`
            : path.posix.normalize(path.posix.join(dir, spec));
          if (fileSet.has(candidate))
            add(f.path, candidate, "asset", "inferred", raw);
          else add(f.path, null, "asset", "unresolved", raw);
        } else if (absolute) {
          target = resolveRoute(spec, fileSet);
          if (target) add(f.path, target, "link", "inferred", raw); // a link to a page that is not a plain file is simply skipped
        }
        continue;
      }

      if (ref.kind === "asset") {
        if (isUrlLike(spec)) continue;
        const candidate = spec.startsWith("/")
          ? `public${spec}`
          : path.posix.normalize(path.posix.join(dir, spec));
        if (fileSet.has(candidate))
          add(f.path, candidate, "asset", "inferred", raw);
        else add(f.path, null, "asset", "unresolved", raw);
        continue;
      }

      if (
        isUrlLike(spec) &&
        !spec.startsWith("node:") &&
        !spec.startsWith("astro:")
      ) {
        addExternal(f.path, spec);
        continue;
      }
      if (/^(?:node:|astro:|virtual:)/.test(spec)) {
        addExternal(f.path, spec);
        continue;
      }
      if (spec.startsWith("@/") || spec.startsWith("~/")) {
        add(f.path, null, ref.kind, "unresolved", raw); // an alias this analyzer cannot expand
        continue;
      }
      if (!spec.startsWith(".") && !spec.startsWith("/")) {
        addExternal(f.path, spec); // a package from node_modules
        continue;
      }
      const base = spec.startsWith("/")
        ? fileSet.has(`public${spec}`)
          ? `public${spec}`
          : `src${spec}`
        : path.posix.normalize(path.posix.join(dir, spec));
      if (base.startsWith("..")) {
        add(f.path, null, ref.kind, "unresolved", raw);
        continue;
      }
      const hit = findFile(base, fileSet);
      if (hit) add(f.path, hit, ref.kind, "confirmed", raw);
      else add(f.path, null, ref.kind, "unresolved", raw);
    }

    if (computed > 0)
      add(
        f.path,
        null,
        "dynamic-import",
        "unresolved",
        `(computed path, ${computed}x)`,
      );
  }

  edges.sort((a, b) =>
    a.from !== b.from
      ? a.from < b.from
        ? -1
        : 1
      : (a.to || "") !== (b.to || "")
        ? (a.to || "") < (b.to || "")
          ? -1
          : 1
        : a.kind < b.kind
          ? -1
          : a.kind > b.kind
            ? 1
            : 0,
  );
  analyzed.sort();
  const externalOut = {};
  for (const k of Object.keys(external).sort())
    externalOut[k] = [...external[k]].sort();

  const deps = { edges, external: externalOut, analyzed };
  const metrics = computeMetrics(deps, analyzed);
  return { ...deps, metrics };
}
