const site = JSON.parse(document.getElementById("site-data").textContent);

export const accents = site.accents;

export function getMode() {
  return document.documentElement.dataset.mode === "light" ? "light" : "dark";
}

export function getAccent() {
  return document.documentElement.dataset.accent || "pink";
}

export function setMode(m) {
  m = m === "light" ? "light" : "dark";
  document.documentElement.dataset.mode = m;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", m === "light" ? "#f5f5f6" : "#09090a");
  try {
    localStorage.setItem("mode", m);
  } catch (e) {}
}

export function setAccent(id) {
  if (!accents.some((a) => a.id === id)) id = "pink";
  document.documentElement.dataset.accent = id;
  try {
    localStorage.setItem("accent", id);
  } catch (e) {}
  refreshThemeUi();
}

export function cycleAccent() {
  const i = accents.findIndex((a) => a.id === getAccent());
  setAccent(accents[(i + 1) % accents.length].id);
}

function refreshThemeUi() {
  const a = accents.find((x) => x.id === getAccent()) || accents[0];
  document.querySelectorAll("[data-accent-name]").forEach((el) => {
    el.textContent = a.label;
  });
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-mode-toggle]")) {
    setMode(getMode() === "light" ? "dark" : "light");
  } else if (e.target.closest("[data-accent-cycle]")) {
    cycleAccent();
  }
});

if (!accents.some((a) => a.id === getAccent())) setAccent("pink");
refreshThemeUi();
