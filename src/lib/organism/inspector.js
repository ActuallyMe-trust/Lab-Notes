import {
  humanSize,
  categoryLabel,
  extensionOf,
  PREVIEW_ALLOWLIST,
} from "./config.js";

function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

const STATUS_TEXT = {
  added: "NEW IN THIS BUILD",
  modified: "MODIFIED",
  renamed: "RENAMED",
  removed: "REMOVED",
  changed: "CONTAINS CHANGES",
  unchanged: "ACTIVE",
};

export class Inspector {
  /* root: the <aside>. handlers: { onJump(path), onClose() } */
  constructor(root, handlers = {}) {
    this.root = root;
    this.handlers = handlers;
    this.body = root.querySelector("[data-inspector-body]");
    const close = root.querySelector("[data-inspector-close]");
    if (close)
      close.addEventListener(
        "click",
        () => handlers.onClose && handlers.onClose(),
      );
  }

  get isOpen() {
    return !this.root.hidden;
  }

  hide() {
    this.root.hidden = true;
    this.body.textContent = "";
  }

  show(info) {
    const { node, path } = info;
    const body = this.body;
    body.textContent = "";
    this.root.hidden = false;

    const isDir = node.type === "directory";
    const status = info.ghost ? "removed" : info.status || "unchanged";

    body.appendChild(h("p", "insp-kicker", "ENTITY INSPECTION"));
    body.appendChild(
      h("h2", "insp-name", path === "" ? `${node.name}` : node.name),
    );

    const st = h("p", `insp-status st-${status}`);
    st.appendChild(h("span", "insp-status-label", "STATUS: "));
    st.appendChild(
      h("span", "insp-status-value", STATUS_TEXT[status] || "ACTIVE"),
    );
    body.appendChild(st);
    if (status === "renamed" && info.from)
      body.appendChild(h("p", "insp-note", `moved from ${info.from}`));
    if (info.ghost)
      body.appendChild(
        h(
          "p",
          "insp-note",
          isDir
            ? `this folder (with ${node.descendantFiles || 0} file${node.descendantFiles === 1 ? "" : "s"}) existed in the earlier build and is gone`
            : "this file existed in the earlier build and is gone",
        ),
      );

    const rows = h("dl", "insp-rows");
    const row = (label, value) => {
      rows.appendChild(h("dt", null, label));
      rows.appendChild(h("dd", null, value));
    };
    row(
      "Type",
      isDir
        ? path === ""
          ? "project root"
          : "directory"
        : categoryLabel(node.category),
    );
    row(
      "Location",
      path === ""
        ? "/"
        : path.includes("/")
          ? `${path.slice(0, path.lastIndexOf("/"))}/`
          : "/",
    );
    if (!isDir) {
      row("Extension", node.extension ? `.${node.extension}` : "none");
      row("Category", node.category || "other");
      if (typeof node.size === "number") row("Size", humanSize(node.size));
      if (node.hash) row("Fingerprint", node.hash);
      if (node.modified) row("Modified", node.modified.slice(0, 10));
      row(
        "Source preview",
        PREVIEW_ALLOWLIST.includes(path)
          ? "available"
          : "not available (metadata only)",
      );
    } else if (info.stats) {
      row(
        "Contains",
        `${info.stats.files} file${info.stats.files === 1 ? "" : "s"}, ${info.stats.directories} folder${info.stats.directories === 1 ? "" : "s"}`,
      );
      row("Total size", humanSize(info.stats.bytes));
    }
    if (info.buildId) row("Build", info.buildId);
    body.appendChild(rows);

    if (path !== "") {
      const parent = path.includes("/")
        ? path.slice(0, path.lastIndexOf("/"))
        : "";
      const sec = h("section", "insp-section");
      sec.appendChild(h("h3", null, "STRUCTURAL PARENT"));
      const b = h(
        "button",
        "insp-link",
        parent === "" ? "project root" : parent,
      );
      b.type = "button";
      b.addEventListener(
        "click",
        () => this.handlers.onJump && this.handlers.onJump(parent),
      );
      sec.appendChild(b);
      body.appendChild(sec);
    }

    if (
      info.flags &&
      (info.flags.hub || info.flags.orphan || info.flags.cycle)
    ) {
      const sec = h("section", "insp-section");
      sec.appendChild(h("h3", null, "ROLE IN THE BODY"));
      if (info.flags.hub)
        sec.appendChild(
          h(
            "p",
            "insp-flag hub",
            `A hub: used by ${info.flags.hubCount} other files.`,
          ),
        );
      if (info.flags.orphan)
        sec.appendChild(
          h(
            "p",
            "insp-flag orphan",
            "Disconnected: no other analyzed file uses it, and it uses none.",
          ),
        );
      if (info.flags.cycle)
        sec.appendChild(
          h("p", "insp-flag cycle", "Part of a circular import."),
        );
      body.appendChild(sec);
    }

    if (info.deps && !isDir) {
      const d = info.deps;
      const group = (title, list, makeText) => {
        if (!list.length) return;
        const sec = h("section", "insp-section");
        sec.appendChild(h("h3", null, `${title} (${list.length})`));
        const ul = h("ul", "insp-list");
        for (const item of list.slice(0, 40)) {
          const li = h("li");
          if (item.path) {
            const b = h(
              "button",
              `insp-link conf-${item.confidence}`,
              item.path,
            );
            b.type = "button";
            b.addEventListener(
              "click",
              () => this.handlers.onJump && this.handlers.onJump(item.path),
            );
            li.appendChild(b);
            li.appendChild(
              h("span", `conf-tag conf-${item.confidence}`, item.confidence),
            );
          } else {
            li.appendChild(h("span", null, makeText(item)));
          }
          ul.appendChild(li);
        }
        if (list.length > 40)
          ul.appendChild(h("li", "insp-more", `and ${list.length - 40} more`));
        sec.appendChild(ul);
        body.appendChild(sec);
      };
      group("USES", d.uses);
      group("USED BY", d.usedBy);
      group(
        "UNRESOLVED",
        d.unresolved.map((e) => ({ text: e.specifier })),
        (i) => `${i.text} (could not be resolved)`,
      );
      group(
        "OUTSIDE PACKAGES",
        d.external.map((s) => ({ text: s })),
        (i) => i.text,
      );
    }

    this.root.scrollTop = 0;
  }
}

export { extensionOf };
