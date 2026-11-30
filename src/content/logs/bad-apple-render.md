---
title: "Bad Apple on a Canvas: A Video Drawn Live, in Sync with Its Own Music"
status: experimenting
pubDate: 2026-11-30
tags: ["astro", "canvas", "video", "bad-apple", "javascript", "experiment", "documentation"]
summary: "The idea, plan, outcome and every moving part of a canvas player that redraws a video as ASCII, pixels or halftone dots, locked to its own soundtrack."
---

- **Date:** 2026-11-30
- **Project:** Bad Apple canvas player (second experiment in the lab, after the artificial evolution simulator)
- **Idea and direction:** Stella Jane (@astrid.serenova)
- **Code:** Stella Jane (@astrid.serenova)
- **Stack:** Astro, TypeScript, HTML5 Canvas 2D, the browser's video element
- **Status:** experimenting (built and tested against a stand-in browser, not yet verified in a real browser, see section 9)
- **Try it:** [open the player](/experiments/bad-apple/)

> Preface: this note covers the idea, the plan, what came out of it, and how every part works. It also says plainly what I have and haven't checked, because "it should work" and "it works" are different sentences.

---

## 1. The Idea

Bad Apple!! is the famous black and white shadow animation that people have been redrawing on unlikely things for years: terminals, calculators, oscilloscopes. It is a classic test of a simple question: can this machine draw a video, live, in time with the music?

I wanted to do it on this site, as another test of the lab's running question: **what can a static website do with no server?**

The player takes a video, shrinks each frame down to a small grid of cells, and redraws the grid on a canvas in the site's own theme colors. It looks like the video, but it is built out of text characters, pixels or dots.

It is not tied to Bad Apple. It draws the brightness of whatever video it is given. Bad Apple is just the best test, because it is nearly pure black and white, which survives being reduced to a coarse grid.

---

## 2. The Goal

1. Play a video and its sound.
2. Redraw every frame on a canvas, live, in the browser.
3. Keep the drawing locked to the music, with no drift.
4. Offer several looks (ASCII, 1-bit, tone, halftone) in the site's theme colors.
5. Need no server, and not require the video to live on the site.

---

## 3. The Plan

### 3.1 Two ways to build it

| | A: video as the clock | B: pre-converted frame data |
|---|---|---|
| How | play the real video, draw each presented frame | convert the video to compact frame data once, play it back next to a separate audio file |
| Sync | built in: picture and sound are one file | has to be managed: frame number is computed from the audio time |
| Setup | none, drop in a video | needs a conversion tool and the original video first |
| Site size | the video file (or none, if picked from the device) | tiny data file plus the audio |
| Flexibility | any video works | only the video that was converted |

I chose **A**. It is the simplest to get exactly right, and it makes the player work with any video, not just one.

B is still a good future experiment. It is the classic approach and makes a very small site, but it would still need the source video once to make the data.

### 3.2 The steps

1. Write the pure math helpers (grid size, brightness, characters, colors, time), with no browser code, so they can be tested alone.
2. Write the player: the hidden video, the drawing for each look, the sync loop, the controls.
3. Build the page in the existing layout and theme.
4. Add `apple` and `badapple` commands to the home command list.
5. Test the helpers, then test the whole player against a stand-in browser.
6. Document it (this note).

---

## 4. How It Works, Step by Step

### 4.1 The big picture

```
video file ──► hidden <video> element ──► (each presented frame)
                      │                          │
                      │ sound                    ▼
                      ▼                   shrink to a small grid
                  your speakers                  │
                                                 ▼
                                    brightness per cell (0 to 1)
                                                 │
                                                 ▼
                              draw on the canvas in the chosen look
```

### 4.2 The video element is the only clock

A `video` element plays the file, with picture and sound together. It is hidden, but it is kept in the page (1 pixel, fully transparent) rather than removed or set to `display: none`, because some browsers stop decoding a video they think nobody can see. It is marked `playsinline` so phones don't force it fullscreen.

The canvas never keeps its own time. It only redraws when the video says a new frame is ready, so the picture cannot drift away from the music. There is nothing to drift: they are the same file.

### 4.3 The sync loop

Modern browsers offer `requestVideoFrameCallback`. The browser calls it each time it presents a new video frame, and hands over the frame's exact timestamp (`mediaTime`).

Each callback does the same things:

1. draw the current frame on the canvas
2. count frames to work out how many are drawn per second
3. update the readouts (time, frame number, dropped frames)
4. ask for the next callback

If a browser doesn't support that function, the player falls back to `requestAnimationFrame` and redraws on every animation frame while the video is playing. That is less exact but still follows the same video time.

The frame number shown is `round(time × 30)`. It is only a display value, because Bad Apple runs at 30 frames per second. It doesn't control anything.

### 4.4 Shrinking each frame

The canvas is a fixed 960 pixels wide. Its height follows the video's shape (`960 × videoHeight ÷ videoWidth`), so 4:3 video gives 960 by 720 and 16:9 gives 960 by 540.

The grid size comes from the **detail** setting (40 to 240 columns, default 110):

```
rows = floor( canvasHeight × cellAspect × columns ÷ canvasWidth )
```

`cellAspect` is the shape of one cell, width divided by height:

- **ASCII uses 0.5**, because text characters are about twice as tall as they are wide. This keeps the picture from being stretched.
- **Every other look uses 1**, because the cells are square.

The current frame is drawn onto a tiny hidden canvas of exactly `columns × rows` pixels. The browser does the averaging for free when it scales the image down. Then the code reads those pixels back.

### 4.5 Turning pixels into brightness

Each pixel becomes one number from 0 (black) to 1 (white), using the standard weighting for how bright each color looks to the eye:

```
brightness = (0.299 × red + 0.587 × green + 0.114 × blue) ÷ 255
```

Green counts most because eyes are most sensitive to it. The **invert** option flips it to `1 − brightness`.

### 4.6 The four looks

All four use the same brightness numbers. The colors come from the site theme: the background is `--bg` and the ink is `--accent`.

**ASCII text.** Each cell becomes one character from a ten step scale, dark to bright:

```
 .:-=+*#%@
```

A brightness of 0 gives a space, 1 gives `@`, and 0.5 gives `+`. Each row of the grid is drawn as one line of text. The font size is measured so that one character is exactly one cell wide, whatever font the browser ends up using. Blank rows are skipped.

**1-bit pixels.** Each cell is either ink or background, depending on whether its brightness is above the **threshold** slider (default 0.5). The result is built as a small image and stretched up to the canvas with smoothing turned off, so the edges stay crisp and blocky.

**Tone pixels.** The same as 1-bit, but each cell is a smooth mix between background and ink color according to its brightness, so shades of gray stay visible.

**Halftone dots.** Each cell becomes a circle. The radius is `√brightness × 0.52 × the smaller cell side`, so a brighter cell gets a bigger dot, like a newspaper print. Dots smaller than about a third of a pixel are skipped, and all the circles are filled in one go, which is much faster than filling each one separately.

### 4.7 Theme colors

The player reads the colors from the site's CSS variables, so switching theme (`theme mint`, light or dark mode) changes the colors of the drawing. A watcher notices when the theme changes and redraws straight away, even while the video is paused.

### 4.8 The controls

| Control | What it does |
|---|---|
| play / pause | starts or stops the video (browsers only allow sound after a click, so playback always begins with one) |
| seek bar | jumps to a point in the video, redraws the new frame immediately; it doesn't fight you while you drag it |
| volume, sound on/off | volume 0 also mutes |
| render mode | switches between the four looks |
| detail | more columns means a sharper picture but more work per frame |
| threshold | only shown for 1-bit mode |
| invert | swaps light and dark |
| loop | restarts the video when it ends |
| fullscreen | puts the canvas frame fullscreen |

Keyboard: **space** play or pause, **← →** seek 5 seconds, **f** fullscreen, **m** mute. The shortcuts are ignored while a button, slider or menu has focus, so pressing space on a button can't trigger twice. Buttons let go of focus after a click so the shortcuts keep working.

### 4.9 The sync readout

The side panel shows live numbers:

- **video time** in seconds, from the frame that was just presented
- **frame** number
- **drawn / sec**, how many frames the canvas actually redraws
- **dropped frames**, as reported by the browser
- **grid**, the current columns by rows

If drawn per second is far below the video's frame rate, the grid is too big for the device, and lowering **detail** fixes it.

### 4.10 Where the video comes from

The video is **not part of the site.** There are two ways to give it one:

1. **A file in the project.** Put it at `public/bad-apple/bad-apple.mp4`. The player tries that address first (`/bad-apple/bad-apple.mp4`).
2. **The file picker.** Choose a file from your device. The page makes a temporary link to it that exists only in your browser. Nothing is uploaded anywhere.

If the first one isn't found, the page says where it looked and points to the picker. If a picked file can't be played, it suggests an `.mp4` with H.264 video and AAC sound, which most browsers handle.

Because only the picker needs no hosting, it keeps the song off the website entirely.

### 4.11 When there is no video

The canvas shows a placeholder message in the theme colors, so the page never looks broken.

---

## 5. Files

```
src/
  pages/experiments/bad-apple/
    index.astro          the page layout only
  lib/badapple/
    render.ts            pure math: grid, brightness, characters, colors, time
    player.ts            the player: video, sync loop, drawing, controls
  styles/
    badapple.css         styles for this page only
  scripts/
    home.js              gained the apple and badapple commands
public/
  bad-apple/
    bad-apple.mp4        optional, your own copy
```

The math lives in its own file with no browser code in it. That is why it could be tested separately.

---

## 6. Using Any Other Video

Nothing in the player knows about Bad Apple. It only reads brightness, so any video works and brings its own soundtrack.

- Bad Apple looks best because it is nearly black and white.
- Colorful or busy footage is reduced to light and dark. ASCII can look noisy on it. Tone and halftone usually handle it better, and the **invert** and **detail** settings help.
- To make a different file the default, change the path in this line near the top of `player.ts`:

```ts
const DEFAULT_SRC = `${BASE.replace(/\/$/, '')}/bad-apple/bad-apple.mp4`;
```

Filenames are case sensitive on the Render host, so `Clip.mp4` and `clip.mp4` are different files.

---

## 7. The Outcome So Far

**What was built:** a working player page with four looks, a seek bar, volume, loop, fullscreen, keyboard shortcuts, a live sync readout, theme colors, and two ways to load a video. It has its own entries in the home command list.

**What was checked (outside a real browser):**

- The math helpers passed 16 checks: grid sizes keep the picture the right shape, black is 0 and white is 1, invert works, the character scale clamps out of range values, times and frame numbers format correctly, and color text parses.
- The whole player ran against a stand-in browser and passed 30 checks: it starts without errors, asks for the default video, shows the right message when the file is missing or a picked file is bad, sizes the canvas for both 4:3 and 16:9 video, draws with each of the four looks, reports the right frame number and time, and responds to the buttons, sliders and keys.
- The code passes strict type checking.

**What this means:** the logic is sound and the parts connect. It is **not** proof that it plays smoothly in a real browser. No real video was decoded and no real sound was played.

**Result recorded so far:** none. There is nothing to report about speed, smoothness or how it looks until it has run on real hardware.

---

## 8. Success Criteria

- [ ] the page loads on the deployed site
- [ ] a video picked from the device plays with sound
- [ ] a video placed in `public/` is found automatically
- [ ] the drawing stays in sync with the music over the whole song
- [ ] all four looks work
- [ ] it stays smooth on a phone at the default detail
- [ ] theme changes recolor the drawing
- [ ] fullscreen works

---

## 9. What Has Not Been Tested

Honesty section.

- Real playback in a real browser, with real video and sound.
- Frame rate and smoothness on a phone, and on older devices. Higher detail costs more per frame.
- Browsers other than the one I'd guess is most common. Older browsers use the fallback loop, which has not been tried.
- Fullscreen on phones. I expect iPhones in particular may not allow it for a canvas, but that is a guess, not a result.
- Whether the Render host serves a large video file well.

---

## 10. Known Limitations

- It needs a video. Without one, the page can only show its placeholder.
- It draws brightness only. Color information is thrown away on purpose.
- It plays at the video's own speed. There is no speed control.
- The cost grows with the detail setting. A big grid on a weak device will drop frames.
- Sound can only start after a click, because browsers block autoplay with sound.
- The frame number display assumes 30 frames per second. For other videos it is only approximate.
- The song and original video belong to their creators. They are not included here, and anyone who deploys this publicly should think about what they host.

---

## 11. What I Learned

- **Using one clock removes a whole category of problems.** Playing the real video and drawing from it means sync is automatic.
- **A canvas is a good way to turn anything into a picture.** The same brightness numbers produce text, pixels or dots with only the drawing step changing.
- **Characters aren't a fixed width.** The font has to be measured so a character exactly fills a cell, or the picture drifts sideways.
- **Hidden isn't the same as removed.** A video kept in the page at 1 pixel keeps playing in browsers that would pause one that is `display: none`.
- **Keep the math separate from the page.** It made the logic testable without a browser.

---

## 12. Next Steps

- [ ] Run it for real and fill in section 7 with actual results
- [ ] Try it on a phone and note what frame rate it holds at each detail setting
- [ ] Try a few different videos and record which looks suit which footage
- [ ] Possibly add a small audio visualizer from the same sound
- [ ] Possibly build version B (pre-converted frames plus separate audio) as its own experiment

---

## 13. Credits

- **Idea and direction:** Stella Jane (@astrid.serenova)
- **Code:** Stella Jane (@astrid.serenova)
- **Music:** "Bad Apple!! feat. nomico" by Alstroemeria Records
- **Original video:** Anira
- **Touhou Project:** ZUN

---

*End of document. No result is assumed in advance. The numbers will come from running it.*
