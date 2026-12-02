---
title: "The Anatomical Web (POC-017): A Slime That Turns Into the Website's Own Anatomy"
status: experimenting
pubDate: 2026-12-02
tags: ["astro", "javascript", "canvas", "svg", "visualization", "web-worker", "build-time", "experiment", "documentation", "poc-017"]
summary: "Every part of POC-017 explained down to the small details: the scanner, the manifest, build comparison, dependency analysis, layout, the slime, the transformation, the drawing, the safety rules, and an honest account of what is verified and what is not."
---

- **Date:** 2026-12-02
- **Project:** POC-017, The Anatomical Web (another experiment in the lab)
- **Idea and direction:** Stella Jane (@astrid.serenova)
- **Code:** Stella Jane (@astrid.serenova)
- **Stack:** Astro, JavaScript (ES modules), HTML5 Canvas 2D, SVG, CSS, a Web Worker, and a Node.js build-time script
- **Status:** experimenting (the logic is built and tested, the page itself is not written yet, see section 2)
- **Planned route:** `/organism/`

> Preface: this note explains the whole project down to the small constants. It is written so that someone who has never seen the code could rebuild it, or find the one number to change. It also says plainly which parts have been tested and which have not, because "written" and "verified" are different words.

---

## 1. What This Is

The Anatomical Web is a page on this website with a small pixel-art slime in the middle of it.

The slime blinks, breathes, squashes, wobbles, follows the cursor with its eyes and blows bubbles. Poke it enough and it gets agitated. Poke it once too often and it comes apart: its body stretches into tendrils, breaks into thousands of pixels, and the pixels fly outward and become the branches of a tree. The tree is not a drawing. It is the real file and folder structure of this very website, read from the project at build time.

The slime's old body becomes the root of the tree. Directories are branches. Files are the tips. Click a branch and it opens. Click a file and a panel describes it. Collapse the tree and the pixels fly back and the slime re-forms.

Two ideas sit underneath the cuteness:

1. **A static website can know its own structure.** A browser can never look at the private project folder after deployment, so the project writes a description of itself while it is being built, and the page reads that description. The scanner is the bridge between the private project and the public picture.
2. **The creature is the interface.** It is not a mascot next to a file explorer. It is the explorer.

The experiment deliberately has two faces. Outside: a soft, harmless blob. Inside: a branching, slightly unsettling organism made of real files.

---

## 2. Status at a Glance

This is the honest table. Everything else in the note describes the design and the code as written, and this table says how far each part has been checked.

| Part | Written | Checked how | Checked result |
|---|---|---|---|
| Shared settings (`config.js`) | yes | Node tests | passed |
| Manifest validation and loading (`manifest.js`) | yes | Node tests | passed |
| Build comparison (`comparison.js`) | yes | Node tests | passed |
| Dependency graph logic (`graph.js`) | yes | Node tests | passed |
| Tree layout (`tree-layout.js`) | yes | Node tests | passed |
| Worker serialization (`layout-serialize.js`) | yes | Node test, round trip | passed |
| Architecture scanner (`generate-architecture.mjs`) | yes | Node tests on throw-away fake projects | passed |
| Dependency analyzer (`dependencies.mjs`) | yes | Node tests on throw-away fake projects | passed |
| State machine (`OrganismMachine`) | yes | Node tests | passed |
| Slime (`creature.js`) | yes | syntax check only | not run in a browser |
| Transformation particles and camera (`Transformation`) | yes | syntax check only | not run in a browser |
| Pan and zoom (`panzoom.js`) | yes | syntax check only | not run in a browser |
| SVG renderer (`tree-renderer.js`) | yes | syntax check only | not run in a browser |
| Inspection panel (`inspector.js`) | yes | syntax check only | not run in a browser |
| Layout client and worker | yes | syntax check, plus the serialization test | not run in a browser |
| Controller (`app.js`) | yes | syntax check only | not run in a browser |
| The page (`index.astro`) | **no** | n/a | does not exist yet |
| The four Astro components | **no** | n/a | do not exist yet |
| The stylesheet (`organism.css`) | **no** | n/a | does not exist yet |

The total in the shipped test file is **151 checks, all passing**. They cover everything marked "Node tests" above. Nothing that draws or animates has been seen on a screen yet.

Because the page, the components and the stylesheet do not exist yet, the browser modules cannot be run. The controller (`app.js`) already expects a particular set of element ids on the page. They are listed in section 15 so the missing pieces can be written to match.

---

## 3. The Seven Phases and Where Each Stands

The proposal lays the work out in seven phases. This is how each maps to what exists.

| Phase | Goal | What exists | State |
|---|---|---|---|
| I | The slime on its own | `creature.js` draws and animates it. No page yet. | code written, not run |
| II | The scanner | Complete, with history, exclusions and determinism | built and tested |
| III | Static architecture visualization | Layout is tested. The SVG renderer, pan/zoom and inspector are written. | layout tested, drawing not run |
| IV | The transformation | State machine tested. Particle choreography written. | machine tested, rest not run |
| V | Architectural history | Scanner history and the comparison are tested. The compare selector is wired in the controller. | logic tested, interface not run |
| VI | Dependency anatomy | Analyzer and graph logic tested. Dependency drawing mode is written. | logic tested, drawing not run |
| VII | Final optimization | Worker path, limits, reduced-motion and touch handling are written. Mobile testing, hosting tests and failure-state testing in a browser are not done. | partly written, not verified |

---

## 4. How the Whole Thing Fits Together

There are two times in this project, and keeping them apart is the key to understanding it.

**Build time** (on a computer, in Node.js): the scanner reads the project folder and writes JSON files.

**Run time** (in a visitor's browser): the page downloads those JSON files and draws them. Nothing at run time ever touches the project folder.

```
BUILD TIME (Node.js)                              RUN TIME (the visitor's browser)
-------------------------------------             -------------------------------------------
the project folder                                the page /organism/
   │                                                 │
   ▼                                                 ▼
generate-architecture.mjs                         app.js (the conductor)
   │ scans allowed folders                           │ fetches the JSON files
   │ fingerprints each file                          ▼
   │ compares with the last build                 manifest.js  (checks every field)
   │ analyzes imports                                │
   ▼                                                 ├─► comparison.js   what changed since last build
public/data/architecture/                            ├─► graph.js        who depends on whom
   current.json                                      ├─► tree-layout.js  where everything goes
   previous.json                                     │       (in a Web Worker if the tree is big)
   dependencies.json                                 ├─► creature.js     the slime (canvas)
   history/index.json                                ├─► transformation.js  slime ⇄ tree (canvas)
   history/build-NNN.json                            ├─► tree-renderer.js   the anatomy (SVG)
   │                                                 └─► inspector.js    the details panel
   ▼
astro build copies public/ into the site
```

The manifest is the only thing the two sides share. The scanner knows nothing about the slime. The slime knows nothing about how files are found. That separation is deliberate: either end can be replaced without touching the other.

---

## 5. Files

```
scripts/
  generate-architecture.mjs     the scanner (Node.js, build time only)
  lib/dependencies.mjs          the dependency analyzer (Node.js, build time only)
  organism.test.mjs             the tests (151 checks, plain Node, no libraries)
src/
  lib/organism/
    config.js                   settings and small helpers shared by Node and the browser
    random.js                   seeded random numbers, easing functions
    manifest.js                 loading and checking the manifest
    comparison.js               comparing two builds
    graph.js                    the dependency graph, hubs, orphans, cycles
    tree-layout.js              turning the tree into positions
    layout-serialize.js         copying a layout to and from a Web Worker
    layout-client.js            deciding between inline layout and the worker
    creature.js                 the slime
    transformation.js           the state machine and the particle choreography
    panzoom.js                  dragging, wheel zoom, pinch zoom
    tree-renderer.js            drawing the anatomy as SVG
    inspector.js                the details panel
    app.js                      the conductor
  workers/
    layout.worker.js            the worker that computes layouts
public/data/architecture/       generated by the scanner (never edited by hand)
```

Not written yet: `src/pages/organism/index.astro`, the four components in `src/components/organism/`, and `src/styles/organism.css`.

**Why JavaScript and not TypeScript.** The proposal names TypeScript files. They are plain JavaScript modules here, each starting with `// @ts-nocheck`. No type checker was available while building, so type annotations could not be verified, and wrong ones would show red squiggles in the editor. The data shapes are documented in section 7 instead. Renaming a file to `.ts` later works, because Astro's bundler strips types without checking them.

**Shared code.** Five modules are used by both the Node scanner and the browser: `config.js`, `manifest.js`, `comparison.js`, `graph.js` and `random.js`. The scanner imports them straight from `src/lib/organism/`. That means the scanner checks its own output with the exact same validator the browser uses, and the comparison the scanner records is computed by the same code the browser runs.

---

## 6. Part A: The Scanner

### 6.1 Running it

```
node scripts/generate-architecture.mjs
```

| Option | Meaning |
|---|---|
| `--root <dir>` | the project folder (default: the current folder) |
| `--out <dir>` | where to write (default: `<root>/public/data/architecture`) |
| `--keep <n>` | how many builds to keep in history (default 12) |
| `--mtimes` | also record modification times (off by default, see 6.6) |
| `--no-deps` | skip the dependency analysis |
| `--check` | write nothing, exit with code 1 if the manifest is out of date |
| `--quiet` | print nothing except errors |
| `--help` | print the usage text |

An unknown option exits with code 2. A scan failure prints one line and exits with code 1.

The intended wiring in `package.json` is:

```json
"scripts": {
  "architecture": "node scripts/generate-architecture.mjs",
  "predev": "node scripts/generate-architecture.mjs --quiet",
  "prebuild": "node scripts/generate-architecture.mjs"
}
```

npm runs a script named `pre<something>` automatically before `<something>`. So `npm run dev` and `npm run build` both refresh the manifest first. This guarantees the manifest exists before Astro copies `public/` into the finished site.

### 6.2 What it is allowed to look at

The scanner uses an allowlist and an exclusion list together, so a mistake in one is caught by the other.

**Allowed top-level folders:** `src`, `public`, `scripts`. Every other folder at the project root (`dist`, `.astro`, `node_modules`, anything else) is ignored without being opened.

**Allowed files at the project root** (matched by name): `package.json`, `package-lock.json`, `tsconfig*.json`, `jsconfig.json`, `astro.config.*`, any `*.config.mjs/js/ts/cjs`, `README` and `README.md`, `LICENSE*`, `.gitignore`, `.prettierrc*`, `.editorconfig`, `.nvmrc`, `render.yaml`, `netlify.toml`, `vercel.json`. Any other loose file at the root is skipped and counted as "not in allowlist".

### 6.3 What it never looks at

These are skipped at every depth, inside the allowed folders too.

| Rule | What it catches |
|---|---|
| excluded folders | `node_modules`, `.git`, `.astro`, `dist`, `build`, `.vercel`, `.netlify`, `.cache`, `.parcel-cache`, `.turbo`, `.next`, `.svelte-kit`, `coverage`, `.idea`, `.vscode`, `__pycache__` |
| environment files | `.env`, `.env.local`, `.env.production` and every `.env.*` |
| keys and certificates | files ending in `.pem`, `.key`, `.pfx`, `.p12`, `.keystore`, `.jks`, `.crt`, `.cer`, `.der` |
| ssh keys | `id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, with or without `.pub` |
| credential files | `.npmrc`, `.netrc`, `.htpasswd`, `.pypirc` |
| names containing a warning word | any file name containing `secret` or `credential` |
| token files | a file whose name has `token`, `apikey` or `api-key` as a separate word, such as `api-token.js` or `access_token.txt` |
| system junk | `.DS_Store`, `Thumbs.db` |
| temporary files | `*.log`, `*.tmp`, `*.swp`, `*.bak`, and names ending in `~` |
| symbolic links | never followed, only counted |
| the scanner's own output | `public/data/architecture/` |

Two details worth knowing:

- `tokens.css` (plural, as in design tokens) is **not** excluded, but `api-token.js` is. The rule looks for the singular word.
- A folder that exists only because the scanner's output lives inside it (such as `public/data`) is treated as not existing. Without this, the second scan would see a "new" empty `public/data` folder and report a change that never happened. This was a real bug found by the tests.

The scanner prints how many items it skipped, by reason, but never prints the names of the skipped files.

### 6.4 What it writes

All inside `public/data/architecture/`:

| File | Contents |
|---|---|
| `current.json` | the latest manifest |
| `previous.json` | the manifest from the build before |
| `dependencies.json` | the relationships between files (section 9) |
| `history/index.json` | the list of saved builds |
| `history/build-001.json`, `build-002.json`, ... | one saved manifest per build |

JSON is written with one-space indentation so Git diffs stay readable.

### 6.5 What is recorded for each file, and what never is

Recorded: path, name, extension, size in bytes, category, a short content fingerprint, and optionally a modification time. For folders: path, name and children.

Never recorded: file contents. The tests check this directly: they scan a fake project containing known text and then search all the output for that text.

### 6.6 Fingerprints, and why not modification times

Each file gets a fingerprint: the first 16 hex characters of its SHA-1 hash. Files over 25 MB are not fingerprinted and fall back to their size.

Modification times are **off by default**. A Git checkout sets every file's time to "now", so times differ between a laptop and a build server and would make every file look changed on every deploy. A fingerprint of the content does not have that problem.

**Line endings.** Windows checkouts often use CRLF line endings and Linux uses LF. For text files the scanner converts CRLF to LF before hashing. The same text therefore has the same fingerprint on both systems. Text files are recognised by extension (`astro`, `js`, `ts`, `css`, `md`, `json`, `svg`, `html` and others). A test changes a file from CRLF to LF and confirms the scanner reports no change.

### 6.6.1 A privacy note about fingerprints

A fingerprint does not reveal a file's content. It does allow someone to check a guess about the content, because they could hash their guess and compare. For ordinary source files this is harmless. For anything you would not want confirmed, exclude it.

### 6.7 Build identity

Each build has:

- `seq`: a counter, 1, 2, 3 ... It continues from the highest number found in either `current.json` or the history index, so a damaged file cannot make numbering restart.
- `treeHash`: a SHA-1 over a sorted list of lines describing the tree.
- `buildId`: written `build-NNN-xxxxxxxx`, the sequence number plus the first 8 characters of the tree hash, for example `build-007-a3f19c0e`.

The lines that go into the tree hash:

```
scanner:1
schema:1
analyzer:static-text-v1
d|src/pages
f|src/pages/index.astro|9c1f4a2b77d03e55
f|public/big-video.mp4|size:81920000
```

Three things are deliberately not in it: file sizes (they vary with line endings), times, and the generation date. Directories appear as `d|path`. A file appears with its fingerprint, or with `size:N` if it was too large to fingerprint. The three version lines at the top mean that improving the scanner or the analyzer changes the hash, which forces a fresh scan.

### 6.8 When nothing changed

The scanner is **idempotent**. If the tree hash equals the hash in `current.json` (and the dependency file exists and is valid), it prints `architecture unchanged` and writes nothing. The tests confirm that the file's contents and even its modification time are untouched.

Special case: if the tree is unchanged but `dependencies.json` is missing or damaged, only that file is rebuilt. No new build number is created.

`--check` runs the same comparison and exits with code 1 instead of writing. This is useful in an automated check that nobody forgot to commit the manifest.

### 6.9 History

When the tree does change:

1. The new manifest is saved as `history/build-NNN.json`.
2. The old `current.json` is copied to `previous.json`.
3. `current.json` is replaced with the new manifest.
4. `history/index.json` gains an entry (build id, number, date, tree hash, file name, totals and the change counts) and is trimmed to the newest `--keep` builds. The files of trimmed builds are deleted.
5. `dependencies.json` is regenerated for the new build.

The scanner also records a summary of what changed in the new manifest itself, in the `changes` field: counts of added, removed, modified and renamed items compared with the previous build. It computes this with the same `compareManifests` function the browser uses.

### 6.10 Safe writing and recovery

- Every file is written to a temporary name first and then renamed into place, so a crash can never leave a half-written manifest. The tests confirm no temporary files are left behind.
- A damaged `current.json` (not valid JSON, or failing validation) is treated as if it did not exist, and numbering continues from the history index.
- A damaged `history/index.json` is rebuilt from scratch without crashing.
- The scanner validates its own output with the browser's validator before writing anything. If it ever produced an invalid manifest, it stops with an error instead of publishing it.
- Hard limit: more than 40,000 entries stops the scan.

### 6.11 Git and the host (important for history)

A host such as Render builds from a clean copy of the repository. It has no memory of earlier builds. If the files in `public/data/architecture/` are not committed, every deploy starts at build 1 with no previous build, and the change indicators would never show anything.

So to keep history, **commit the `public/data/architecture/` folder**. Run `npm run architecture` locally, commit the result, and push. On the host, `prebuild` runs the scanner again, finds the tree hash identical to the committed one, and changes nothing.

If the host's tree is different from the committed one (for example, a file that exists only on your computer and is not in the repository), the host's scan creates a new build in the host's copy. That build is published, but it is lost after the deploy because nothing commits it.

---

## 7. The Manifest

### 7.1 Top-level fields

| Field | Type | Meaning |
|---|---|---|
| `schemaVersion` | whole number | the shape version, currently 1 |
| `projectName` | text | from `package.json`'s `name`, else the folder name |
| `buildId` | text | for example `build-007-a3f19c0e` |
| `seq` | whole number | the build counter |
| `treeHash` | text | the tree fingerprint from 6.7 |
| `generatedAt` | text | the date and time the build was made, ISO format |
| `previousBuildId` | text or null | the build before this one |
| `changes` | object or null | `added`, `removed`, `modified`, `renamed` counts since the previous build |
| `totals` | object | `files`, `directories`, `bytes` |
| `root` | directory node | the tree |

### 7.2 Node fields

| Field | Files | Directories | Meaning |
|---|---|---|---|
| `id` | yes | yes | `f:` plus the path for files, `d:` plus the path for directories. The root is `d:` |
| `name` | yes | yes | the file or folder name |
| `path` | yes | yes | the path from the project root, always with forward slashes. The root's path is the empty text |
| `type` | yes | yes | `file` or `directory` |
| `extension` | yes | no | lowercase, without the dot. Empty for dotfiles such as `.gitignore` |
| `size` | yes | no | bytes |
| `category` | yes | no | one of the eight categories below |
| `hash` | yes, if known | no | the fingerprint |
| `modified` | only with `--mtimes` | no | ISO date and time |
| `children` | no | yes | the contents. Directories first, then files, each sorted by name |

Ids are stable: they come from the path and the type, so the same file keeps the same id between builds.

### 7.3 Categories

| Category | Rule |
|---|---|
| `config` | exact names such as `package.json`, `tsconfig*.json`, `render.yaml`, `netlify.toml`, `vercel.json`, `robots.txt`; anything matching `*.config.js/mjs/cjs/ts/mts/json`; any dotfile with no extension |
| `source` | extensions `astro`, `js`, `mjs`, `cjs`, `ts`, `mts`, `cts`, `jsx`, `tsx`, `vue`, `svelte` |
| `style` | `css`, `scss`, `sass`, `less`, `styl` |
| `content` | `md`, `mdx`, `markdown` under `src/content/` |
| `doc` | `md`, `mdx`, `markdown` anywhere else, plus `txt` and `rst` |
| `asset` | images, fonts, audio, video, `pdf`, `zip`, `jsdos`, `wad`, `gz`, `wasm` |
| `data` | `json`, `csv`, `tsv`, `yaml`, `yml`, `xml`, `toml` that are not configuration |
| `other` | everything else |

Checks happen in that order, so `package.json` is `config`, not `data`.

### 7.4 What the browser checks before using a manifest

The manifest is a file from the network, so it is never trusted. `validateManifest` builds a fresh, sanitized copy and refuses the whole thing if anything is wrong. It never throws.

| Check | Refused when |
|---|---|
| shape | not an object, `root` missing, or `root` not a directory |
| version | `schemaVersion` missing, below 1, or **newer** than the page understands (a separate error, `newer-schema`) |
| names | empty, over 200 characters, containing a slash, backslash or control character, or equal to `.` or `..` |
| duplicates | two entries with the same name in one directory |
| paths | a stated `path` that does not match the entry's actual position (this blocks tricks like `etc/passwd`) |
| node type | anything other than `file` or `directory` |
| size limit | more than 30,000 entries |
| depth limit | deeper than 40 levels |
| bad numbers | a size that is not a finite number is quietly changed to 0, never `NaN` |
| bad fingerprints | a `hash` that is not 6 to 64 hexadecimal characters is dropped |
| totals | if stated totals do not match the tree, a **warning** (not an error) is recorded and the real counts are used |

The tree is walked with an explicit stack, not recursion, so a very deep or very wide manifest cannot overflow the call stack.

Loading adds more protection (`fetchJson`): an 8 second timeout, a 12 MB size cap (checked from the header and again from the text), clear error codes (`network`, `http`, `too-large`, `parse`), and a `cache: no-cache` request so a fresh build is never hidden behind a stale copy.

### 7.5 The history index

`history/index.json` only accepts entries whose `file` matches `build-` followed by three or more digits and `.json`. Anything else, such as `../../etc/passwd` or a full web address, is silently dropped, so the index can never point the page at another address. At most 200 entries are read.

---

## 8. Part B: Comparing Builds

### 8.1 The statuses

Every path in the new build gets exactly one status.

| Status | Meaning | Applies to |
|---|---|---|
| `added` | new in this build | files and directories |
| `modified` | the content changed (the fingerprint is different) | files |
| `renamed` | the same content turned up under a new path | files |
| `removed` | existed before and is gone | listed as a "ghost", not part of the current tree |
| `changed` | otherwise unchanged, but something inside it changed | directories |
| `unchanged` | nothing happened | files and directories |

### 8.2 The algorithm

1. Index both manifests by path.
2. For each path in the new build: not in the old one means `added`. In both and a file: compare fingerprints (or sizes if there are no fingerprints) to decide `modified` or `unchanged`. In both and a directory: `unchanged` for now.
3. For each path only in the old build: it is a removed item.
4. **Renames.** Group removed files by `fingerprint|size`, then for each added file with the same key, pair it with a removed file. Prefer a candidate with the same file name, otherwise take the first. The new path becomes `renamed` with a record of where it came from. The old path is not shown as a ghost.
5. **Ghosts.** Only the top-most removed item under a surviving directory becomes a ghost. If `src/old/` was removed with two files in it, there is one ghost for the folder (remembering it held 2 files) and no separate ghosts for the files.
6. **Directory propagation.** For every added, modified or renamed path, and every ghost, walk up through its ancestors and mark any ancestor that is still `unchanged` as `changed`. An `added` directory stays `added`.
7. Count the summary.

### 8.3 Careful cases

- **Empty files are never matched as renames.** All empty files have identical content, so matching them would invent connections. Renames need a fingerprint and a size above zero.
- **Matches are one to one.** If two files with the same content move at once, each is paired with exactly one old file.
- **A path that changes type** (a file becomes a folder, or the reverse) stays `added` and gets no ghost, because a ghost and the real node would collide at the same path. This was a real bug found by the tests.
- **Missing previous build:** the result is empty, safely.
- **Identical builds:** every status is `unchanged` and `hasChanges` is false.

### 8.4 The summary line

`describeChanges` turns the counts into words, for example `+3 new, 1 modified, 1 renamed, 2 removed`, or `no structural changes`. "New" counts files and directories together.

---

## 9. Part C: The Dependency Anatomy

The directory tree shows where files live. The dependency view shows which files use which. A file can depend on another one in a completely different folder.

### 9.1 Edges, kinds and confidence

An edge says "file A uses file B" and carries a kind and a confidence.

| Kind | What it means |
|---|---|
| `import` | `import x from './y.js'` or `import './y.js'` |
| `export-from` | `export * from './y.js'` |
| `dynamic-import` | `import('./y.js')` with a plain string |
| `require` | `require('./y.js')` |
| `css-import` | `@import './y.css'` |
| `asset` | an image, font or file referenced by URL |
| `worker` | `new Worker(new URL('./w.js', import.meta.url))` |
| `url` | `new URL('./data.json', import.meta.url)` |
| `link` | a link to another page, such as `href="/about/"` |

| Confidence | Meaning |
|---|---|
| `confirmed` | a static reference that resolves to a real file |
| `inferred` | a likely relationship: a link to a page, an asset URL, a `location.href` string |
| `unresolved` | the reference points at something that does not exist, or the path is worked out at run time |

The central rule of the whole feature: **unresolved relationships are never shown as facts.** They appear as short broken stubs, not as lines between files.

### 9.2 What is analyzed

Files with the extensions `js`, `mjs`, `cjs`, `ts`, `mts`, `cts`, `jsx`, `tsx`, `astro`, `css`, `scss`, up to 1.5 MB each. Stylesheets are read only for `@import` and `url()`.

### 9.3 Preparing the text

Comments must not count, so imports that have been commented out are ignored. But a naive "delete everything after `//`" would destroy `https://example.com` inside a string. The analyzer therefore uses a small state machine that walks the text and knows whether it is inside a single-quoted, double-quoted or template string. It blanks out comments only when it is outside any string, and keeps line breaks so nothing shifts. If a quote is never closed on its line, it assumes the quote was really part of something like a regular expression and recovers, instead of swallowing the rest of the file.

### 9.4 What is looked for

The patterns, applied to the comment-free text:

| Pattern | Kind |
|---|---|
| `import ... from 'x'` | import |
| `import 'x'` | import |
| `export ... from 'x'` | export-from |
| `import('x')` with a plain string | dynamic-import |
| `require('x')` | require |
| `new Worker(new URL('x', import.meta.url)` | worker |
| `new URL('x', import.meta.url)` | url |
| `location.href = '/x/'` with a plain string | link |
| `@import 'x'` and `@import url('x')` | css-import |
| `url(x)` in CSS (ignoring `data:` and `#`) | asset |

**Computed imports.** The analyzer counts every `import(` call and subtracts the ones that contain a single plain string. The remainder have paths decided at run time, for example `import('./' + name + '.js')`. Each file with such calls gets one unresolved edge, with the specifier `(computed path, 2x)` (the number is how many).

### 9.5 How `.astro` files are read

An Astro file is three languages in one, so it is split first:

1. The script between the two `---` lines at the top is read as JavaScript.
2. Every `<script>` tag body is read as JavaScript, except scripts whose type is `application/json`.
3. Every `<style>` tag body is read as CSS.
4. What is left (the markup) has its HTML comments removed and is searched for attributes `href`, `src`, `poster` and `action`.

For attribute values: ones containing `{`, `}` or `$` are skipped (they are computed), as are full web addresses and `#anchors`. A value with a file extension (other than `.html`) is treated as an asset. A value without one, starting with `/`, is treated as a link to a page.

### 9.6 Resolving a reference to a real file

- **Module paths starting with `.`** are joined to the file's folder, then the analyzer tries the name as written, then adds each of `.js .mjs .ts .mts .astro .css .json .jsx .tsx .cjs`, then tries `/index` plus each of those. A `.js` import is also tried as `.ts`, `.tsx` or `.mts`, because TypeScript projects write `.js` for files that are really `.ts`. Query strings like `?raw` are stripped.
- **Paths starting with `/`** try `public/` plus the path first, then `src/` plus the path.
- **Pages:** a link `/experiments/doom/` is looked up as `src/pages/experiments/doom.astro`, then `src/pages/experiments/doom/index.astro`, then the same with `.md`, `.mdx` and `.html`. `/` is `src/pages/index.astro`. A link to a dynamic route such as `/logs/some-note/` simply produces no edge, because the analyzer cannot know whether the dynamic route covers it, and a wrong "unresolved" would be misleading.
- **Escaping the project** (a path that resolves above the project root) is unresolved.
- **Aliases** such as `@/lib/x` or `~/lib/x` cannot be expanded without reading the project's path settings, so they are unresolved.

### 9.7 Outside things

Not every dependency is a project file. Bare package names (`astro`, `left-pad`), `astro:` and `virtual:` modules, `node:` built-ins, and web addresses are recorded per file in an `external` list and are never drawn as edges. The inspection panel lists them under "outside packages".

### 9.8 The output

`dependencies.json` holds: `schemaVersion`, `buildId`, `generatedAt`, `analyzer` (currently `static-text-v1`), `analyzed` (the list of files that were read), `edges` (sorted by file, then target, then kind, so the output is stable), `external`, and a `metrics` block. The browser re-checks the file with `validateDependencies` and recomputes the metrics itself instead of trusting the stored ones.

### 9.9 The metrics

**Hubs.** Files used by more than one other file. The top eight by number of distinct users.

**Orphans.** Analyzed files with no resolved relationship in either direction. Note that a file whose only relationships are unresolved or external counts as an orphan, because it is not connected to any other project file that the analyzer could verify.

**Cycles.** Groups of files that import each other in a circle, found with Tarjan's strongly connected components algorithm, written iteratively (with an explicit stack) so a very long chain cannot overflow the call stack. A test builds a chain of 50,000 files closing into a circle and finds the whole cycle. Only `confirmed` edges count, so an inferred link between two pages never produces a false cycle. A file that imports itself is a cycle of one.

### 9.10 What this analyzer cannot do

- It reads text. It does not understand the language, so a string that happens to contain the words `import x from './nope.js'` can be mistaken for an import.
- A regular expression containing a quote character can confuse the string tracking. The recovery rule limits the damage to one line.
- Computed imports, paths built at run time, aliases and outside resources are reported as unresolved or external, never guessed.
- It does not follow dependencies inside `node_modules`.
- It does not read Markdown or MDX files.

---

## 10. Part D: The Layout

The layout turns a tree into positions. It is pure arithmetic with no browser code, which is why it runs identically in Node (for the tests), on the main thread, and in a Web Worker.

### 10.1 The display tree

Before positions can be calculated, the tree that is actually shown has to be chosen. `buildDisplayTree` produces it from:

- the root, which is always shown
- the children of every directory that is open (in the `expanded` set, or forced open by a search or the dependency view)
- **ghost** entries for items removed since the previous build, under their parent, if the parent is open
- a filter: `dirs` hides all files

Collapsed directories remember how many things are hidden inside (shown later as a count badge).

### 9.x (placeholder removed) Starting expansion

Showing every file at once on a large project would be an unreadable mass. `autoExpand` opens directories one level at a time, as long as the total number of visible nodes stays at or below a limit: **140** on a computer, **60** on a narrow screen. A tiny project opens completely. A large one opens as far as it can and the visitor opens the rest by clicking.

### 10.2 The constants

| Constant | Value | Meaning |
|---|---|---|
| `spacing` | 31 | minimum room for one node along its ring |
| `stepRoot` | 152 | distance from the root to the first ring |
| `step` | 118 | distance between later rings |
| `minFraction` | 0.012 | the smallest share of a circle any node may get |
| `rootRadius` | 30 | the root's size |
| start angle | -90 degrees plus 0.12 radians | the first branch starts near the top |

### 10.3 The algorithm

1. **Order.** List all nodes breadth first and give each a parent link.
2. **Weights**, from the leaves upward. A leaf file weighs 1. An empty directory weighs 1.3. A collapsed directory weighs 1.9 (it will hide several things). An open directory weighs the sum of its children.
3. **Angles.** The root owns the full circle. Each node divides its slice among its children in proportion to their weights (each child at least `minFraction`), and each child takes the middle of its own slice as its direction.
4. **Rings.** Depth 1 sits at distance 152. Each next depth sits 118 further out. But a ring is pushed outward if it would be too crowded: its radius must be at least `(number of nodes on that ring x 31) / (2 x pi)`, so everyone fits around the circle.
5. **Relaxation.** On each ring, nodes are sorted by angle and neighbours closer than the minimum gap are pushed apart. The minimum gap is `spacing / radius`, capped at 98 percent of an even division. Six passes are made.
6. **Organic wobble.** Each node's angle and distance are nudged by a small amount derived from a hash of its own path. The angle wobble is limited to the smaller of 0.06 radians and 35 percent of the gap. The distance wobble is plus or minus 8. Because it comes from the path, the same file is nudged the same way every time. The picture looks hand-grown but is perfectly repeatable.
7. **Branches.** Each branch is a cubic curve from parent to child. Its two control points sit at the half-way distance, one along the parent's direction and one along the child's. The result is an S-shaped bend that leaves the parent in the parent's direction and arrives at the child in the child's direction, like a vein.
8. **Branch width.** A directory branch is `6.4 - 1.15 x depth` wide, kept between 1.7 and 6. A file branch is 1.3.
9. **Delay.** Each node gets a growth delay for the reveal: `230 ms x (depth - 1)` plus up to 150 ms taken from its path hash. Deeper nodes grow later, so the tree appears to grow outward.

### 10.3.1 Node sizes

| Node | Radius |
|---|---|
| project root | 30 |
| directory | `8 + log2(1 + number of children) x 1.8`, kept between 8 and 17 |
| removed (ghost) directory | 9 |
| removed (ghost) file | 4.5 |
| source file | 6 |
| config file | 8 |
| style file | 5.2 |
| content file | 5.4 |
| document | 5 |
| asset | 3.8 |
| data file | 5 |
| other file | 4.4 |

### 10.4 Fitting to the screen

`fitView` finds the scale and offset that put the whole tree inside the free area of the stage. The free area is the stage minus the top bar (58), the bottom toolbar (92, or 150 on a narrow screen), and the inspection panel (340 on a computer when it is open), minus padding of 40. The scale is limited to at most 1.2 (so a tiny tree is not blown up) and at least 0.08.

### 10.5 Search

`matchNodes` looks for a case-insensitive piece of text in a node's name or path, up to 500 matches. The ancestors of every match are forced open so matches are visible.

### 10.6 The worker

The layout client decides where to compute:

- **Inline** when the manifest has 700 entries or fewer (starting a worker and copying data would cost more than the work).
- **A Web Worker** when it has more. The manifest tree is sent to the worker once, and each layout request then carries only the open directories, the forced-open set, the ghosts and the filter.
- If the worker cannot start or crashes, every waiting request is quietly recomputed inline.
- A newer request replaces an older one: a layout that arrives late is thrown away.

A live layout cannot be copied between threads because it has loops (parents point to children and children point back). `layout-serialize.js` flattens it into plain data and rebuilds the links on the other side, pointing at the real manifest nodes. A test sends a layout through JSON and back and confirms every position, delay and link survives, including ghosts. The serialization code lives in its own file so that the worker never imports the file that creates the worker.

---

## 11. Part E: The Slime

### 11.1 It is an equation, not a picture

The slime is drawn from scratch every frame onto a tiny canvas of **72 by 64 cells**. The page then stretches that canvas up by a whole-number factor with smoothing turned off, which gives hard pixel edges. The whole-number factor is `floor(min(stage width x 0.78, stage height x 0.6) / 72)`, kept between 3 and 9 pixels per cell.

### 11.2 The body

The body is centred at cell (36, 38), with a half-width of 24 cells and a half-height of 21. The lower half is squashed to 60 percent of the upper half, so the slime sits down. For each cell the code finds where it lies relative to the body's edge:

- the edge itself wobbles: a sum of two sine waves (at 3 and 5 times the angle) whose strength grows with how much the body has been jiggling
- the underside has an extra uneven wave, so the bottom is lumpy, not smooth
- a cell is part of the body if it is inside that wobbling edge

### 11.3 Shading

Colours come from the site theme: the three accent shades `--p1`, `--p2`, `--p3` and the strong text colour. A pink theme gives a pink slime, mint a green one, lavender a purple one. The face colour is the one fixed colour, a very dark `18, 10, 16`, so it reads well on any body colour.

| Where | Colour |
|---|---|
| the outermost band of the body (the skin) | the deep shade `--p3` mixed 42 percent toward the dark face colour |
| a lit rim on the lower right | `--p3` |
| the upper body | the main shade `--p2`, alternating with a lighter mix of `--p1`, in a checkerboard |
| the lower body | `--p2` alternating with a mix toward `--p3` |
| a bright arc on the upper left edge | `--p1` |
| the hot spot of the highlight | the strong colour |
| roughly one cell in eleven in the lower body | drawn semi-transparent, so the background shows through like gel |

### 11.4 Springs

Squash and stretch, sideways lean and the vertical hop are springs, not scripted animations. A spring is pulled toward a target and slowed by damping, which is why the slime wobbles and settles naturally.

| Spring | Stiffness | Damping |
|---|---|---|
| squash and stretch (each axis) | 150 | 9 |
| sideways lean toward the cursor | 60 | 8 |
| vertical hop | 130 | 10 |

Breathing is a slow sine wave (a 2.6 percent size change). A poke gives the springs a sudden push: the vertical squash gets minus 5.5, the horizontal stretch plus 3.6, and the hop plus 3, then the springs carry it back.

### 11.5 The face

- **Eyes** are dark ovals with a bright highlight. They are wider and taller when the slime is startled or agitated, and about 40 percent closed when it is in its "happy" expression.
- **Cursor tracking.** The eyes and mouth shift toward the pointer, within a limited range. When the pointer has not been near for 5 seconds, the eyes wander on their own every 1.6 to 4.2 seconds.
- **Blinking.** Every 2 to 5.5 seconds, a blink lasting 0.16 seconds squashes the eyes shut and open.
- **Cheeks.** Two small blush cells appear under the eyes in the "smile" and "happy" faces.
- **Bubbles.** Up to five small bubbles drift up through the body, each with its own sideways wobble.

### 11.6 Expressions

| Expression | When |
|---|---|
| smile | the resting face |
| happy | an open smile with a tongue, in the calm rotation |
| flat | a straight line, in the calm rotation |
| o | startled for 0.45 seconds after a poke; also while charging or waking; also when agitation is above 0.25 |
| wavy | a zigzag mouth with worried brows, when agitation is above 0.55 |
| worried | an upside-down curve with brows, when the architecture could not be loaded |

When calm, it picks a new face from `smile, smile, happy, flat, smile, happy` every 4 to 9 seconds.

### 11.7 Agitation and veins

Each poke is remembered for 3 seconds. Agitation is the number of remembered pokes divided by 5, so it rises with each poke and fades if the visitor stops. Higher agitation means more shaking. And when agitation (or the hold charge) is above zero, **faint vein lines appear under the skin**, growing longer as it rises. That is a deliberate foreshadowing: the structure underneath is starting to show through.

### 11.8 How it is triggered to transform

There are four ways to start the transformation:

| Way | Detail |
|---|---|
| poke it five times | five pokes within 3 seconds. The fifth poke is the last straw |
| press and hold | after 220 ms the slime starts to charge, and it transforms 0.7 seconds later, about 0.9 seconds in total. Letting go early cancels it |
| keyboard | press Enter or Space while the slime has focus |
| a visible button | a "reveal anatomy" button on the page, for anyone who does not find the other ways |

A quick tap is a poke. A short drag across the slime is not a poke. A hold released early counts as a gentler poke.

While the slime is being poked, a line of hint text changes: first "poke it. keep poking.", then "hehe. again?", "hm.", "okay okay, that is enough.", "no really...". On a touch screen "tap" replaces "poke".

### 11.9 Reduced motion

If the visitor's device asks for reduced motion, the slime does not breathe, wobble, blink, change expression, blow bubbles or track the cursor. A poke still squashes it, but only a quarter as much. The animation never stops responding, it just stops moving by itself.

These behaviours are presentation. The slime is an animated interface with a biological look. It does not think, want or know anything.

---

## 12. Part F: The Transformation

### 12.1 The seven states

```
DORMANT > ACTIVATING > DEFORMING > DISINTEGRATING > EXPANDING > ANATOMICAL > COLLAPSING > DORMANT
```

| State | What the visitor sees |
|---|---|
| DORMANT | the idle slime |
| ACTIVATING | the slime compresses, its eyes widen, it shakes |
| DEFORMING | it stretches into tendrils and its pixels slip out of place |
| DISINTEGRATING | it separates into clusters that move outward |
| EXPANDING | the clusters fly to their places while branches grow from the root and the camera pulls back |
| ANATOMICAL | the interactive tree, with a few particles drifting along the branches |
| COLLAPSING | the tree retracts, the particles gather, the slime re-forms |

### 12.2 The rules (the state machine)

The rules are in a separate small class, `OrganismMachine`, so they can be tested without any animation. The guards:

- Only a dormant slime can start a transformation. Any other activation request is refused and counted. The tests send 40 rapid activations and confirm exactly one transformation starts and 39 are refused.
- A collapse is possible once revealed. A collapse requested *during* the reveal (while activating, deforming, disintegrating or expanding) is **remembered**, and it runs the moment the reveal finishes. So the visitor can never get stuck, and can never interrupt a half-finished animation.
- A collapse while already collapsing, or while dormant, is refused.
- States only move forward through the fixed order.

### 12.3 Timing

| State | Duration |
|---|---|
| ACTIVATING | 560 ms |
| DEFORMING | 950 ms |
| DISINTEGRATING | 1000 ms |
| EXPANDING | at least 2200 ms, and more for deep trees: the latest growth delay plus 1500 ms |
| COLLAPSING | at least 1700 ms, and more for deep trees: 330 ms plus 230 ms for each level of depth plus 1000 ms |

With reduced motion each of these becomes 1 ms, so the states pass instantly. A debug setting (`?speed=N`) divides every duration by N, which is how the animation can be tested quickly.

### 12.4 The particles

When the slime starts to deform, it is drawn once more, and every solid cell of that picture (any cell more than about a quarter opaque) becomes a particle that remembers its position, its colour and its angle from the centre. That is roughly twelve hundred particles on a computer, and about a quarter of that on a touch screen, where every second cell in each direction is used and each particle is drawn twice as large.

Because particles are copies of the actual pixels, there is no visible jump when the slime stops being a picture and becomes a swarm.

### 12.5 Stage by stage

**Deforming.** The directions of the root's branches become the directions of the slime's tendrils. Each particle is pushed outward more the closer its angle is to one of those directions, and more the farther it is from the centre, so the body grows arms exactly where the branches will go. At the same time the whole body heaves (wider, then taller) and each pixel slips slightly out of place, more and more as it goes.

**Disintegrating.** Every particle is given a destination:

1. The 10 percent of particles closest to the centre (at most 40 divided by the particle count, as a share) are sent to the root.
2. The rest are sorted by their angle around the slime, and the tree's nodes (other than the root) are sorted by their direction. Particles are then handed out in order. So the part of the slime facing north feeds the branches facing north.
3. Directories receive 2.4 times as many particles as files, removed (ghost) nodes half as many, and every node gets at least one while particles remain.

Each particle also gets a waypoint a short way along its route and a bend for its flight path. During this stage they swirl out to the waypoints.

**Expanding.** Each particle follows a curved path (a quadratic curve through its bend) from its waypoint to its node. It sets off between 80 and 200 ms in, and arrives at `450 ms + its node's growth delay + 500 ms + up to 300 ms`. As it arrives it fades and is absorbed. Meanwhile, the SVG branches and nodes grow by CSS animation using the same growth delays, so the tree appears exactly where the particles land. The camera pulls back from the slime to the fitted view during the first 78 percent of this stage.

**Anatomical.** The leftover life: up to 90 particles on a computer (36 on a touch screen) travel along the branches, outward from the root, fading in and out. They prefer thicker, inner branches, like blood. They are removed entirely under reduced motion.

**Collapsing.** The same particles are handed back to the current nodes. The deepest nodes let go first, with a delay of `0.8 x 230 ms` per level, and each particle then travels 850 to 1100 ms to its original place in the slime. The camera returns to the resting view between 30 and 95 percent of the way through. When the last particle arrives, the procedural slime takes over again and gives a small "plop", a bounce, as if it had just re-formed.

---

## 13. Part G: The Anatomy Drawn as SVG

### 13.1 Why SVG and canvas together

The slime and the flying particles are on a **canvas**, because they are thousands of tiny moving squares that need direct pixel control. The tree is **SVG**, because every node and branch has to be individually clickable, focusable, selectable, animatable and readable by assistive technology. A single technology would be worse at one of the two jobs.

The canvas sits under the SVG, and both use the same camera (a scale and an offset), so particles land exactly on the nodes.

### 13.2 Shapes

| Node | Shape |
|---|---|
| project root | a large body with an outer aura, an inner nucleus and a bright core |
| directory | a circle with a smaller core |
| source file | a rounded square with a smaller square inside |
| config file | a 16-point star with a core (a distinct "organ") |
| style file | a rounded square turned 45 degrees (a diamond) |
| content file and document | a hexagon with a core |
| data file | a pill shape |
| static asset | a small plain circle |
| other file | a circle with an outer ring |
| removed (ghost) | the usual shape plus a dashed ring |

Consistency matters: the same kind of thing always has the same shape.

### 13.3 Change markers

When the comparison is on, a small badge appears at the top right of a changed node: `+` for new, `~` for modified, an arrow for renamed, `x` for removed. New, modified and renamed nodes also get their own CSS classes for colour, and removed items are drawn as ghosts that fade. Directories that only contain changes get a class too, so a changed branch can be traced from the root.

### 13.4 Dependency mode

In dependency mode, the structural branches fade into the background and the relationships take over:

- **Filaments** are curved lines between related files. Each curve bends toward the middle of the body, so related files across the tree are joined through the interior. They carry classes for their confidence (`conf-confirmed`, `conf-inferred`) and kind.
- **Unresolved** relationships are a short broken stub pointing outward from the file, never a line to anything.
- **Hubs** are drawn bigger. A file's size grows by 13 percent for each distinct file that uses it, up to six.
- **Orphans** are dimmed.
- **Cycles** get a class so they can be highlighted.
- At most 1,600 filaments are drawn.
- Hovering or selecting a file lights up its own connections and dims everything else.
- The tree opens enough directories to show every file that takes part in a relationship.

### 13.5 Labels and levels of detail

A label shows the name, shortened with an ellipsis after 26 characters (30 for the root). The zoom level sets which labels show: `far` (scale below 0.5), `mid` (below 1.25), `near` (above). The idea is that directory labels are visible when zoomed out, and file labels only appear when zoomed in far enough to read them, unless the file is selected, hovered or matched by a search.

### 13.6 Growth and retraction

Branches grow by the standard "dash" trick: each branch is drawn with a dash pattern the length of the whole branch and animated from fully hidden to fully drawn. Nodes pop in by scaling up. Each element carries two CSS variables: `--delay` (when it grows during the reveal) and `--rdelay` (when it retracts during the collapse, with deeper levels first). The CSS that uses them belongs to the stylesheet, which is not written yet.

Opening a directory later grows only the new nodes (with a short delay of 40 to 80 ms). Existing nodes are redrawn without animation.

### 13.7 Accessibility

- Each node is a focusable item with `role="treeitem"`, its depth as `aria-level`, `aria-expanded` for directories, `aria-selected`, and a spoken label such as `src, directory, collapsed, 6 items, modified`.
- Keyboard: Tab moves between nodes. Enter or Space selects (and opens or closes a directory). Right arrow opens a directory or moves to its first child. Left arrow closes it or moves to the parent. Up and down arrows move between siblings.
- Reduced motion turns off the growth animations, the particles and the idle slime movement.
- The slime has a keyboard path (Enter) and a visible button, so no pointer is required.

### 13.8 Safety of the drawing

Every piece of text from the manifest goes into the page with `textContent`, never `innerHTML`. A file named `<img src=x onerror=alert(1)>.js` is accepted by validation and shown on screen as that odd literal name. A test confirms the validator keeps such names intact as text (the escaping is done by the way the text is inserted).

---

## 14. Part H: Interaction

### 14.1 Pointer and touch

| Input | Result |
|---|---|
| click a directory | selects it and opens it if closed. Clicking an already selected open directory closes it |
| click a file | selects it and opens the inspection panel |
| drag the background | pans. Movement under 5 pixels is still a click |
| mouse wheel | zooms toward the cursor (scale changes by `e` raised to `-delta x 0.0016`) |
| two-finger pinch | zooms around the midpoint of the fingers |
| hover a node | a tooltip with its path. In dependency mode, its connections light up |

A drag is never taken for a click: if the pointer travelled, the click that follows is swallowed. Scale is limited between 0.06 and 8. Moves are animated (about half a second) unless reduced motion is on.

### 14.2 Keyboard

| Key | When | Result |
|---|---|---|
| Enter or Space | slime focused | reveal the anatomy |
| Esc | anatomy shown | first clears a search, then clears a selection, then collapses back to the slime |
| Esc | during the reveal | queues a collapse |
| `/` | anatomy shown | focus the search box |
| `+` and `-` | anatomy shown | zoom |
| `0` | anatomy shown | fit everything on screen |
| Enter in search | | jump to the next match (Shift+Enter: previous) |

### 14.3 The controls

| Control | What it does |
|---|---|
| reveal anatomy | starts the transformation (the keyboard-friendly route) |
| expand all | opens every directory, then fits the view |
| collapse all | closes every directory |
| reset organism | collapses back to the slime |
| fit | fits the whole structure on screen |
| zoom in and out | scales the view 1.3 times |
| search | finds files and folders by name or path. Matches are highlighted and everything else dims. The count shows beside it |
| structure or dependencies | switches the anatomy mode (disabled if no dependency data exists) |
| show: all or folders only | folders only hides all files. (A files-emphasis view is not built yet) |
| show changes | turns the change markers and the removed-item ghosts on and off |
| compare with | chooses which earlier build the current one is compared against |
| legend | shows what the shapes, markers and shortcuts mean |

### 14.4 Comparing with an older build

The "compare with" menu offers the previous build and any older build in the history index (never the current one, and never a duplicate of the previous one). Choosing one downloads that build, validates it like any manifest, recomputes the comparison, updates the summary line and redraws. If the download fails, the menu goes back to its old value and a message explains.

### 14.5 The inspection panel

Selecting a node fills the panel with:

| Section | Content |
|---|---|
| heading | `ENTITY INSPECTION`, then the name |
| status | `ACTIVE`, `NEW IN THIS BUILD`, `MODIFIED`, `RENAMED` (with where it moved from), `REMOVED`, or `CONTAINS CHANGES` |
| type | project root, directory, or the file category in words |
| location | the folder it is in |
| file facts | extension, category, size, fingerprint, modification date (only if recorded), and `Source preview: not available (metadata only)` |
| directory facts | how many files and folders it holds and their total size |
| build | the build id |
| structural parent | a button that jumps to the parent |
| role in the body | hub, disconnected, or part of a circular import (dependency data only) |
| uses and used by | lists of files, each a button, each tagged with its confidence |
| unresolved and outside packages | what could not be matched, and which packages are used |

Lists are cut at 40 entries with an "and N more" line.

### 14.6 Messages the visitor can see

| Situation | Message |
|---|---|
| manifest missing (HTTP error) | "The architecture manifest was not found. Run npm run architecture and reload the page." |
| manifest damaged | "The architecture manifest is damaged or is not JSON. Run npm run architecture again." |
| manifest from a newer scanner | "The manifest was made by a newer scanner than this page understands." |
| anything else | "The architecture manifest could not be loaded." plus the reason |
| poke before the data arrives | "Still waking up. Try again in a moment." |
| collapse during the reveal | "It will fold back as soon as it has finished growing." |
| layout failure | "Could not lay out the anatomy" plus the reason |
| comparison download failed | "That build could not be loaded" plus the reason |

When the manifest cannot be loaded the slime shows its worried face, the hint reads "it does not look well. its anatomy could not be loaded.", and the reveal is refused instead of showing an empty tree. A missing previous build, a missing dependency file or a missing history index are **not** errors. The features that need them are simply switched off.

---

## 15. The Page Contract

`app.js` finds its elements by id. The page and its components must provide all of these.

| Id | What it is |
|---|---|
| `organism-stage` | the container the canvas and SVG fill |
| `organism-canvas` | the canvas (it should be focusable, and act as a button for the slime) |
| `anatomy-svg` | the SVG (hidden until revealed) |
| `organism-message` | a live region for errors and notices |
| `organism-hint` | the line of hint text under the slime |
| `organism-summary` | the line with build id, totals and changes |
| `organism-sb` | the status text in the site's status bar |
| `organism-tooltip` | the hover tooltip |
| `inspector` | the panel, with children marked `data-inspector-body` and `data-inspector-close` |
| `organism-controls` | the toolbar |
| `ctl-reveal`, `ctl-expand`, `ctl-collapse-all`, `ctl-reset`, `ctl-fit`, `ctl-zoom-in`, `ctl-zoom-out` | buttons |
| `ctl-search`, `ctl-search-count` | the search box and its result count |
| `ctl-mode` | the structure or dependencies toggle |
| `ctl-filter` | a select with the values `all`, `files`, `dirs` |
| `ctl-changes` | the show-changes checkbox |
| `ctl-base` | the compare-with select |
| `ctl-legend`, `organism-legend` | the legend button and its panel |

The stage gets `data-state` set to the current state (for styling), and `document.body` gets `data-organism-state`. When revealed, the stage also gains the classes `is-revealed` and `inspecting` as appropriate.

**Hidden settings in the address** (for testing): `?debug` exposes `window.__organism`, `?speed=N` makes animations N times faster, `?worker=1` forces the worker, `?worker=0` forces inline layout, `?threshold=N` changes the worker threshold.

---

## 16. Security and Privacy

The manifest is public the moment it is deployed. Hiding a node in the interface would not hide it from anyone who opens the JSON.

| Rule | How it is enforced |
|---|---|
| the scanner never runs in a browser | it is a separate Node script, and only its output is deployed |
| no file contents are ever exposed | the manifest holds metadata only. A test looks for known file text in all the output |
| nothing sensitive is scanned | the allowlist and exclusion rules in section 6, with tests for `.env`, key files, `.git`, `node_modules` and names containing `secret` or `token` |
| source preview is off | the approved-paths list in `config.js` is empty. The panel says "not available (metadata only)" |
| the manifest is never trusted | the validator in section 7.4 |
| history files cannot be redirected | file names must match `build-NNN.json` |
| no injected markup | text is always inserted with `textContent` |
| no code is executed from the manifest | it is data only |
| size and time are bounded | 12 MB, 8 seconds, 30,000 entries, 40 levels |

Things this project does **not** claim:

- It does not inspect anyone's computer. Everything it knows came from the build-time scan.
- It does not rewrite the project. The transformations are drawings of data.
- File and folder **names** are public. Do not leave a name in an allowed folder that you would not want visitors to read.

---

## 17. Performance

| Measure | Detail |
|---|---|
| work moved off the screen thread | layouts for trees over 700 entries run in a worker |
| a stale layout is never drawn | each request carries a number and only the newest is used |
| start small | the tree opens only as far as 140 visible nodes (60 on a narrow screen) |
| canvas size | the pixel ratio is capped at 2 |
| animation loop | `requestAnimationFrame`, skipped while the tab is hidden. The frame step is capped at 50 ms so a long pause never fast-forwards the animation |
| slime logic | runs only while the slime is the thing being shown |
| particle count | halved in each direction on touch screens, with fewer ambient particles |
| filaments | capped at 1,600 |
| labels | file labels hidden when zoomed out |
| incremental drawing | opening a folder animates only its new nodes |
| reduced motion | no particles, no idle motion, no growth animations |
| layout cost | a single pass, proportional to the number of visible nodes. Results are deterministic, so they can be cached |

---

## 18. What Was Checked

The shipped test file `scripts/organism.test.mjs` runs with `node scripts/organism.test.mjs`. It needs no libraries. It builds throw-away fake projects in the computer's temp folder and deletes them afterwards, and it never touches the real project. **151 checks, all passing**, on Node 22.

| Area | What the checks prove |
|---|---|
| settings | categories, extensions and size text come out right for typical names, dotfiles and edge cases |
| manifest validation | a good manifest is accepted and totals are recomputed; non-objects, missing or newer or zero schema versions, a missing root, `..` and slashes in names, mismatched paths, duplicate names, unknown types, too many nodes, too deep, bad sizes, bad fingerprints, lying totals, and the history index's file name filter are all handled correctly |
| comparison | modified, unchanged, new files, new directories, renames, no ghost for a renamed file, one ghost for a removed folder, changed directories, summary counts, identical builds, empty-file renames not guessed, one-to-one rename matching, missing previous build, a file replaced by a folder |
| graph | counts by confidence, a three-file cycle, a self-import, hubs, orphans, outside packages, inferred edges not making cycles, a 50,000-file chain not overflowing the stack, garbage input rejected or cleaned |
| layout | the auto-expand limit, finite coordinates, one branch per node, valid path text, the root at the centre, no overlapping circles, deterministic repeat, children farther out than parents, expand-all showing every node without bad overlap, the folders-only filter, ghosts as extra nodes, search, fitting inside the free area, curve sampling |
| state machine | the fixed order, refusing activation while busy or revealed, queuing a collapse during the reveal and running it afterwards, 40 rapid activations starting exactly one, a full loop through all seven states, a queued collapse from every early state |
| worker round trip | a layout survives serialize, JSON and hydrate with positions, delays, links, real manifest nodes and ghosts intact |
| scanner | a fake project full of traps (`.env`, keys, `.git`, `node_modules`, `dist`, secrets, tokens, symbolic links, an empty folder, odd names): none of the traps leak, no file contents are stored, legitimate files are present, an empty folder is kept, the scanner's own output is never listed, a second scan changes nothing and touches nothing, line endings do not count as changes, a new build records modified, added, removed and renamed correctly and agrees with the browser-side comparison, a missing dependency file is rebuilt without a new build, `--check` writes nothing, history is pruned to the newest builds with rising numbers, a damaged manifest and a damaged history index are recovered from, no temporary files are left behind, an empty project and strangely named files work |
| dependencies | static, dynamic, export-from, `new URL`, CSS and `<script>` imports in Astro files are found and confirmed; commented-out imports are ignored; page links and assets are inferred; missing files and computed imports are unresolved; outside packages are listed; cycles and orphans are found; output is sorted and stable |

---

## 19. What Has Not Been Checked, and What Is Not Written

This section is the other half of the status table in section 2.

**Not written yet:**

- `src/pages/organism/index.astro`
- `src/components/organism/OrganismCanvas.astro`, `AnatomyTree.astro`, `InspectionPanel.astro`, `OrganismControls.astro`
- `src/styles/organism.css`, which includes the CSS for the growth and retraction animations, the shape colours, the change classes, the filament styles, the zoom levels of detail, the panel layout and the mobile layout
- the `package.json` wiring (the snippet in 6.1 is the intended text)
- an `organism` command on the home page
- the "files emphasis" view for the show filter

**Written but never run in a browser:**

- how the slime actually looks, and whether its movement feels right
- whether the shading reads well on each accent and in both light and dark mode
- the transformation choreography: timing, whether the tendrils and swarm look good, whether particles land convincingly on the growing nodes
- the camera move
- the SVG drawing and every class name it relies on (they have no CSS yet)
- pan, zoom and pinch on real devices
- search, the inspection panel, the compare menu and the keyboard navigation in a real page
- the worker in a real browser, including its fallback
- reduced motion, the touch path and the narrow-screen layout
- behaviour on a project much larger than the test fake

**Verified only by syntax check:** all the browser modules and `app.js`.

**Not done at all:** a test on real static hosting, a test with a manifest of thousands of files in a browser, and a timing measurement of frame rate on a phone.

Until those are done, treat sections 11 to 14 as an accurate description of the code, and not as a report of how it behaves.

---

## 20. Known Limitations

- The analyzer reads text. It is not a compiler, so it can be fooled (section 9.10).
- It cannot see dependencies that exist only at run time.
- A static host cannot update the picture without a new build and deploy. The picture is always the structure as of the last build.
- History survives only if the generated files are committed (section 6.11).
- The structure shown is the structure of the allowed folders. Anything outside them, and anything excluded, is invisible by design.
- Fingerprints let someone confirm a guess about a file's content (section 6.6.1).
- A renamed file that was also edited counts as one removed file and one added file, because a rename needs identical content.
- Very large trees stay readable only because most of them start closed.
- Search matches names and paths only, never contents.
- There is no source preview, on purpose.

---

## 21. Decisions and Why

| Decision | Reason |
|---|---|
| a build-time scanner, not anything in the browser | a browser cannot read the project folder, and a scan at run time would be a security problem anyway |
| content fingerprints instead of modification times | times change on every Git checkout. Fingerprints change only when content does |
| normalize line endings before hashing | a Windows laptop and a Linux server must agree on whether a file changed |
| the tree hash leaves out sizes and dates | they would make an unchanged project look changed |
| do not rewrite files when nothing changed | the output must be calm and Git history clean |
| canvas for the slime, SVG for the tree | each technology for the job it is best at |
| positions from a hash of the path | an organic look that is exactly repeatable |
| the state machine is separate from the animation | the rules can be tested without drawing anything |
| a collapse request during the reveal is queued | the visitor can never get the creature stuck or interrupt it halfway |
| one worker request is "latest wins" | a slow layout can never overwrite a newer one |
| analysis by careful text reading, not a compiler | it works anywhere with no extra install, and it says how sure it is |
| unresolved edges are drawn as stubs | a relationship that could not be proven must not look proven |
| plain JavaScript with the type checker off | types could not be verified, and wrong ones are worse than none |
| shared code between Node and the browser | the scanner validates its own output with the browser's own validator |

---

## 22. What I Learned

- **The real project is not visible at run time, and that is a feature.** Making the build the single bridge turned a security problem into a clean data format.
- **Boring bugs hide in the first run.** The tests found a phantom `public/data` folder that made the second scan report a change, a file that replaced a folder being marked as removed, and a self-import that was not counted as a cycle. None of those would have been noticed by looking at the picture.
- **Determinism is a design choice.** Because wobble comes from path hashes, layouts are repeatable, which made them testable and cacheable.
- **Say how sure you are.** Splitting dependencies into confirmed, inferred and unresolved is what keeps the visualization honest.
- **Write down what was not checked.** It is easy to feel finished when the logic passes its tests. A picture that has never been looked at is not finished.

---

## 23. Next Steps

1. Write the page, the four components and the stylesheet to match the contract in section 15.
2. Wire the `package.json` scripts and the home page command.
3. Open it in a real browser and look at it: the slime, the shading in each accent and mode, the transformation, the tree.
4. Test on a phone and with reduced motion on.
5. Test with a manifest of a few thousand files to exercise the worker.
6. Fix whatever those steps show, then rewrite sections 2, 19 and 20 with real results.
7. Commit the generated manifest folder so history survives deploys.

---

## 24. Glossary

| Word | Meaning |
|---|---|
| anatomy | the picture of the website's structure, drawn as a living organism |
| manifest | the JSON file describing the project's files and folders |
| build | one scan of the project, with a number |
| ghost | a drawn remnant of something removed since the previous build |
| fingerprint | a short code computed from a file's content |
| tree hash | a fingerprint of the whole tree |
| hub | a file used by many others |
| orphan | a file connected to no other project file that could be verified |
| cycle | files that import each other in a circle |
| filament | a drawn line between two related files |
| particle | one pixel of the slime, in flight |
| ambient particle | a particle drifting along a branch for life |
| root | the project's top, drawn where the slime's body was |
| worker | a background thread that can compute without freezing the page |

---

## 25. Credits

- **Idea and direction:** Stella Jane (@astrid.serenova)
- **Code:** Stella Jane (@astrid.serenova)
- **Algorithms used:** Tarjan's strongly connected components (cycles), SHA-1 (fingerprints), FNV-1a and mulberry32 (repeatable randomness), cubic curves (branches), spring dynamics (the slime's movement)

---

*End of document. Nothing here is claimed to work that has not been run, and the sections that say so are the ones to read twice.*
