import { getMode, setMode, getAccent, setAccent, accents } from "./theme.js";

const $ = (s) => document.querySelector(s);

const site = JSON.parse($("#site-data").textContent);
const app = JSON.parse($("#app-data").textContent);

const { faces, profile, statusKeys } = site;
const notes = app.notes;

const list = $("#log-list");
const search = $("#search");
const statusEl = $("#sb-status");
const emptyEl = $("#empty");
const output = $("#output");
const results = $("#results");
const rule = $(".rule");
const ruleLabel = $("#rule-label");

const items = Array.from(list.querySelectorAll(".log"));

let filter = "all";
let sort = "newest";
let tag = "";
let query = "";

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const row = (a, b) =>
  `<div class="orow"><b>${esc(a)}</b><span>${b}</span></div>`;
const err = (m) => `<span class="err">${esc(m)}</span>`;
const first = (s) => s.trim().split(/\s+/)[0].toLowerCase();
const count = (s) => notes.filter((n) => n.status === s).length;

const tagMap = new Map();
notes.forEach((n) =>
  n.tags.forEach((t) => tagMap.set(t, (tagMap.get(t) || 0) + 1)),
);
const allTags = [...tagMap.entries()].sort(
  (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
);

function describe() {
  const parts = [];
  if (query) parts.push("grep " + query);
  if (filter !== "all") parts.push("filter " + filter);
  if (tag) parts.push("tag " + tag);
  if (sort !== "newest") parts.push("sort " + sort);
  return parts.join(" · ") || "ls";
}

function setStatus(text) {
  statusEl.textContent = "♡ " + text;
}

function showIdle() {
  output.hidden = true;
  output.innerHTML = "";
  list.hidden = true;
  emptyEl.hidden = true;
  rule.hidden = true;
  setStatus(`${notes.length} notes · type help`);
}

function showOutput(html) {
  output.innerHTML = html;
  output.hidden = false;
  list.hidden = true;
  emptyEl.hidden = true;
  rule.hidden = false;
  ruleLabel.textContent = "output";
  results.scrollTop = 0;
  setStatus(`${notes.length} notes`);
}

function showList(echo) {
  const n = applyFilters();
  output.innerHTML =
    `<div class="echo">❯ ${esc(echo)}</div>` +
    `<div class="dim">${n} ${n === 1 ? "entry" : "entries"}</div>`;
  output.hidden = false;
  list.hidden = n === 0;
  emptyEl.hidden = n !== 0;
  emptyEl.innerHTML = `<span class="face face-sad">(╥﹏╥)</span> nothing matches <b>${esc(echo)}</b> · type <b>ls</b> to start over`;
  rule.hidden = false;
  ruleLabel.textContent = "entries";
  results.scrollTop = 0;
  setStatus(`${n}/${notes.length} shown`);
}

function applyFilters() {
  items.forEach((li) => {
    const d = li.dataset;
    const text = `${d.title} ${d.tags} ${d.summary}`;
    const okStatus = filter === "all" || d.status === filter;
    const okTag = !tag || d.tags.includes(`|${tag}|`);
    const okQuery = !query || text.includes(query);
    li.hidden = !(okStatus && okTag && okQuery);
  });

  const sorted = [...items].sort((a, b) => {
    if (sort === "az") return a.dataset.title.localeCompare(b.dataset.title);
    const diff = Number(a.dataset.date) - Number(b.dataset.date);
    return sort === "oldest" ? diff : -diff;
  });
  sorted.forEach((li) => list.appendChild(li));

  return items.filter((li) => !li.hidden).length;
}

function mark(groupId, attr, value) {
  document.querySelectorAll(`#${groupId} button`).forEach((b) => {
    b.classList.toggle("active", value !== null && b.dataset[attr] === value);
  });
}
function setFilter(v) {
  filter = v;
  mark("filters", "filter", v);
}
function setSort(v) {
  sort = v;
  mark("sorts", "sort", v);
}
function setTag(v) {
  tag = v;
  document.querySelectorAll("[data-tag]").forEach((b) => {
    b.classList.toggle("active", tag !== "" && b.dataset.tag === tag);
  });
}
function resetAll() {
  filter = "all";
  sort = "newest";
  query = "";
  mark("filters", "filter", null);
  mark("sorts", "sort", null);
  setTag("");
}

const HELP_ROWS = [
  ["help", "show this list"],
  ["ls", "show all entries (resets filters)"],
  ["cat <name>", "open a note, part of the title works"],
  ["random", "open a random note"],
  ["sim", "open the artificial evolution simulation"],
  ["apple", "play bad apple on a canvas"],
  ["tags", "every tag with counts"],
  ["legend", "what the faces mean"],
  ["stats", "quick numbers"],
  ["filter <status>", "experimenting, learned, evergreen or all"],
  ["tag <name>", "show entries with a tag"],
  ["sort <how>", "newest, oldest or az"],
  ["theme [name]", "toggle light/dark, or pick dark, light or an accent"],
  ["themes", "list the accent themes"],
  ["whoami", "about me"],
  ["clear", "empty the screen and reset filters"],
];

const HELP =
  `<div class="oh">available commands</div>` +
  HELP_ROWS.map(([c, d]) => row(c, esc(d))).join("") +
  `<div class="dim">anything else you type is a search through titles, tags and summaries.</div>` +
  `<div class="dim">everything runs when you press enter · esc clears · ↑ ↓ cycles history · / jumps to the bar</div>`;

function openNote(a) {
  const q = a.join(" ").toLowerCase();
  if (!q) return err("usage: cat <name>");
  const exact = notes.find((n) => n.id.toLowerCase() === q);
  const hits = exact
    ? [exact]
    : notes.filter(
        (n) =>
          n.id.toLowerCase().includes(q) || n.title.toLowerCase().includes(q),
      );
  if (hits.length === 0) return err(`cat: no note matches '${q}'`);
  if (hits.length > 1) {
    return (
      `<div>${hits.length} notes match, be more specific:</div>` +
      hits.map((n) => row(n.id, esc(n.title))).join("")
    );
  }
  location.href = hits[0].url;
  return `opening <b>${esc(hits[0].title)}</b> …`;
}

const commands = {
  help: () => HELP,

  ls: () => {
    resetAll();
  },
  clear: () => {
    resetAll();
    return null;
  },
  reset: () => {
    resetAll();
    return null;
  },

  cat: (a) => openNote(a),
  open: (a) => openNote(a),

  random: () => {
    if (!notes.length) return err("no notes yet");
    const n = notes[Math.floor(Math.random() * notes.length)];
    location.href = n.url;
    return `opening <b>${esc(n.title)}</b> …`;
  },

  sim: () => {
    location.href = "/experiments/artificial-evolution/";
    return "opening the <b>evolution lab</b> …";
  },
  evolve: () => commands.sim(),

  apple: () => {
    location.href = "/experiments/bad-apple/";
    return "opening <b>bad apple</b> …";
  },
  badapple: () => commands.apple(),

  tags: () => {
    if (!allTags.length) return '<span class="dim">no tags yet</span>';
    return (
      allTags
        .map(([t, c]) => row("#" + t, `${"█".repeat(Math.min(c, 20))} ${c}`))
        .join("") +
      `<div class="dim">tip: tag &lt;name&gt; filters by one</div>`
    );
  },

  legend: () =>
    statusKeys
      .map(
        (k) =>
          `<div class="lrow"><span class="face face-${k}">${esc(faces[k].face)}</span>` +
          `<b>${esc(k)}</b><span class="dim">${esc(faces[k].note)} · ${count(k)}</span></div>`,
      )
      .join(""),

  stats: () => {
    const byDate = [...notes].sort((a, b) => a.ts - b.ts);
    let html = row("entries", String(notes.length));
    statusKeys.forEach((k) => {
      html += row(k, `${esc(faces[k].face)}  ${count(k)}`);
    });
    html += row("tags", String(allTags.length));
    if (byDate.length) {
      const f = byDate[0];
      const l = byDate[byDate.length - 1];
      html += row("first", `${f.date}  ${esc(f.title)}`);
      html += row("latest", `${l.date}  ${esc(l.title)}`);
    }
    return html;
  },

  filter: (a) => {
    const v = (a[0] || "").toLowerCase();
    if (v !== "all" && !statusKeys.includes(v)) {
      return err(
        `filter: unknown status '${a[0] || ""}'. try experimenting, learned, evergreen or all`,
      );
    }
    setFilter(v);
  },

  tag: (a) => {
    const v = (a[0] || "").replace(/^#/, "").toLowerCase();
    if (!v) {
      setTag("");
      return;
    }
    if (!notes.some((n) => n.tags.some((t) => t.toLowerCase() === v))) {
      return err(`tag: nothing is tagged '${v}'. type tags to see them all`);
    }
    setTag(v);
  },

  sort: (a) => {
    const v = (a[0] || "").toLowerCase();
    if (!["newest", "oldest", "az"].includes(v))
      return err("sort: try newest, oldest or az");
    setSort(v);
  },

  theme: (a) => {
    const v = (a[0] || "").toLowerCase();
    if (!v) {
      setMode(getMode() === "light" ? "dark" : "light");
      return `mode → <b>${getMode()}</b>`;
    }
    if (v === "dark" || v === "light") {
      setMode(v);
      return `mode → <b>${v}</b>`;
    }
    if (accents.some((x) => x.id === v)) {
      setAccent(v);
      return `accent → <b>${esc(v)}</b>`;
    }
    return err(
      `theme: unknown '${v}'. try dark, light or ${accents.map((x) => x.id).join(", ")}`,
    );
  },

  themes: () =>
    accents
      .map((x) =>
        row(
          x.id,
          x.id === getAccent()
            ? "<b>● current</b>"
            : '<span class="dim">theme ' + esc(x.id) + "</span>",
        ),
      )
      .join("") +
    `<div class="dim">mode: ${getMode()} · try: theme light, theme mint</div>`,

  whoami: () =>
    row("name", esc(profile.name)) +
    row("handle", esc(profile.handle)) +
    row("bio", esc(profile.bio)),
};

const isCmd = (c) => Object.prototype.hasOwnProperty.call(commands, c);

function run(raw) {
  raw = raw.trim();
  const key = first(raw);

  if (!isCmd(key)) {
    query = raw.toLowerCase();
    return showList(describe());
  }

  const args = raw.split(/\s+/).slice(1);
  const out = commands[key](args);

  if (out === null) showIdle();
  else if (typeof out === "string")
    showOutput(`<div class="echo">❯ ${esc(raw)}</div>${out}`);
  else showList(describe());
}

const hist = [];
let hi = -1;

search.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const raw = search.value.trim();
    if (!raw) return;
    hist.unshift(raw);
    hi = -1;
    search.value = "";
    run(raw);
  } else if (e.key === "Escape") {
    search.value = "";
    showIdle();
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    if (!hist.length) return;
    e.preventDefault();
    hi =
      e.key === "ArrowUp"
        ? Math.min(hi + 1, hist.length - 1)
        : Math.max(hi - 1, -1);
    search.value = hi === -1 ? "" : hist[hi];
  }
});

document.addEventListener("keydown", (e) => {
  const t = e.target;
  if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(t.tagName)) {
    e.preventDefault();
    search.focus();
  }
});

document.addEventListener("click", (e) => {
  const f = e.target.closest("[data-filter]");
  if (f) {
    setFilter(f.dataset.filter);
    return showList(describe());
  }

  const s = e.target.closest("[data-sort]");
  if (s) {
    setSort(s.dataset.sort);
    return showList(describe());
  }

  const t = e.target.closest("[data-tag]");
  if (t) {
    setTag(tag === t.dataset.tag ? "" : t.dataset.tag);
    return showList(describe());
  }

  if (e.target.closest("#reset")) {
    resetAll();
    search.value = "";
    showIdle();
  }
});

showIdle();
if (matchMedia("(hover: hover)").matches) search.focus();

function fitBanner() {
  const banner = document.querySelector(".banner-sm");
  if (!banner || banner.offsetParent === null) return;

  const REF = 10;
  banner.style.fontSize = REF + "px";
  const range = document.createRange();
  range.selectNodeContents(banner);
  const natural = range.getBoundingClientRect().width;
  const avail = banner.clientWidth;
  if (!natural || !avail) return;

  const size = Math.min(13, (REF * avail) / natural) * 0.98;
  banner.style.fontSize = size + "px";
}

fitBanner();
addEventListener("resize", fitBanner);
addEventListener("load", fitBanner);
if (document.fonts && document.fonts.ready)
  document.fonts.ready.then(fitBanner);
