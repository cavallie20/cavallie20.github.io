import {
  S, load, esc, f0, f1, f2, pct, pct0, sgn, rec, ord, N, mlink, plink, ylink, wk, teamName, note,
  css, divColor, seqColor, inkOn, focusBar, focusColor, mgrStyle, getFocus, table, chart, tip, axis, grid,
  tiles, card, yearSelect, nflWeekToday,
} from "../core.js";

const L = () => S.L;
const C = (k) => S.career[k];
const regular = (k) => (k === "reg" ? "" : k === "playoff" ? ` <span class="badge">playoffs</span>` : ` <span class="badge">consolation</span>`);
export const gameLine = (r) =>
  `${mlink(r.key)} <b>${f1(r.score)}</b>–${f1(r.opp_score)} ${mlink(r.opp)} <span class="muted small">· ${wk(r.y, r.w)}</span>${regular(r.kind)}`;

// ================================================================= HOME
export async function home(app) {
  const lg = L();
  const champs = lg.years.map((y) => ({ y, k: lg.awards[y].champion }));
  const by = (f, d = -1) => [...lg.career].filter((c) => c.seasons >= 3).sort((a, b) => d * (a[f] - b[f]))[0];
  const most = [...lg.career].sort((a, b) => b.titles - a.titles || b.pct - a.pct)[0];
  const best = by("pct"), lucky = by("luck"), coach = by("coach"), unlucky = by("luck", 1);
  const week = nflWeekToday();
  const otdWeek = week ?? 1 + Math.floor(Math.random() * 13);
  const otd = lg.years.map((y) => lg.games.filter((g) => g.y === y && g.w === otdWeek && g.k !== "consolation")
    .sort((a, b) => Math.max(b.sa, b.sb) - Math.max(a.sa, a.sb))[0]).filter(Boolean);
  const talk = [...lg.talk].sort(() => Math.random() - 0.5).slice(0, 6);

  const trophies = [...lg.career].sort((a, b) => b.titles - a.titles || b.runner_up - a.runner_up || b.pct - a.pct).map((c) => {
    const highs = lg.years.filter((y) => lg.awards[y].high.key === c.key).length;
    const seeds = lg.years.filter((y) => lg.awards[y].top_seed === c.key).length;
    const icons = "🏆".repeat(c.titles) + "🥈".repeat(c.runner_up) + "🥇".repeat(seeds) + "🔥".repeat(highs) + "🚽".repeat(c.sackos);
    return `<div class="shelf"><div class="n">${mlink(c.key)}</div><div class="icons" title="titles, runner-ups, #1 seeds, season high scores, last places">${icons || '<span class="muted small">empty shelf</span>'}</div><div class="muted small">${rec(c.w, c.l, c.t)} · ${c.seasons} season${c.seasons > 1 ? "s" : ""}</div></div>`;
  }).join("");

  app.innerHTML = `
  <div class="hero">
    <h1>${esc(lg.name)}</h1>
    <p>${lg.years.length} seasons, ${lg.career.length} managers, ${lg.games.filter((g) => g.k !== "consolation").length} games that counted, and a lot of receipts.</p>
    <div class="banners">${champs.map((c) => `<a class="banner" href="#/season/${c.y}"><div class="y">${c.y} CHAMP</div><div class="n">${esc(N(c.k))}</div><div class="muted small">${esc(teamName(c.k, c.y))}</div></a>`).join("")}</div>
  </div>
  ${tiles([
    { lab: "Most titles", val: esc(most.name), det: `${most.titles} championships` },
    { lab: "Best career record", val: esc(best.name), det: `${rec(best.w, best.l, best.t)} · ${pct(best.pct)}` },
    { lab: "Luckiest", val: esc(lucky.name), det: `${sgn(lucky.luck)} wins vs all-play` },
    { lab: "Most robbed", val: esc(unlucky.name), det: `${sgn(unlucky.luck)} wins vs all-play` },
    { lab: "Best lineup setter", val: esc(coach.name), det: `${pct0(coach.coach)} of optimal points` },
  ])}
  <div class="grid g2">
    ${card("Dynasty chart", `${focusBar()}<div id="bump" class="chart tall"></div>`, "Final finish each season. Pick managers to highlight; hover for details.", "span2")}
    ${card("Trophy case", `<div class="trophies">${trophies}</div>`, "🏆 title · 🥈 runner-up · 🥇 #1 seed · 🔥 season high score · 🚽 last place")}
    ${card("Trash talk", `<ul class="talk">${talk.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`, "Generated from the data. Refresh for more.")}
    ${card(`On this week${week ? "" : " (offseason pick)"}: week ${otdWeek}`, `<ul class="talk">${otd.map((g) => {
      const w = g.sa >= g.sb ? ["a", "b"] : ["b", "a"];
      return `<li>${ylink(g.y)}: ${mlink(g[w[0]])} <b>${f1(g["s" + w[0]])}</b>–${f1(g["s" + w[1]])} ${mlink(g[w[1]])}${g.k === "playoff" ? ' <span class="badge">playoffs</span>' : ""}</li>`;
    }).join("")}</ul>`, "The biggest score from this week of the NFL season, every year.", "span2")}
  </div>`;

  const n = 10;
  chart("bump", {
    grid: grid({ right: 90, top: 16 }),
    tooltip: tip({ trigger: "item", formatter: (p) => `<b>${esc(p.seriesName)}</b><br>${p.value[0]}: ${ord(p.value[1])}<br><span style="opacity:.7">${esc(teamName(p.data.k, p.value[0]))}</span>` }),
    xAxis: axis({ type: "category", data: lg.years.map(String), boundaryGap: false, splitLine: { show: false } }),
    yAxis: axis({ type: "value", inverse: true, min: 1, max: n, interval: 1, axisLabel: { formatter: (v) => ord(v), color: css("--text-2") } }),
    series: lg.managers.map((m) => {
      const st = mgrStyle(m.key);
      return {
        name: m.name, type: "line", z: st.z, smooth: 0.2, symbolSize: st.focused ? 9 : 7, connectNulls: false,
        data: lg.years.map((y) => {
          const r = lg.seasons.find((s) => s.y === y && s.key === m.key);
          return r ? { value: [String(y), r.finish], k: m.key } : { value: [String(y), null], k: m.key };
        }),
        lineStyle: { color: st.color, width: st.width },
        itemStyle: { color: st.color, borderColor: css("--surface"), borderWidth: 2 },
        endLabel: { show: true, formatter: m.name, color: st.focused ? st.color : css("--text-3"), fontSize: 11, fontWeight: st.focused ? 700 : 400 },
        emphasis: { focus: "series", lineStyle: { width: 3 } },
      };
    }),
  });
}

// ================================================================= STANDINGS
export async function standings(app) {
  const lg = L();
  const cols = [
    { k: "name", label: "Manager", fmt: (r) => mlink(r.key), val: (r) => r.name, asc: true },
    { k: "seasons", label: "Yrs", n: 1 },
    { k: "w", label: "Record", n: 1, fmt: (r) => rec(r.w, r.l, r.t) },
    { k: "pct", label: "Win%", n: 1, fmt: (r) => pct(r.pct) },
    { k: "pf_pg", label: "PF/G", n: 1, fmt: (r) => f1(r.pf_pg) },
    { k: "pa_pg", label: "PA/G", n: 1, fmt: (r) => f1(r.pa_pg) },
    { k: "titles", label: "🏆", n: 1, title: "Championships" },
    { k: "runner_up", label: "🥈", n: 1, title: "Runner-up" },
    { k: "playoffs", label: "Playoffs", n: 1 },
    { k: "po_w", label: "Playoff W-L", n: 1, fmt: (r) => rec(r.po_w, r.po_l) },
    { k: "sackos", label: "🚽", n: 1, title: "Last place" },
    { k: "avg_finish", label: "Avg finish", n: 1, asc: true, fmt: (r) => f1(r.avg_finish) },
    { k: "ap_pct", label: "All-play", n: 1, fmt: (r) => pct(r.ap_pct), title: "Win% if you played every team every week" },
    { k: "luck", label: "Luck", n: 1, fmt: (r) => sgn(r.luck), title: "Actual wins minus all-play expected wins" },
  ];
  const n = 10;
  const grid_ = `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${lg.years.map((y) => `<th>${ylink(y)}</th>`).join("")}</tr></thead><tbody>${lg.managers.map((m) => `<tr><th class="row">${mlink(m.key)}</th>${lg.years.map((y) => {
    const r = lg.seasons.find((s) => s.y === y && s.key === m.key);
    if (!r) return `<td></td>`;
    const bg = seqColor((n - r.finish) / (n - 1));
    const nt = note(m.key, y);
    return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" title="${esc(teamName(m.key, y))}: ${rec(r.w, r.l, r.t)}, seed ${r.seed}, finished ${ord(r.finish)}${nt ? ` (${nt})` : ""}" onclick="location.hash='#/season/${y}'">${r.finish === 1 ? "🏆" : ord(r.finish)}${nt ? "*" : ""}</td>`;
  }).join("")}</tr>`).join("")}</tbody></table></div>
  <div class="legend-scale">1st <span class="bar" style="background:linear-gradient(90deg,${seqColor(1)},${seqColor(0)})"></span> 10th · * ${esc(Object.entries(lg.managers.find((m) => Object.keys(m.notes).length)?.notes || {}).map(([y, t]) => `${y}: ${t}`).join(", "))}</div>`;

  const seasonCols = [
    { k: "y", label: "Year", fmt: (r) => ylink(r.y) },
    { k: "key", label: "Manager", fmt: (r) => mlink(r.key) + (r.note ? ` <span class="badge">${esc(r.note)}</span>` : ""), val: (r) => N(r.key), asc: true },
    { k: "team", label: "Team", fmt: (r) => esc(r.team), cls: "muted" },
    { k: "w", label: "Record", n: 1, fmt: (r) => rec(r.w, r.l, r.t), val: (r) => (r.w + 0.5 * r.t) / r.gp },
    { k: "pf", label: "PF", n: 1, fmt: (r) => f1(r.pf) },
    { k: "pa", label: "PA", n: 1, fmt: (r) => f1(r.pa) },
    { k: "seed", label: "Seed", n: 1, asc: true },
    { k: "finish", label: "Finish", n: 1, asc: true, fmt: (r) => (r.finish === 1 ? "🏆" : ord(r.finish)) },
    { k: "ap_pct", label: "All-play", n: 1, fmt: (r) => pct(r.ap_pct) },
    { k: "luck", label: "Luck", n: 1, fmt: (r) => sgn(r.luck) },
    { k: "coach", label: "Coach", n: 1, fmt: (r) => pct0(r.coach), title: "Actual ÷ optimal lineup points" },
  ];

  app.innerHTML = `
  <div class="page-head"><div><h1>All-time standings</h1><p>Regular-season records, tied to the manager across every team name they've used. Playoff record counts the winners bracket only.</p></div></div>
  ${card("", table(cols, lg.career, { sort: "pct" }))}
  ${card("Finish by season", grid_, "Click a season to open it.")}
  ${card("Win% by season", `${focusBar()}<div id="winpct" class="chart"></div>`)}
  ${card("Every manager-season", table(seasonCols, lg.seasons, { sort: "pf", limit: 20 }))}`;

  chart("winpct", {
    grid: grid({ right: 90 }),
    tooltip: tip({ trigger: "item", formatter: (p) => `<b>${esc(p.seriesName)}</b> ${p.value[0]}<br>${pct(p.value[1])} · ${esc(p.data.rec)}` }),
    xAxis: axis({ type: "category", data: lg.years.map(String), boundaryGap: false, splitLine: { show: false } }),
    yAxis: axis({ type: "value", min: 0, max: 1, axisLabel: { formatter: (v) => pct(v), color: css("--text-2") } }),
    series: lg.managers.map((m) => {
      const st = mgrStyle(m.key);
      return {
        name: m.name, type: "line", z: st.z, symbolSize: st.focused ? 8 : 6,
        data: lg.years.map((y) => {
          const r = lg.seasons.find((s) => s.y === y && s.key === m.key);
          return r ? { value: [String(y), (r.w + 0.5 * r.t) / r.gp], rec: rec(r.w, r.l, r.t) } : { value: [String(y), null] };
        }),
        lineStyle: { color: st.color, width: st.width }, itemStyle: { color: st.color, borderColor: css("--surface"), borderWidth: 2 },
        endLabel: { show: st.focused, formatter: m.name, color: st.color, fontWeight: 700 },
        emphasis: { focus: "series" },
      };
    }),
  });
}

// ================================================================= HEAD TO HEAD
export async function h2h(app) {
  const lg = L();
  const ms = lg.managers.filter((m) => S.career[m.key].seasons >= 2);
  const cell = (a, b) => {
    if (a === b) return `<td class="self"></td>`;
    const h = lg.h2h[`${a}|${b}`];
    if (!h) return `<td></td>`;
    const g = h.w + h.l + h.t;
    const bg = divColor(((h.w - h.l) / g) * 1.6);
    return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" title="${esc(N(a))} vs ${esc(N(b))}: ${rec(h.w, h.l, h.t)}${h.po_w + h.po_l ? `, playoffs ${h.po_w}-${h.po_l}` : ""}" onclick="location.hash='#/rivalry/${a}/${b}'">${rec(h.w, h.l, h.t)}</td>`;
  };
  const pairs = [];
  for (const a of ms) for (const b of ms) if (a.key < b.key && lg.h2h[`${a.key}|${b.key}`]) pairs.push({ a: a.key, b: b.key, ...lg.h2h[`${a.key}|${b.key}`] });
  pairs.forEach((p) => { p.g = p.w + p.l + p.t; p.edge = Math.abs(p.w - p.l); p.margin = (p.pf - p.pa) / p.g; });
  const pairCols = [
    { k: "a", label: "Rivalry", fmt: (r) => `<a href="#/rivalry/${r.a}/${r.b}">${esc(N(r.a))} vs ${esc(N(r.b))}</a>`, nosort: 1 },
    { k: "g", label: "Games", n: 1 },
    { k: "w", label: "Series", n: 1, fmt: (r) => `${r.w >= r.l ? esc(N(r.a)) : esc(N(r.b))} ${Math.max(r.w, r.l)}-${Math.min(r.w, r.l)}${r.t ? `-${r.t}` : ""}`, val: (r) => r.edge },
    { k: "po_w", label: "Playoff meetings", n: 1, val: (r) => r.po_w + r.po_l, fmt: (r) => r.po_w + r.po_l || "" },
    { k: "margin", label: "Avg margin", n: 1, fmt: (r) => f1(Math.abs(r.margin)), val: (r) => Math.abs(r.margin) },
  ];
  app.innerHTML = `
  <div class="page-head"><div><h1>Head-to-head</h1><p>Every regular-season and playoff meeting (consolation games excluded). Read across a row: that manager's record against each column. Click any cell for the full rivalry.</p></div></div>
  ${card("", `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${ms.map((m) => `<th>${esc(m.name)}</th>`).join("")}</tr></thead><tbody>${ms.map((a) => `<tr><th class="row">${mlink(a.key)}</th>${ms.map((b) => cell(a.key, b.key)).join("")}</tr>`).join("")}</tbody></table></div>
  <div class="legend-scale">losing <span class="bar" style="background:linear-gradient(90deg,${divColor(-1)},${divColor(0)},${divColor(1)})"></span> winning record</div>`)}
  <div class="grid g2">
    ${card("Most lopsided rivalries", table(pairCols, pairs, { sort: "w", limit: 10 }))}
    ${card("Most-played rivalries", table(pairCols, pairs, { sort: "g", limit: 10 }))}
  </div>`;
}

export async function rivalry(app, a, b) {
  const lg = L();
  const moves = await load("moves");
  const games = lg.games.filter((g) => g.k !== "consolation" && ((g.a === a && g.b === b) || (g.a === b && g.b === a)))
    .map((g) => { const flip = g.a !== a; return { ...g, sa: flip ? g.sb : g.sa, sb: flip ? g.sa : g.sb }; })
    .sort((x, y) => x.y - y.y || x.w - y.w);
  const h = lg.h2h[`${a}|${b}`] || { w: 0, l: 0, t: 0, pf: 0, pa: 0, po_w: 0, po_l: 0 };
  let streak = "";
  if (games.length) {
    const last = games.at(-1); const wA = last.sa > last.sb; let n = 0;
    for (let i = games.length - 1; i >= 0 && (games[i].sa > games[i].sb) === wA; i--) n++;
    streak = `${N(wA ? a : b)} has won ${n} straight`;
  }
  const bigA = [...games].sort((x, y) => (y.sa - y.sb) - (x.sa - x.sb))[0];
  const bigB = [...games].sort((x, y) => (x.sa - x.sb) - (y.sa - y.sb))[0];
  const trades = moves.trades.filter((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a));
  const pn = (pid) => moves.players[pid]?.name ?? pid;
  const opts = (sel) => lg.managers.map((m) => `<option value="${m.key}" ${m.key === sel ? "selected" : ""}>${esc(m.name)}</option>`).join("");

  app.innerHTML = `
  <div class="page-head"><div><h1>${esc(N(a))} vs ${esc(N(b))}</h1><p>${games.length} meetings${streak ? ` · ${esc(streak)}` : ""}</p></div>
    <div><select id="ra">${opts(a)}</select> vs <select id="rb">${opts(b)}</select></div></div>
  ${tiles([
    { lab: `${esc(N(a))}'s record`, val: rec(h.w, h.l, h.t), det: h.po_w + h.po_l ? `playoffs ${h.po_w}-${h.po_l}` : "never met in the playoffs" },
    { lab: "Avg score", val: `${f1(h.pf / Math.max(1, games.length))}–${f1(h.pa / Math.max(1, games.length))}`, det: `${esc(N(a))}–${esc(N(b))}` },
    { lab: `${esc(N(a))}'s biggest win`, val: bigA && bigA.sa > bigA.sb ? `+${f1(bigA.sa - bigA.sb)}` : "–", det: bigA && bigA.sa > bigA.sb ? `${bigA.y} wk ${bigA.w}` : "" },
    { lab: `${esc(N(b))}'s biggest win`, val: bigB && bigB.sb > bigB.sa ? `+${f1(bigB.sb - bigB.sa)}` : "–", det: bigB && bigB.sb > bigB.sa ? `${bigB.y} wk ${bigB.w}` : "" },
    { lab: "Trades together", val: trades.length, det: "" },
  ])}
  ${card("Every meeting", `<div id="riv" class="chart"></div>`, `Bars above zero are ${esc(N(a))} wins, below are ${esc(N(b))} wins.`)}
  <div class="grid g2">
    ${card("Game log", table([
      { k: "y", label: "Game", fmt: (g) => `${wk(g.y, g.w)}${g.k === "playoff" ? ' <span class="badge">playoffs</span>' : ""}${g.override ? ' <span class="badge" title="ESPN official score differs from lineup sum (commissioner edit)">official</span>' : ""}`, val: (g) => g.y * 100 + g.w },
      { k: "sa", label: esc(N(a)), n: 1, fmt: (g) => (g.sa > g.sb ? `<b>${f1(g.sa)}</b>` : f1(g.sa)) },
      { k: "sb", label: esc(N(b)), n: 1, fmt: (g) => (g.sb > g.sa ? `<b>${f1(g.sb)}</b>` : f1(g.sb)) },
      { k: "m", label: "Margin", n: 1, val: (g) => g.sa - g.sb, fmt: (g) => sgn(g.sa - g.sb) },
    ], games, { sort: "y", dir: -1 }))}
    ${card("Trades between them", trades.length ? trades.map((t) => `<p><b>${ylink(t.y)} wk ${t.w}</b>: ${mlink(t.a)} got ${t.a_got.map((x) => plink(x.pid, pn(x.pid))).join(", ") || "—"} (${f0(t.a_pts)} pts); ${mlink(t.b)} got ${t.b_got.map((x) => plink(x.pid, pn(x.pid))).join(", ") || "—"} (${f0(t.b_pts)} pts).${t.winner ? ` <span class="badge">${esc(N(t.winner))} won by ${f0(t.margin)}</span>` : ""}</p>`).join("") : `<p class="muted">No trades. Maybe there's a reason.</p>`)}
  </div>`;
  const go = () => { const x = document.getElementById("ra").value, y = document.getElementById("rb").value; if (x !== y) location.hash = `#/rivalry/${x}/${y}`; };
  document.getElementById("ra").onchange = go;
  document.getElementById("rb").onchange = go;
  chart("riv", {
    grid: grid(),
    tooltip: tip({ trigger: "item", formatter: (p) => { const g = games[p.dataIndex]; return `${g.y} wk ${g.w}${g.k === "playoff" ? " (playoffs)" : ""}<br>${esc(N(a))} ${f1(g.sa)} – ${f1(g.sb)} ${esc(N(b))}`; } }),
    xAxis: axis({ type: "category", data: games.map((g) => `${String(g.y).slice(2)}·${g.w}`), axisLabel: { color: css("--text-2"), fontSize: 10 } }),
    yAxis: axis({ type: "value", name: "margin" }),
    series: [{
      type: "bar", barMaxWidth: 18,
      data: games.map((g) => ({ value: +(g.sa - g.sb).toFixed(2), itemStyle: { color: g.sa > g.sb ? css("--s1") : css("--s2"), borderRadius: g.sa > g.sb ? [4, 4, 0, 0] : [0, 0, 4, 4] } })),
    }],
  });
}

// ================================================================= LUCK
export async function luck(app, q) {
  const lg = L();
  const years = lg.years;
  const sy = +(new URLSearchParams(location.hash.split("?")[1] || "").get("y") || years.at(-1));
  const season = await load(`seasons/${sy}`);
  const rows = lg.seasons.map((r) => ({ ...r, wp: (r.w + 0.5 * r.t) / r.gp }));

  // heartbreak & lucky wins from weekly game scores
  const hb = {};
  lg.managers.forEach((m) => (hb[m.key] = { key: m.key, robbed: 0, lucky: 0, top3loss: 0 }));
  for (const y of years) {
    const reg = lg.games.filter((g) => g.y === y && g.k === "reg");
    const weeks = [...new Set(reg.map((g) => g.w))];
    for (const w of weeks) {
      const gs = reg.filter((g) => g.w === w);
      const scores = gs.flatMap((g) => [g.sa, g.sb]).sort((x, y) => y - x);
      const med = (scores[4] + scores[5]) / 2;
      for (const g of gs) for (const [me, s, o] of [[g.a, g.sa, g.sb], [g.b, g.sb, g.sa]]) {
        const rank = scores.indexOf(s) + 1;
        if (s < o && rank <= 2) hb[me].robbed++;
        if (s < o && rank <= 3) hb[me].top3loss++;
        if (s > o && s < med) hb[me].lucky++;
      }
    }
  }
  const swap = season.swap;
  const keys = season.rows.map((r) => r.key);
  const swapHtml = `<div class="tbl-wrap"><table class="matrix"><thead><tr><th class="row">team ↓ / schedule →</th>${keys.map((k) => `<th>${esc(N(k))}</th>`).join("")}</tr></thead><tbody>${keys.map((a) => {
    const act = swap[a][a][0];
    return `<tr><th class="row">${mlink(a)}</th>${keys.map((b) => {
      const [w, l] = swap[a][b];
      if (a === b) return `<td class="cell" style="outline:2px solid var(--text-2)">${w}-${l}</td>`;
      const bg = divColor((w - act) / 4);
      return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" title="${esc(N(a))} with ${esc(N(b))}'s schedule: ${w}-${l} (actual ${act}-${swap[a][a][1]})">${w}-${l}</td>`;
    }).join("")}</tr>`;
  }).join("")}</tbody></table></div><div class="legend-scale">fewer wins <span class="bar" style="background:linear-gradient(90deg,${divColor(-1)},${divColor(0)},${divColor(1)})"></span> more wins than actual · outlined = actual</div>`;

  const careerSorted = [...lg.career].sort((a, b) => b.luck - a.luck);
  app.innerHTML = `
  <div class="page-head"><div><h1>Luck</h1><p><b>All-play</b> = your record if you played every other team every week. It strips out the schedule. <b>Luck</b> = actual wins − all-play expected wins. Positive means the schedule carried you.</p></div></div>
  ${card("Good, lucky, robbed, or bad?", `${focusBar()}<div id="quad" class="chart tall"></div>`, "Each dot is one manager-season. Above the line you won more than your scoring deserved.")}
  <div class="grid g2">
    ${card("Career luck", `<div id="cluck" class="chart"></div>`)}
    ${card("Heartbreak index", table([
      { k: "key", label: "Manager", fmt: (r) => mlink(r.key), val: (r) => N(r.key), asc: true },
      { k: "robbed", label: "Lost w/ top-2 score", n: 1, title: "Lost while posting one of the two best scores that week" },
      { k: "top3loss", label: "Lost w/ top-3", n: 1 },
      { k: "lucky", label: "Won below median", n: 1, title: "Won despite scoring below the league median that week" },
    ], Object.values(hb).filter((r) => S.career[r.key].seasons > 1), { sort: "robbed" }))}
  </div>
  ${card(`Schedule swap: ${sy}`, `<p class="sub">What each team's record would have been with someone else's schedule. ${yearSelect(years, sy, "swapy")}</p>${swapHtml}`)}
  ${card("Luck by season", table([
    { k: "y", label: "Year", fmt: (r) => ylink(r.y) },
    { k: "key", label: "Manager", fmt: (r) => mlink(r.key), val: (r) => N(r.key), asc: true },
    { k: "wp", label: "Record", n: 1, fmt: (r) => rec(r.w, r.l, r.t) },
    { k: "ap_pct", label: "All-play", n: 1, fmt: (r) => `${f1(r.apw)}-${f1(r.apl)} (${pct(r.ap_pct)})` },
    { k: "xw", label: "Expected W", n: 1, fmt: (r) => f1(r.xw) },
    { k: "luck", label: "Luck", n: 1, fmt: (r) => sgn(r.luck) },
    { k: "pa", label: "PA/G", n: 1, val: (r) => r.pa / r.gp, fmt: (r) => f1(r.pa / r.gp) },
    { k: "seed", label: "Seed", n: 1, asc: true },
    { k: "ap_seed", label: "All-play seed", n: 1, asc: true },
  ], rows, { sort: "luck", limit: 15 }))}`;

  document.getElementById("swapy").onchange = (e) => { location.hash = `#/luck?y=${e.target.value}`; };

  const focus = getFocus();
  chart("quad", {
    grid: grid({ top: 30 }),
    tooltip: tip({ trigger: "item", formatter: (p) => { const r = p.data.r; return r ? `<b>${esc(N(r.key))}</b> ${r.y}<br>Actual ${rec(r.w, r.l, r.t)} (${pct(r.wp)})<br>All-play ${pct(r.ap_pct)}<br>Luck ${sgn(r.luck)} W` : ""; } }),
    xAxis: axis({ type: "value", name: "All-play win% (how good you were)", nameLocation: "middle", nameGap: 26, min: 0, max: 1, axisLabel: { formatter: pct, color: css("--text-2") } }),
    yAxis: axis({ type: "value", name: "Actual win%", min: 0, max: 1, axisLabel: { formatter: pct, color: css("--text-2") } }),
    graphic: [
      ["Good & lucky", "right", "top"], ["Frauds", "left", "top"], ["Robbed", "right", "bottom"], ["Bad & unlucky", "left", "bottom"],
    ].map(([t, h, v]) => ({ type: "text", [h]: h === "left" ? 70 : 30, [v]: v === "top" ? 34 : 50, style: { text: t, fill: css("--text-3"), font: "600 12px Inter" }, silent: true })),
    series: [
      { type: "line", data: [[0, 0], [1, 1]], symbol: "none", lineStyle: { color: css("--text-3"), width: 1 }, silent: true, tooltip: { show: false } },
      {
        type: "scatter", symbolSize: 10,
        data: rows.filter((r) => !focus.includes(r.key)).map((r) => ({ value: [r.ap_pct, r.wp], r, itemStyle: { color: css("--mark"), borderColor: css("--surface"), borderWidth: 2 } })),
      },
      ...focus.map((k) => ({
        type: "scatter", symbolSize: 12, z: 10, name: N(k), labelLayout: { hideOverlap: true },
        data: rows.filter((r) => r.key === k).map((r) => ({ value: [r.ap_pct, r.wp], r, label: { show: true, formatter: `${N(k)} ’${String(r.y).slice(2)}`, position: "right", color: css("--text"), fontSize: 11 } })),
        itemStyle: { color: focusColor(k), borderColor: css("--surface"), borderWidth: 2 },
      })),
    ],
  });
  chart("cluck", {
    grid: grid({ left: 8, right: 44 }),
    tooltip: tip({ trigger: "item", formatter: (p) => `${esc(p.name)}: ${sgn(p.value)} wins` }),
    xAxis: axis({ type: "value" }),
    yAxis: axis({ type: "category", data: careerSorted.map((c) => c.name).reverse(), splitLine: { show: false } }),
    series: [{
      type: "bar", barMaxWidth: 16,
      data: careerSorted.map((c) => ({ value: c.luck, itemStyle: { color: c.luck >= 0 ? css("--div-pos") : css("--div-neg"), borderRadius: c.luck >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })).reverse(),
      label: { show: true, position: "right", formatter: (p) => sgn(p.value), color: css("--text-2"), fontSize: 11 },
    }],
  });
}

// ================================================================= RECORDS
export async function records(app) {
  const lg = L();
  const R = lg.records;
  const g = (r) => gameLine(r);
  const pl = (r) => `${plink(r.pid, r.player)} <span class="muted small">${esc(r.pos)}</span> <b>${f1(r.val)}</b> for ${mlink(r.key)} <span class="muted small">· ${wk(r.y, r.w)}</span>`;
  const sz = (r) => `${mlink(r.key)} <b>${f2(r.val)}</b> <span class="muted small">· ${ylink(r.y)} (${r.rec})</span>`;
  const sec = [
    ["Highest score", R.high_score, (r) => `<b class="num">${f1(r.val)}</b> ${g(r)}`],
    ["Lowest score", R.low_score, (r) => `<b class="num">${f1(r.val)}</b> ${g(r)}`],
    ["Biggest blowout", R.blowout, (r) => `<b>+${f1(r.val)}</b> ${g(r)}`],
    ["Closest win", R.nailbiter, (r) => `<b>+${f2(r.val)}</b> ${g(r)}`],
    ["Most points in a loss", R.best_loss, (r) => `<b>${f1(r.val)}</b> ${g(r)}`],
    ["Fewest points in a win", R.worst_win, (r) => `<b>${f1(r.val)}</b> ${g(r)}`],
    ["Highest combined score", R.combined, (r) => `<b>${f1(r.val)}</b> ${g(r)}`],
    ["Best player game", R.player_game, pl],
    ["Best bench performance", R.bench_player_game, (r) => `${pl(r)} <span class="badge l">benched</span>`],
    ["Most bench points (week)", R.bench_week, (r) => `<b>${f1(r.val)}</b> on the bench · ${g(r)}`],
    ["Most points left on bench", R.plob_week, (r) => `<b>${f1(r.val)}</b> left · ${g(r)}`],
    ["Biggest dud start (non-K/DST)", R.dud_start, pl],
    ["Best PF/game (season)", R.season_pf_pg, sz],
    ["Worst PF/game (season)", R.season_low_pf_pg, sz],
    ["Best win% (season)", R.season_win_pct, sz],
    ["Worst win% (season)", R.season_loss_pct, sz],
    ["Toughest schedule (PA/game)", R.season_pa_pg, sz],
    ["Luckiest season", R.season_luck, (r) => `${mlink(r.key)} <b>${sgn(r.val)}</b> W <span class="muted small">· ${ylink(r.y)} (${r.rec})</span>`],
    ["Unluckiest season", R.season_unluck, (r) => `${mlink(r.key)} <b>${sgn(r.val)}</b> W <span class="muted small">· ${ylink(r.y)} (${r.rec})</span>`],
    ["Best lineup setting (season)", R.season_coach, (r) => `${mlink(r.key)} <b>${pct0(r.val)}</b> <span class="muted small">· ${ylink(r.y)}</span>`],
    ["Worst lineup setting (season)", R.season_bad_coach, (r) => `${mlink(r.key)} <b>${pct0(r.val)}</b> <span class="muted small">· ${ylink(r.y)}</span>`],
    ["Most pickups (season)", R.season_adds, (r) => `${mlink(r.key)} <b>${f0(r.val)}</b> adds <span class="muted small">· ${ylink(r.y)}</span>`],
    ["Longest win streak", R.win_streak, (r) => `${mlink(r.key)} <b>${r.val}</b> <span class="muted small">${esc(r.from)} → ${esc(r.to)}</span>`],
    ["Longest losing streak", R.loss_streak, (r) => `${mlink(r.key)} <b>${r.val}</b> <span class="muted small">${esc(r.from)} → ${esc(r.to)}</span>`],
  ];
  app.innerHTML = `
  <div class="page-head"><div><h1>Record book</h1><p>Weekly records include every game, consolation too (marked). Season records are regular season only. Streaks run across seasons.</p></div></div>
  ${card("Highest score: the progression", `<div id="prog" class="chart short"></div>`, "Every time the all-time single-week high was broken.")}
  <div class="grid g2">${sec.map(([t, rows, fmt]) => card(t, `<div style="font-size:1.05rem;margin-bottom:6px">${fmt(rows[0])}</div><details><summary>Top ${rows.length}</summary><ol class="small">${rows.slice(1).map((r) => `<li>${fmt(r)}</li>`).join("")}</ol></details>`)).join("")}</div>`;
  const p = R.high_score_progression;
  chart("prog", {
    grid: grid({ top: 30 }),
    tooltip: tip({ trigger: "item", formatter: (x) => { const r = p[x.dataIndex]; return `${esc(N(r.key))}: ${f1(r.score)}<br>${r.y} week ${r.w}`; } }),
    xAxis: axis({ type: "category", data: p.map((r) => `${r.y} wk${r.w}`), splitLine: { show: false } }),
    yAxis: axis({ type: "value", min: (v) => Math.floor(v.min / 10) * 10 }),
    series: [{ type: "line", step: "end", data: p.map((r) => r.score), symbolSize: 9, lineStyle: { color: css("--accent"), width: 2 }, itemStyle: { color: css("--accent"), borderColor: css("--surface"), borderWidth: 2 },
      label: { show: true, formatter: (x) => N(p[x.dataIndex].key), position: "top", color: css("--text"), fontSize: 11 } }],
  });
}
