---
title: "Doom in the Browser: How a Static Astro Site Runs the Real Game"
status: evergreen
pubDate: 2026-11-30
tags: ["astro", "doom", "canvas", "javascript", "js-dos", "webassembly", "experiment", "documentation"]
summary: "Why this page exists (a Discord challenge from Kai2001) and how a static Astro website can run the original Doom with no server."
---

- **Date:** 2026-11-30
- **Project:** Doom page (another experiment in the lab, after the Bad Apple canvas player)
- **Why it exists:** a challenge from Kai2001 on Discord
- **Idea and direction:** Stella Jane (@astrid.serenova)
- **Code:** Stella Jane (@astrid.serenova)
- **Stack:** Astro, JavaScript, HTML5 Canvas 2D, js-dos (DOSBox compiled to WebAssembly)
- **Status:** evergreen
- **Try it:** [open the page](/experiments/doom/)

> Preface: this note explains why the page exists and how every part of it works. There is no hypothesis in it and no experiment to run. It is a how-it-is-possible note.

---

## 1. Why This Exists

A person called **Kai2001** on Discord challenged me to put Doom on this site.

That is the whole reason. There is no research question behind it. The challenge was accepted, and this note is the record of how it was done.

---

## 2. The Short Answer

A static website can run Doom because a browser can run a whole emulated computer.

The site itself never runs the game. It hands the visitor three things: a page, a script, and a game file. The visitor's own browser does the rest, using an emulator called DOSBox that has been compiled to WebAssembly (the library that packages this is called **js-dos**). The emulator boots a pretend DOS computer inside the page and runs the original `DOOM.EXE`.

```
the visitor's browser
 ├── the Astro page (HTML + CSS)                  ← from this site
 ├── the player script                            ← from this site
 ├── the js-dos engine (DOSBox in WebAssembly)    ← loaded from the internet when you press start
 └── doom.jsdos (the game files)                  ← from public/, or picked from your device
          │
          ▼
   a DOS computer starts inside the page, runs DOOM.EXE,
   draws to a canvas and plays the sound
```

No server runs the game. No account, database or backend is involved.

---

## 3. Why Astro Can Do This

Astro turns a project into plain files. A static host (this site is on Render) only has to hand those files over. Everything that happens after the page loads happens on the visitor's device.

| Part of Astro | What it does here |
|---|---|
| Pages from folders | `src/pages/experiments/doom/index.astro` becomes the address `/experiments/doom/` automatically |
| Layouts | `Base.astro` gives the Doom page the same title bar, theme buttons and status bar as every other page |
| Scripts | the player lives in `src/lib/doom/` and Astro's bundler packages it into a normal JavaScript file for the browser |
| The `public/` folder | files placed here are served exactly as they are, which is where the game bundle goes |
| Styles | `src/styles/doom.css` is loaded only on this page, using the site's theme variables |

So Astro's job is small: build the page and deliver the files. The browser's job is huge: it runs the emulator, the game, the sound and the canvas.

---

## 4. The Files

```
src/
  pages/experiments/doom/
    index.astro          the page: frame, buttons, key list, how-to
  lib/doom/
    fire.js              the fire effect (pure math, no browser code)
    player.js            the page logic: fire loop, engine loader, buttons
  styles/
    doom.css             styles for this page only
  scripts/
    home.js              gained the doom command
public/
  doom/
    doom.jsdos           the game bundle (not part of the repository's code)
```

The fire math is kept in its own file with nothing from the browser in it. That is why it could be tested separately.

---

## 5. How It Works, Step by Step

### 5.1 The page loads

The page shows an idle screen: a canvas drawing animated flames, a big **start** button and a status line. Behind the scenes, the script sends a tiny `HEAD` request to `/doom/doom.jsdos` to find out whether a game bundle is there. A server that answers a missing file with a web page (some do) does not count as found, so the check also looks at the type of the reply.

### 5.2 The first click is required

Browsers block sound and keyboard capture until the visitor clicks something. That is why the game never starts by itself. **Start** is a real user click, and everything the game needs is allowed from that moment.

### 5.3 The engine is loaded only when needed

Pressing start adds two tags to the page, a script and a stylesheet, pointing at the js-dos engine on its own website. Until then the page downloads none of it, so the page stays light and the engine's weight is only paid by people who actually play.

### 5.4 The game boots

The player calls the engine like this:

```js
window.Dos(mount, { url: source.url, autoStart: true, noCloud: true });
```

From there js-dos does the heavy work: it downloads the bundle, starts DOSBox inside WebAssembly, treats the bundle's files as a drive called `C:`, and runs the lines in the bundle's settings file, which end by launching `doom.exe`.

### 5.5 The frame swaps from fire to game

The idle fire canvas and the game share one 4:3 frame. When the game starts, a class called `running` is added to the frame. The fire canvas and the start overlay are hidden, and the game's own canvas, which js-dos created inside a container called `#doom-mount`, is shown. The fire stops drawing to save the processor.

### 5.6 Keys and mouse

The keyboard goes straight to the game. While the game is running, the page also stops the arrow keys and space from scrolling the web page, because otherwise they would do both.

### 5.7 Stop and restart

Stop tells the engine to shut down, empties the container, removes the `running` class and brings the fire back. Restart is stop followed by start.

### 5.8 Fullscreen

Fullscreen is requested on the frame, not the whole page. Only that element is shown in fullscreen, so the button row under it disappears, which is why a small exit button also lives inside the frame. Doom uses **Esc** for its own menu, and browsers use **Esc** to leave fullscreen, so on Chromium-based browsers the page asks the browser to give **Esc** to the game while fullscreen (holding it still exits). Other browsers ignore that request.

---

## 6. The Game Bundle

A `.jsdos` file is a zip with the DOS game inside, plus one small settings file at `.jsdos/dosbox.conf`:

```
[autoexec]
mount c .
c:
doom.exe
```

Those four lines say: make this folder the `C:` drive, switch to it, and run Doom.

There are two ways to give the page a bundle:

1. **In the project:** put it at `public/doom/doom.jsdos`. The page finds it by itself.
2. **From the device:** use the **choose a .jsdos bundle** button. The browser makes a temporary local address for the file (`URL.createObjectURL`). It exists only in that browser tab. Nothing is uploaded anywhere.

**What may be hosted publicly:** only the shareware episode. Doom's shareware game file is free to share, but the paid, full game files must never be put on a public website. The picker exists so the real files can be tried privately.

---

## 7. The Canvas Part: Doom Fire

The idle screen reuses the canvas idea from the Bad Apple player. It draws the fire effect from the PlayStation version of Doom's title screen.

The picture is a grid of heat numbers, 160 columns by 120 rows, each from 0 (cold) to 36 (white hot):

- the bottom row is always at full heat
- every step, each cell passes its heat to the cell above it, loses 0 or 1 heat, and drifts a little left or right
- so the flames cool as they rise and flicker as they drift

The step is only a few lines:

```js
const r = Math.floor(rand() * 4) & 3;        // 0, 1, 2 or 3
const dx = (x - r + 1 + cols) % cols;        // drift sideways, wrapping at the edges
heat[row - cols + dx] = h - (r & 1);         // pass it up, losing 0 or 1
```

Then each heat number becomes a color from a 37 color palette and the grid is painted onto a small canvas, which the page stretches up with `image-rendering: pixelated` so it keeps hard pixel edges.

The palette comes from the site theme: cold is `--bg`, then the accent shades, and the hottest is `--strong`. On a dark theme the shades get brighter going up. On a light theme they get deeper, so the flames never vanish into a white background. A small watcher notices when the mode or accent changes and recolors the flames at once. It runs at 30 steps a second, stands still if the visitor asks their device to reduce motion, and stops while the tab is hidden.

---

## 8. The `doom` Command

The home page command bar gained one command:

```js
doom: () => {
  location.href = '/experiments/doom/';
  return 'opening <b>doom</b> …';
},
```

Typing `doom` and pressing Enter opens the page, and it is listed in `help`.

---

## 9. What a Static Site Can and Cannot Do Here

**Can do:**

- host the whole experience as files, with no backend at all
- run a full 1990s game locally, in the visitor's own browser
- keep the visitor's game files private (a picked bundle never leaves the device)
- match the site's look, because the frame and the fire use the same theme colors

**Cannot do:**

- share anything between visitors, so no multiplayer, shared saves or leaderboards
- run without a device that has a keyboard (there are no touch controls)
- avoid the internet on first start, because the engine is loaded from its own site

---

## 10. Known Limitations

- A keyboard is needed. There are no on-screen touch controls.
- The first start needs an internet connection, to fetch the engine.
- The page depends on a third party library. The `Dos()` call used in section 5.4 could change in a future version. If it does, the page says so, and the `start` function in `player.js` is the one place to adjust.
- Sound has not been confirmed for the bundle in section 6.
- Only the shareware episode may be shared publicly.

---

## 11. Honest Status

The fire math and the page logic were checked with scripts, using a stand-in for js-dos that records how the page calls it. Running the real engine with a real bundle is the step that settles everything else, so treat sections 5 and 6 as the design until it has run on real hardware. Update this line when it has.

---

## 12. What I Learned

- **A static site can host a whole emulated computer.** Astro only has to deliver files. The browser does the running.
- **Keep the heavy part separate.** Loading the engine from its own site, only after a click, keeps this site small.
- **One click unlocks everything.** Sound and keyboard capture both depend on a real user action, so the start button is part of how it works, not a decoration.
- **A good effect can be tiny.** The fire is about forty lines of math plus a palette.
- **Fullscreen only shows one element.** Anything outside the fullscreen frame disappears, so an exit control has to live inside it.

---

## 13. Credits

- **The challenge:** Kai2001 (Discord)
- **Idea and direction:** Stella Jane (@astrid.serenova)
- **Code:** Stella Jane (@astrid.serenova)
- **Doom:** id Software
- **js-dos:** the library that runs DOS games in the browser
- **DOSBox:** the emulator js-dos is built on

---

*End of document. Challenge accepted.*
