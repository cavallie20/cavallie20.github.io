import { init, load, disposeCharts, esc, S } from "./core.js";
import * as league from "./pages/league.js";
import * as skill from "./pages/skill.js";
import * as entity from "./pages/entity.js";

const routes = [
  [/^$/, league.home],
  [/^standings$/, league.standings],
  [/^h2h$/, league.h2h],
  [/^rivalry\/(\w+)\/(\w+)$/, league.rivalry],
  [/^luck$/, league.luck],
  [/^records$/, league.records],
  [/^bench$/, skill.bench],
  [/^draft$/, skill.draft],
  [/^waivers$/, skill.waivers],
  [/^trades$/, skill.trades],
  [/^seasons$/, entity.seasons],
  [/^season\/(\d{4})(?:\/week\/(\d+))?$/, entity.season],
  [/^managers$/, entity.managers],
  [/^manager\/(\w+)$/, entity.manager],
  [/^players$/, entity.players],
  [/^player\/(-?\d+)$/, entity.player],
];

const app = document.getElementById("app");
let lastRoute = null;

async function render() {
  const hash = location.hash.replace(/^#\/?/, "");
  const [path, query] = hash.split("?");
  const sameRoute = lastRoute === path;
  lastRoute = path;
  document.querySelectorAll(".nav a").forEach((a) => {
    const seg = a.getAttribute("href").slice(2);
    a.classList.toggle("on", path === seg || (seg && path.startsWith(seg.replace(/s$/, ""))));
  });
  document.querySelector(".nav").classList.remove("open");
  disposeCharts();
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      try {
        const y = window.scrollY;
        await fn(app, ...m.slice(1), new URLSearchParams(query || ""));
        if (sameRoute) window.scrollTo(0, y);
        else window.scrollTo(0, 0);
      } catch (e) {
        console.error(e);
        app.innerHTML = `<div class="card"><h2>Something broke</h2><p class="muted">${esc(e.message)}</p></div>`;
      }
      return;
    }
  }
  app.innerHTML = `<div class="card"><h2>Nothing here</h2><p><a href="#/">Back home</a></p></div>`;
}

// search: managers + players
let index = null;
const input = document.getElementById("search");
const results = document.getElementById("search-results");
let sel = -1;
input.addEventListener("focus", async () => { index ??= await load("players/index"); });
input.addEventListener("input", async () => {
  index ??= await load("players/index");
  const q = input.value.trim().toLowerCase();
  sel = -1;
  if (q.length < 2) { results.hidden = true; return; }
  const mgrs = S.L.managers.filter((m) => m.name.toLowerCase().includes(q) || Object.values(m.teams).some((t) => t.toLowerCase().includes(q)))
    .map((m) => `<a href="#/manager/${m.key}"><span>${esc(m.name)}</span><span class="muted small">manager</span></a>`);
  const ply = index.filter((p) => p.n.toLowerCase().includes(q)).slice(0, 12)
    .map((p) => `<a href="#/player/${p.id}"><span>${esc(p.n)}</span><span class="muted small">${esc(p.p || "")} · ${p.m} mgr${p.m === 1 ? "" : "s"}</span></a>`);
  results.innerHTML = [...mgrs, ...ply].join("") || `<div class="muted small" style="padding:8px">No matches</div>`;
  results.hidden = false;
});
input.addEventListener("keydown", (e) => {
  const items = [...results.querySelectorAll("a")];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
    items.forEach((a, i) => a.classList.toggle("sel", i === sel));
  } else if (e.key === "Enter" && items.length) {
    location.hash = items[Math.max(0, sel)].getAttribute("href");
    results.hidden = true; input.value = ""; input.blur();
  } else if (e.key === "Escape") { results.hidden = true; input.blur(); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".tools")) results.hidden = true;
  if (e.target.closest(".search-results a")) { results.hidden = true; input.value = ""; }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== input && !/input|select|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
});

document.getElementById("theme").addEventListener("click", () => {
  const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = t;
  localStorage.setItem("theme", t);
  render();
});
document.querySelector(".menu-btn").addEventListener("click", (e) => {
  const nav = document.querySelector(".nav");
  nav.classList.toggle("open");
  e.currentTarget.setAttribute("aria-expanded", nav.classList.contains("open"));
});

window.addEventListener("hashchange", render);
window.addEventListener("rerender", render);
init().then(() => {
  document.getElementById("built").textContent = `${S.L.years[0]}–${S.L.years.at(-1)}`;
  render();
});
