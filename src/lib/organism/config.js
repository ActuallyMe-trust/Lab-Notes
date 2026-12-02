export const SCHEMA_VERSION = 1; // bump when the manifest shape changes
export const SCANNER_VERSION = 1; // bump when the scanner's logic changes (forces a fresh scan)

export const DATA_DIR = "data/architecture";

export const LIMITS = {
  maxNodes: 30000,
  maxDepth: 40,
  maxNameLength: 200,
  maxBytes: 12 * 1024 * 1024,
  maxEdges: 120000,
};

export const CATEGORIES = [
  "config",
  "source",
  "style",
  "content",
  "doc",
  "asset",
  "data",
  "other",
];

/* Source previews are OFF. The manifest holds metadata and paths only.
   If previews are ever added, list the exact approved paths here. */
export const PREVIEW_ALLOWLIST = [];

const SOURCE_EXT = new Set([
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
]);
const STYLE_EXT = new Set(["css", "scss", "sass", "less", "styl"]);
const ASSET_EXT = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "avif",
  "svg",
  "ico",
  "bmp",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "ogg",
  "wav",
  "flac",
  "mp4",
  "webm",
  "mov",
  "pdf",
  "zip",
  "jsdos",
  "wad",
  "gz",
  "wasm",
]);
const DATA_EXT = new Set(["json", "csv", "tsv", "yaml", "yml", "xml", "toml"]);

const CONFIG_NAMES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "render.yaml",
  "netlify.toml",
  "vercel.json",
  "dockerfile",
  "tsconfig.json",
  "jsconfig.json",
  "robots.txt",
  "_headers",
  "_redirects",
]);

export function extensionOf(name) {
  const i = name.lastIndexOf(".");
  if (i <= 0) return "";
  return name.slice(i + 1).toLowerCase();
}

/* what kind of thing is this file? */
export function categoryOf(path, name) {
  const lower = name.toLowerCase();
  const ext = extensionOf(name);

  if (CONFIG_NAMES.has(lower)) return "config";
  if (/^tsconfig.*\.json$/.test(lower)) return "config";
  if (/\.config\.(js|mjs|cjs|ts|mts|json)$/.test(lower)) return "config";
  if (lower.startsWith(".") && ext === "") return "config"; // .gitignore, .prettierrc, .editorconfig ...

  if (SOURCE_EXT.has(ext)) return "source";
  if (STYLE_EXT.has(ext)) return "style";
  if (ext === "md" || ext === "mdx" || ext === "markdown") {
    return path.startsWith("src/content/") ? "content" : "doc";
  }
  if (ext === "txt" || ext === "rst") return "doc";
  if (ASSET_EXT.has(ext)) return "asset";
  if (DATA_EXT.has(ext)) return "data";
  return "other";
}

export function humanSize(bytes) {
  if (typeof bytes !== "number" || !isFinite(bytes) || bytes < 0)
    return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function categoryLabel(category) {
  return (
    {
      config: "configuration",
      source: "source code",
      style: "stylesheet",
      content: "written content",
      doc: "document",
      asset: "static asset",
      data: "data file",
      other: "other file",
    }[category] || "file"
  );
}
