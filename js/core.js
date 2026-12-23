// Shared helpers: data loading, formatting, links, tables, charts, focus managers.

const cache = {};
export function load(path) {
  if (!cache[path]) {
    cache[path] = fetch(`data/site/${path}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path}`);
      return r.json();
    });
  }
  return cache[path];
}

export const S = { L: null, mgr: {} }; // league + manager lookup

export async function init() {
  S.L = await load("league");
  for (const m of S.L.managers) S.mgr[m.key] = m;
  S.career = Object.fromEntries(S.L.career.map((c) => [c.key, c]));
  return S.L;
}

// ---------------------------------------------------------------- formatting
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const f0 = (x) => (x == null ? "–" : Math.round(x).toLocaleString());
export const f1 = (x) => (x == null ? "–" : (+x).toFixed(1));
export const f2 = (x) => (x == null ? "–" : (+x).toFixed(2));
export const pct = (x) => (x == null ? "–" : (+x).toFixed(3).replace(/^0/, ""));
export const pct0 = (x) => (x == null ? "–" : `${Math.round(100 * x)}%`);
export const sgn = (x, d = 1) => (x == null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`);
export const rec = (w, l, t) => `${w}-${l}${t ? `-${t}` : ""}`;
export const ord = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

export const N = (k) => S.mgr[k]?.name ?? k ?? "–";
export const mlink = (k) => (k ? `<a class="mgr" href="#/manager/${k}">${esc(N(k))}</a>` : "–");
export const plink = (pid, name) => `<a class="ply" href="#/player/${pid}">${esc(name ?? pid)}</a>`;
export const ylink = (y) => `<a href="#/season/${y}">${y}</a>`;
export const teamName = (k, y) => S.mgr[k]?.teams?.[y] ?? "";
export const note = (k, y) => S.mgr[k]?.notes?.[y];
export const wk = (y, w) => `<a href="#/season/${y}/week/${w}">${y} wk ${w}</a>`;

// ---------------------------------------------------------------- theme helpers
export const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const seqRamp = () => css("--seq").split(",").map((s) => s.trim());
export const posColor = (p) => css({ QB: "--pos-qb", RB: "--pos-rb", WR: "--pos-wr", TE: "--pos-te", K: "--pos-k", "D/ST": "--pos-dst" }[p] || "--mark");
export const POS = ["QB", "RB", "WR", "TE", "K", "D/ST"];

function hexToRgb(h) { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function mix(a, b, t) { const A = hexToRgb(a), B = hexToRgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",")})`; }
// diverging: t in [-1, 1]
export function divColor(t) {
  t = Math.max(-1, Math.min(1, t || 0));
  const mid = css("--div-mid");
  return t >= 0 ? mix(mid, css("--div-pos"), t) : mix(mid, css("--div-neg"), -t);
}
export function seqColor(t) {
  const r = seqRamp();
  t = Math.max(0, Math.min(1, t || 0)) * (r.length - 1);
  const i = Math.min(r.length - 2, Math.floor(t));
  return mix(r[i], r[i + 1], t - i);
}
// readable text on a filled cell
export function inkOn(bg) {
  const m = bg.match(/\d+/g) || hexToRgb(bg);
  const [r, g, b] = m.map(Number);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? "#111" : "#f5f5f5";
}

// ---------------------------------------------------------------- focus managers (up to 3 highlighted)
const FOCUS_VARS = ["--s1", "--s2", "--s3"];
export function getFocus() {
  try { return JSON.parse(localStorage.getItem("focus") || "[]").filter((k) => S.mgr[k]); } catch { return []; }
}
export function setFocus(arr) { localStorage.setItem("focus", JSON.stringify(arr.slice(0, 3))); }
export function focusColor(k) {
  const i = getFocus().indexOf(k);
  return i >= 0 ? css(FOCUS_VARS[i]) : null;
}
export function focusBar(keys = S.L.managers.map((m) => m.key)) {
  const f = getFocus();
  return `<div class="focus" data-focusbar><span class="lab">Highlight up to 3:</span>${keys
    .map((k) => {
      const i = f.indexOf(k);
      const c = i >= 0 ? `style="color:var(${FOCUS_VARS[i]})"` : "";
      return `<button class="chip ${i >= 0 ? "on" : ""}" data-focus="${k}" ${c} aria-pressed="${i >= 0}"><span class="dot" ${i >= 0 ? `style="background:var(${FOCUS_VARS[i]})"` : ""}></span>${esc(N(k))}</button>`;
    })
    .join("")}${f.length ? `<button class="chip" data-focus-clear>clear</button>` : ""}</div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-focus]");
  const c = e.target.closest("[data-focus-clear]");
  if (!b && !c) return;
  let f = getFocus();
  if (c) f = [];
  else {
    const k = b.dataset.focus;
    f = f.includes(k) ? f.filter((x) => x !== k) : [...f, k].slice(-3);
  }
  setFocus(f);
  window.dispatchEvent(new Event("rerender"));
});

// ---------------------------------------------------------------- tables
// cols: [{k, label, fmt(row) -> html, val(row) -> sortable, n: numeric, desc: default desc}]
const tables = {};
let tid = 0;
export function table(cols, rows, opts = {}) {
  const id = `t${++tid}`;
  tables[id] = { cols, rows: rows.slice(), opts, limit: opts.limit ?? Infinity, sortK: opts.sort, dir: opts.dir ?? -1 };
  if (opts.sort) sortRows(tables[id]);
  return `<div class="tbl-wrap"><table id="${id}" class="${opts.cls || ""}">${thead(id)}<tbody>${tbody(id)}</tbody></table></div>${moreBtn(id)}`;
}
function sortRows(t) {
  const c = t.cols.find((c) => c.k === t.sortK);
  if (!c) return;
  const v = c.val || ((r) => r[c.k]);
  t.rows.sort((a, b) => {
    const x = v(a), y = v(b);
    if (x == null) return 1;
    if (y == null) return -1;
    return (x > y ? 1 : x < y ? -1 : 0) * t.dir;
  });
}
function thead(id) {
  const t = tables[id];
  return `<thead><tr>${t.cols.map((c) => `<th class="${c.n ? "n" : ""} ${c.nosort ? "" : "sortable"} ${t.sortK === c.k ? (t.dir > 0 ? "asc" : "desc") : ""}" data-t="${id}" data-k="${c.k}" title="${esc(c.title || "")}">${c.label}</th>`).join("")}</tr></thead>`;
}
function tbody(id) {
  const t = tables[id];
  return t.rows.slice(0, t.limit).map((r, i) => `<tr${t.opts.rowAttr ? " " + t.opts.rowAttr(r) : ""}>${t.cols.map((c) => `<td class="${c.n ? "n" : ""} ${c.cls || ""}">${c.fmt ? c.fmt(r, i) : esc(r[c.k])}</td>`).join("")}</tr>`).join("");
}
function moreBtn(id) {
  const t = tables[id];
  return t.rows.length > t.limit ? `<button class="more" data-more="${id}">Show all ${t.rows.length}</button>` : "";
}
document.addEventListener("click", (e) => {
  const th = e.target.closest("th.sortable");
  if (th && tables[th.dataset.t]) {
    const t = tables[th.dataset.t];
    const c = t.cols.find((c) => c.k === th.dataset.k);
    if (t.sortK === c.k) t.dir *= -1;
    else { t.sortK = c.k; t.dir = c.asc ? 1 : -1; }
    sortRows(t);
    const el = document.getElementById(th.dataset.t);
    el.querySelector("thead").outerHTML = thead(th.dataset.t);
    el.querySelector("tbody").innerHTML = tbody(th.dataset.t);
    return;
  }
  const m = e.target.closest("[data-more]");
  if (m && tables[m.dataset.more]) {
    const t = tables[m.dataset.more];
    t.limit = Infinity;
    document.getElementById(m.dataset.more).querySelector("tbody").innerHTML = tbody(m.dataset.more);
    m.remove();
  }
});

// ---------------------------------------------------------------- charts
const charts = [];
export function disposeCharts() {
  while (charts.length) charts.pop().dispose();
}
window.addEventListener("resize", () => charts.forEach((c) => c.resize()));

export function chart(id, option) {
  const el = document.getElementById(id);
  if (!el || !window.echarts) return null;
  const c = echarts.init(el, null, { renderer: "canvas" });
  c.setOption({
    backgroundColor: "transparent",
    textStyle: { fontFamily: "Inter, system-ui, sans-serif", color: css("--text-2") },
    animationDuration: 500,
    tooltip: tip(),
    ...option,
  });
  charts.push(c);
  return c;
}
export function tip(extra = {}) {
  return {
    backgroundColor: css("--surface-2"), borderColor: css("--line"), borderWidth: 1,
    textStyle: { color: css("--text"), fontSize: 12 }, extraCssText: "box-shadow:0 6px 20px rgba(0,0,0,.25);border-radius:8px;",
    confine: true, ...extra,
  };
}
export function axis(extra = {}) {
  return {
    axisLine: { lineStyle: { color: css("--line") } },
    axisTick: { show: false },
    axisLabel: { color: css("--text-2"), fontSize: 11 },
    splitLine: { lineStyle: { color: css("--grid"), width: 1 } },
    nameTextStyle: { color: css("--text-2"), fontSize: 11 },
    ...extra,
  };
}
export const grid = (extra = {}) => ({ left: 8, right: 16, top: 24, bottom: 8, containLabel: true, ...extra });

// series line style per manager: focused -> color, else muted
export function mgrStyle(k) {
  const c = focusColor(k);
  return c ? { color: c, width: 2.5, z: 10, focused: true } : { color: css("--mark"), width: 1.5, z: 2, focused: false };
}

// ---------------------------------------------------------------- misc
export function tiles(list) {
  return `<div class="tiles">${list.map((t) => `<div class="tile"><div class="lab">${t.lab}</div><div class="val">${t.val}</div>${t.det ? `<div class="det">${t.det}</div>` : ""}</div>`).join("")}</div>`;
}
export const card = (title, body, sub = "", cls = "") => `<section class="card ${cls}">${title ? `<h2>${title}</h2>` : ""}${sub ? `<p class="sub">${sub}</p>` : ""}${body}</section>`;
export const yearSelect = (years, cur, id = "year") => `<select id="${id}" aria-label="Season">${years.map((y) => `<option ${y == cur ? "selected" : ""}>${y}</option>`).join("")}</select>`;

// NFL week for "on this day": week 1 starts the Thursday after Labor Day
export function nflWeekToday(d = new Date()) {
  const y = d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear();
  const sept1 = new Date(y, 8, 1);
  const labor = new Date(y, 8, 1 + ((8 - sept1.getDay()) % 7));
  const kick = new Date(labor.getTime() + 3 * 864e5);
  const w = Math.floor((d - kick) / (7 * 864e5)) + 1;
  return w >= 1 && w <= 18 ? w : null;
}
