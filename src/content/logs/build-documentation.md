---
title: "Lab Notes Site: Build Documentation"
status: learned
pubDate: 2026-11-25
tags: ["astro", "documentation", "css", "javascript"]
summary: "What I did and learned setting up this Astro site, and how every part works."
---

- **Date:** 2026-11-25
- **Stack:** Astro, VS Code, plain HTML/CSS/JS knowledge
- **Status:** working, evergreen in spirit (get it, Cecilia Immergreen, I'll see myself out)

> Preface: it is far too late at night, there is a Cecilia clip looping in another tab, and I am documenting this now because future me will not remember any of it. This is a professional document written by a tired person. Please enjoy it responsibly.

---

## 1. What This Project Is

A personal "lab notes" site where I document what I'm learning and keep my stuff. It looks like a Windows terminal: black background, white text, one monospace font. The only color on the site comes from three unicode symbols that show how well I know a topic.

I came in knowing vanilla JS, HTML and CSS. I did not know Astro or TypeScript. The site works anyway.

---

## 2. How Astro Is Organized

Astro builds a site out of files. Where a file lives decides what it does.

```
src/
  content/
    logs/               my notes, one .md file each
  layouts/
    Base.astro          shared page shell (head, body)
  pages/
    index.astro         the home page
    logs/
      [id].astro        one page per note
  styles/
    global.css          all the styling
  content.config.ts     the rulebook for my notes
```

Key rules I learned:

- Anything in `src/pages/` becomes a page on the site automatically.
- `content.config.ts` must sit directly in `src/`, not inside `src/content/`. Astro won't find it otherwise.
- Folder and file names are case sensitive for the code tools. `Layouts` and `layouts` are different things to TypeScript, even though Windows doesn't care. This caused the "already included file name differs only in casing" error.
- Files in the `public/` folder are served from the site root. A file at `public/fonts/x.woff2` is reached with the path `/fonts/x.woff2`.

---

## 3. The .astro File Format

An `.astro` file has two parts:

```astro
---
(JavaScript/TypeScript that runs at BUILD time)
---
(HTML, with {curly braces} for inserting values)
```

The part between the `---` fences runs once, when the site is built or when the dev server refreshes. It does not run in the visitor's browser. It's where I import things and load my notes.

The HTML part below it is normal HTML, plus `{}` to drop in values and `{array.map(...)}` to repeat elements.

A separate `<script>` block at the bottom of the file **does** run in the browser. That's where the clickable behavior lives (search, filters, sorting).

Remember it this way: the top fence is the kitchen, the `<script>` is the dining room.

---

## 4. The Content Collection (`src/content.config.ts`)

This is the "TS file" that confused me at the start. It is not code that runs on the website. It's a rulebook that checks every note at build time.

```ts
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const logs = defineCollection({
  loader: glob({ base: './src/content/logs', pattern: '**/*.{md,mdx}' }),
  schema: z.object({
    title: z.string(),
    status: z.enum(['experimenting', 'learned', 'evergreen']).default('experimenting'),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    summary: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { logs };
```

Breakdown:

- **loader / glob:** "look in `src/content/logs/` and take every `.md` or `.mdx` file, including subfolders."
- **schema:** the rules for the frontmatter at the top of each note.
- **z** is Zod, a tool for describing what data should look like.
- The entry `id` is generated automatically from the file name, so I removed the manual `id` field I started with.
- If I misspell a status or forget a required field, Astro shows an error instead of silently breaking. That is the whole point.

Field meanings:

| Field | Meaning |
|---|---|
| `title` | required text |
| `status` | `experimenting` = still learning it, `learned` = got it working and know the basics, `evergreen` = mastered, know it by heart |
| `pubDate` | date, written like `2026-11-25` |
| `updatedDate` | optional, set when I revisit a note |
| `tags` | list of words, defaults to empty |
| `summary` | optional one-liner |
| `draft` | `true` hides the note from the site |

---

## 5. How Entries and Tags Work

An entry is one `.md` file in `src/content/logs/`. Example:

```md
---
title: "CSS grid basics"
status: learned
pubDate: 2026-11-25
tags: ["css", "layout"]
summary: "Rows, columns, and gap."
---

Note body written in Markdown goes here.
```

The top block (frontmatter) becomes data. Everything below it is the note body.

Tags are just a list of words in the frontmatter. There is no separate tag system. The home page collects every tag from every note, counts them, and shows them in the sidebar. Add a new tag to a note and it appears automatically.

`getCollection('logs')` returns every note as an array of objects. That's why normal array methods (`filter`, `sort`, `map`) work on my notes.

---

## 6. Layouts and Slots (`Base.astro`)

`Base.astro` is the shared page shell. Every page wraps itself in it:

```astro
<Base title="Lab Notes"> ...page content... </Base>
```

Inside `Base.astro`, `<slot />` is the placeholder where the page content gets dropped in. The `<head>` lives only in `Base.astro`, which is why `index.astro` has no `<head>`. Anything that belongs in the head (fonts, meta tags, title) goes in `Base.astro`.

The title is passed in as a prop and shows up as the browser tab name.

An empty `.astro` file cannot be imported. My first import error was just an empty `Base.astro`.

---

## 7. The Home Page (`index.astro`)

**Build time (top fence):**

- loads all notes, removes drafts, sorts newest first
- builds a status glyph map
- counts notes per status
- builds a list of all tags with counts

**Layout (HTML):**

- a left main column: pixel title, search prompt, entry list
- a right sidebar: status filters, sort buttons, tag list, reset button, "showing X / Y" counter

Each entry `<li>` carries `data-` attributes (`data-title`, `data-status`, `data-date`, `data-tags`, `data-summary`). The browser script reads these to filter and sort. This is the bridge between build time and browser time.

Tags are stored as `|css|layout|` with pipe characters on both sides, so searching for "css" can't accidentally match "scss".

---

## 8. How Filtering, Sorting and Search Work

All of this happens in the `<script>` at the bottom of `index.astro`. It keeps three variables: `filter` (status), `sort`, and `tag`. A function called `render()` runs whenever any of them, or the search box, changes.

`render()` does two jobs:

1. **Hides entries that don't match.** An entry shows only if the status filter AND the tag filter AND the search text all pass. They stack.
2. **Reorders the entries and updates the count.**

Sorting uses the compare function that JavaScript's `.sort()` expects: negative means "a goes first", positive means "b goes first".

- Dates are stored as big numbers (`getTime()`), so a later date is a bigger number.
- **oldest first:** `a - b`
- **newest first:** the same thing flipped (`-diff`)
- **a to z:** `a.title.localeCompare(b.title)`, because text can't be subtracted

The page then reorders itself with `appendChild`. Appending an element that's already in the page moves it, so looping over the sorted array rearranges the whole list without reloading.

The sort in the top fence (`b - a` on `pubDate`) is the same idea at build time. It only sets the starting order before anything is clicked.

**Tags:** clicking a tag anywhere (sidebar or inside an entry) filters to it. Clicking again clears it. Reset restores everything.

---

## 9. The Single Note Page (`src/pages/logs/[id].astro`)

The square brackets in the file name make it a dynamic route: one template, many pages.

- `getStaticPaths()` tells Astro which pages to build, one per non-draft note.
- `render(log)` turns the Markdown body into a component called `Content`.
- `<Content />` drops the note body into the page.

Without this file, clicking a title in the list gives a 404.

---

## 10. Design System (`global.css`)

Goal: look like a genuine terminal.

- Colors are CSS variables in `:root`. Everything is black, white or gray.
- The only colored things are unicode glyphs:
  - experimenting: `◌` yellow
  - learned: `◐` cyan
  - evergreen: `●` green

  Changing a glyph means editing the `glyph` object at the top of `index.astro`.
- Layout is a CSS grid: `1fr` main column, `32ch` sidebar. Full screen, left aligned, no centered column.
- The sidebar is sticky on desktop. Under 800px wide it drops below the list.
- Selected buttons use an inverted white block with black text, like selected text in a terminal.
- The title banner is made of block characters (`█`) with box-drawing characters (`╗ ║ ╔ ╝ ═`) that draw the shadow edge and create the depth effect. It lives in a `<pre>` so spacing is kept. `font-size` uses `clamp()` so it shrinks on small screens and doesn't wrap.
- Search is styled as a prompt line (`> grep`) with a blinking `█` cursor made from a CSS animation.

---

## 11. The Font

Windows terminals use Consolas or Cascadia Mono, which only exist on Windows. For the same font everywhere, there are three options:

1. **Google Fonts link** in the `<head>` of `Base.astro` (quickest, needs internet).
2. **`@font-face`** in `global.css` pointing at a `.woff2` file in `public/fonts/` (self-contained).
3. **`npm install @fontsource/jetbrains-mono`**, then import it in `Base.astro` (automatic).

Then set it on the body, with fallbacks:

```css
font-family: 'JetBrains Mono', Consolas, 'Cascadia Mono', 'Courier New', monospace;
font-variant-ligatures: none;
```

Buttons and inputs only inherit the page font because the CSS says `font: inherit`.

JetBrains Mono is slightly wider than Consolas, so the banner may need a smaller maximum size in `clamp()`.

---

## 12. Errors I Hit and What Fixed Them

**"Parameter implicitly has an 'any' type"**
Astro treats `<script>` blocks as TypeScript, so untyped plain JS gets flagged. Use the typed version (`!` and `as` are just me telling TypeScript the element exists). Also run `npx astro sync` so Astro generates types from the content config, and restart the language server.

**"Error importing Base.astro"**
`Base.astro` was empty, and the folder name didn't match the import path.

**"Already included file name differs only in casing"**
The folder was named with different capitalization than the import used. Make the import match the real name character for character. On Windows, rename in two steps (`Layout` to `layouts-temp`, then to `layouts`), because a case-only rename gets ignored.

**General fix routine:**

1. Save everything.
2. Run `npx astro sync`.
3. `Ctrl+Shift+P`, then "Astro: Restart Language Server".
4. Install the official Astro VS Code extension, or valid code shows red squiggles.

Lesson: the first error is usually the real one. The rest are fallout.

---

## 13. How to Add a New Entry

Create a `.md` file in `src/content/logs/` with the frontmatter above. That's the entire process. With `npm run dev` running, it appears immediately.

**Away from VS Code:**

- Any text editor works. It's just a text file.
- Obsidian can use `src/content/logs/` as a vault.
- Put the project on GitHub and host it on Netlify, Vercel or Cloudflare Pages. Every commit triggers a rebuild, so I can add a file from github.com or the GitHub phone app and the live site updates in about a minute.
- Later option: Keystatic or Decap CMS gives a form-based `/admin` page that commits the file for me.

**Important:** the site is static. A page on it cannot save a file by itself. A file must be created somewhere, and the site rebuilt.

---

## 14. Useful Commands

```
npm run dev        start the local dev server
npm run build      build the final site into dist/
npx astro sync     regenerate content types
```

---

## 15. What I Learned, Short Version

- Astro is basically HTML with a build-time JavaScript section on top.
- Content collections turn plain Markdown files into reliable, queryable data.
- Layouts and slots are templates I already understood, with a new name.
- Build-time code and browser code are separate places. Data crosses over through `data-` attributes.
- Case sensitivity and file location cause most beginner errors.
- Evergreen is both a status and a vibe.

---

## 16. To Do Later

- [ ] Write actual notes (the site is currently an empty shrine)
- [ ] Turn off syntax highlight colors for strict black and white (`markdown: { syntaxHighlight: false }` in `astro.config.mjs`)
- [ ] Put the project on GitHub and deploy it
- [ ] Consider a CMS or Obsidian for writing away from VS Code
- [ ] Sleep (not scheduled)

---

*End of document. Cecilia would be proud of the organization. Probably.*
