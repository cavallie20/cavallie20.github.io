import {
  S, load, esc, f0, f1, f2, pct, pct0, sgn, rec, ord, N, mlink, plink, ylink, wk, teamName,
  css, divColor, seqColor, inkOn, focusBar, focusColor, getFocus, table, chart, tip, axis, grid,
  tiles, card, yearSelect, posColor, POS,
} from "../core.js";

const L = () => S.L;
const SLOT_ORDER = ["QB", "RB", "WR", "TE", "RB/WR/TE", "OP", "D/ST", "K", "BE", "IR"];

// ---------------------------------------------------------------- shared box score
export function boxTable(rows, title) {
  const sorted = [...rows].sort((a, b) => SLOT_ORDER.indexOf(a[2]) - SLOT_ORDER.indexOf(b[2]) || b[3] - a[3]);
  const act = rows.filter((r) => r[2] !== "BE" && r[2] !== "IR").reduce((s, r) => s + r[3], 0);
  const opt = rows.filter((r) => r[5]).reduce((s, r) => s + r[3], 0);
  const tr = (r) => {
    const start = r[2] !== "BE" && r[2] !== "IR";
    const cls = `${start ? "" : "bench"} ${!start && r[5] ? "should" : ""} ${start && !r[5] ? "shouldnt" : ""}`;
    return `<tr class="${cls}"><td>${plink(r[6], r[0])}</td><td class="muted small">${esc(r[2] === "RB/WR/TE" ? "FLEX" : r[2])}</td><td class="muted small">${esc(r[1])}</td><td class="n muted small">${f1(r[4])}</td><td class="n">${f1(r[3])}</td></tr>`;
  };
  return `<div><h3>${title}</h3><table><thead><tr><th>Player</th><th>Slot</th><th>Pos</th><th class="n">Proj</th><th class="n">Pts</th></tr></thead><tbody>${sorted.map(tr).join("")}
  <tr class="tot"><td colspan="4">Lineup</td><td class="n">${f1(act)}</td></tr><tr class="tot"><td colspan="4">Optimal <span class="muted small">(↑ should have started, ↓ should have sat)</span></td><td class="n">${f1(opt)}</td></tr></tbody></table></div>`;
}
export async function boxScore(el, y, w, a, b) {
  const box = await load(`seasons/${y}-box`);
  const A = box[`${w}|${a}`], B = box[`${w}|${b}`];
  el.innerHTML = `<div class="box">${A ? boxTable(A, `${esc(N(a))} · ${esc(teamName(a, y))}`) : ""}${B ? boxTable(B, `${esc(N(b))} · ${esc(teamName(b, y))}`) : ""}</div>`;
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-box]");
  if (!g || e.target.closest("a")) return;
  const [y, w, a, b, target] = g.dataset.box.split("|");
  boxScore(document.getElementById(target), +y, +w, a, b);
});

// ================================================================= BENCH
export async function bench(app) {
  const lg = L();
  const C = lg.career.filter((c) => c.seasons >= 1).map((c) => ({ ...c, gut_pct: c.gut_n ? c.gut_right / c.gut_n : null }));
  const sorted = [...C].sort((a, b) => b.coach - a.coach);
  const posAgg = {};
  for (const r of lg.seasons) {
    posAgg[r.key] ??= { key: r.key };
    for (const p of POS) posAgg[r.key][p] = (posAgg[r.key][p] || 0) + (r.pos_lost?.[p] || 0);
  }
  const posRows = Object.values(posAgg).map((r) => ({ ...r, gp: S.career[r.key].w + S.career[r.key].l + S.career[r.key].t }));
  const maxPos = Math.max(...posRows.flatMap((r) => POS.map((p) => Math.abs(r[p] / r.gp))));
  const n = 10;
  const coachGrid = `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${lg.years.map((y) => `<th>${y}</th>`).join("")}</tr></thead><tbody>${lg.managers.map((m) => `<tr><th class="row">${mlink(m.key)}</th>${lg.years.map((y) => {
    const r = lg.seasons.find((s) => s.y === y && s.key === m.key);
    if (!r) return "<td></td>";
    const bg = seqColor((r.coach - 0.78) / 0.16);
    return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" title="${pct0(r.coach)} of optimal · ${f0(r.plob)} pts left on bench · ${r.lineup_lost} games lost to lineup">${Math.round(100 * r.coach)}</td>`;
  }).join("")}</tr>`).join("")}</tbody></table></div>`;

  const lost = lg.lineup_lost;
  app.innerHTML = `
  <div class="page-head"><div><h1>Bench & lineups</h1><p><b>Coach rating</b> = points you started ÷ points from your best possible lineup that week (same roster, legal slots). <b>Lineup-lost games</b> = losses your optimal lineup would have won.</p></div></div>
  ${tiles([
    { lab: "League coach rating", val: pct0(lg.trend.reduce((s, t) => s + t.coach, 0) / lg.trend.length), det: "average, all seasons" },
    { lab: "Best coach", val: esc(sorted[0].name), det: pct0(sorted[0].coach) },
    { lab: "Worst coach", val: esc(sorted.filter((c) => c.seasons > 1).at(-1).name), det: pct0(sorted.filter((c) => c.seasons > 1).at(-1).coach) },
    { lab: "Games thrown", val: lost.length, det: "losses the optimal lineup would have won" },
    { lab: "Most games thrown", val: esc([...C].sort((a, b) => b.lineup_lost - a.lineup_lost)[0].name), det: `${[...C].sort((a, b) => b.lineup_lost - a.lineup_lost)[0].lineup_lost} games` },
  ])}
  <div class="grid g2">
    ${card("Coach rating", `<div id="coach" class="chart"></div>`, "Career, regular season.")}
    ${card("Coach rating by season", coachGrid, "% of optimal points started.")}
  </div>
  ${card("Lineup report card", table([
    { k: "name", label: "Manager", fmt: (r) => mlink(r.key), asc: true },
    { k: "coach", label: "Coach", n: 1, fmt: (r) => pct0(r.coach) },
    { k: "plob_pg", label: "Left on bench/G", n: 1, asc: true, fmt: (r) => f1(r.plob_pg), title: "Optimal minus actual, per game" },
    { k: "bench_pg", label: "Bench pts/G", n: 1, fmt: (r) => f1(r.bench_pg) },
    { k: "lineup_lost", label: "Games thrown", n: 1, asc: true },
    { k: "lineup_saved", label: "Saved by opp", n: 1, title: "Wins where the opponent's optimal lineup would have beaten you" },
    { k: "perfect", label: "Perfect weeks", n: 1 },
    { k: "gut_pct", label: "Gut calls", n: 1, fmt: (r) => (r.gut_n ? `${pct0(r.gut_pct)} <span class="muted small">of ${r.gut_n}</span>` : "–"), title: "Started someone ESPN projected lower than a bench option: how often the gut was right" },
    { k: "proj_diff_pw", label: "vs ESPN proj/wk", n: 1, fmt: (r) => sgn(r.proj_diff_pw), title: "Starters' actual minus projected points, per week" },
  ], C, { sort: "coach" }))}
  ${card("Games thrown", `<p class="sub">Click a game to replay both lineups vs optimal.</p><div class="games">${lost.slice(0, 24).map((b) => `<div class="game" data-box="${b.y}|${b.w}|${b.key}|${b.opp}|replay"><div class="muted small">${b.y} week ${b.w}</div><div class="r">${mlink(b.key)} <span>${f1(b.score)} <span class="muted">(opt ${f1(b.opt)})</span></span></div><div class="r win">${mlink(b.opp)} <span>${f1(b.opp_score)}</span></div><div class="small muted">Benched ${b.in.slice(0, 2).map((p) => `${esc(p[0])} (${f1(p[2])})`).join(", ")}</div></div>`).join("")}</div><div id="replay" style="margin-top:14px"></div>`, "", "")}
  <div class="grid g2">
    ${card("Where the points were left", `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${POS.map((p) => `<th>${p}</th>`).join("")}</tr></thead><tbody>${posRows.filter((r) => S.career[r.key].seasons > 1).map((r) => `<tr><th class="row">${mlink(r.key)}</th>${POS.map((p) => {
      const v = r[p] / r.gp; const bg = divColor(-v / maxPos);
      return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" title="${f1(r[p])} total points lost at ${p}">${f1(v)}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div>`, "Points per game lost to benching at each position (bench player who should have started, minus the starter he'd replace). Red = worst.")}
    ${card("Worst benchings ever", table([
      { k: "gap", label: "Left", n: 1, fmt: (r) => `<b>${f1(r.gap)}</b>` },
      { k: "key", label: "Manager", fmt: (r) => `${mlink(r.key)} ${r.flipped ? '<span class="badge l">cost the game</span>' : ""}`, val: (r) => N(r.key) },
      { k: "y", label: "When", fmt: (r) => wk(r.y, r.w), val: (r) => r.y * 100 + r.w },
      { k: "in", label: "Sat", fmt: (r) => r.in.slice(0, 2).map((p) => `${esc(p[0])} ${f1(p[2])}`).join(", "), cls: "small", nosort: 1 },
    ], lg.worst_benchings, { sort: "gap", limit: 12 }))}
  </div>`;

  chart("coach", {
    grid: grid({ right: 40 }),
    tooltip: tip({ trigger: "item", formatter: (p) => `${esc(p.name)}: ${pct0(p.value)} of optimal` }),
    xAxis: axis({ type: "value", min: 0.7, max: 0.95, axisLabel: { formatter: (v) => pct0(v), color: css("--text-2") } }),
    yAxis: axis({ type: "category", data: sorted.map((c) => c.name).reverse(), splitLine: { show: false } }),
    series: [{ type: "bar", barMaxWidth: 16, data: sorted.map((c) => ({ value: c.coach, itemStyle: { color: focusColor(c.key) || css("--s2"), borderRadius: [0, 4, 4, 0] } })).reverse(),
      label: { show: true, position: "right", formatter: (p) => pct0(p.value), color: css("--text-2"), fontSize: 11 } }],
  });
}

// ================================================================= DRAFT
export async function draft(app) {
  const lg = L();
  const D = await load("draft");
  const P = D.players;
  const pn = (pid) => P[pid]?.name ?? pid;
  const y = +(new URLSearchParams(location.hash.split("?")[1] || "").get("y") || lg.years.at(-1));
  const picks = D.picks.filter((p) => p.y === y);
  const slots = picks.filter((p) => p.rd === 1).sort((a, b) => a.pk - b.pk).map((p) => p.key);
  const rounds = Math.max(...picks.map((p) => p.rd));
  const vmax = 120;
  const board = `<div class="draftboard" style="grid-template-columns:34px repeat(${slots.length},minmax(84px,1fr))"><div></div>${slots.map((k) => `<div class="h">${mlink(k)}</div>`).join("")}${Array.from({ length: rounds }, (_, i) => i + 1).map((r) => `<div class="h">R${r}</div>${slots.map((k) => {
    const p = picks.find((x) => x.rd === r && x.key === k);
    if (!p) return "<div></div>";
    const bg = divColor(p.val / vmax);
    return `<a class="c" href="#/player/${p.pid}" style="background:${bg};color:${inkOn(bg)}" title="${esc(pn(p.pid))} (${p.pos}) · pick ${p.ov}\n${f0(p.pts)} pts, ${p.pos}${p.pos_finish} finish (drafted ${p.pos}${p.pos_rank})\nvalue vs slot: ${sgn(p.val, 0)}"><b>${esc(pn(p.pid))}</b>${p.pos} · ${f0(p.pts)}</a>`;
  }).join("")}`).join("")}</div>
  <div class="legend-scale">bust <span class="bar" style="background:linear-gradient(90deg,${divColor(-1)},${divColor(0)},${divColor(1)})"></span> steal · value = points above replacement minus what that pick slot usually returns</div>`;

  const grades = `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${lg.years.map((yy) => `<th><a href="#/draft?y=${yy}">${yy}</a></th>`).join("")}<th>Total</th></tr></thead><tbody>${lg.managers.map((m) => `<tr><th class="row">${mlink(m.key)}</th>${lg.years.map((yy) => {
    const r = lg.seasons.find((s) => s.y === yy && s.key === m.key);
    if (!r) return "<td></td>";
    const bg = divColor(r.draft_z / 1.8);
    return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" title="${sgn(r.draft_val, 0)} value vs slot · draft slot ${r.draft_slot}">${r.draft_grade}</td>`;
  }).join("")}<td class="n">${sgn(S.career[m.key].draft_val, 0)}</td></tr>`).join("")}</tbody></table></div>`;

  const byRound = Array.from({ length: rounds }, (_, i) => {
    const ps = D.picks.filter((p) => p.rd === i + 1);
    return { rd: i + 1, hit: ps.filter((p) => p.hit).length / ps.length, pos: Object.fromEntries(POS.map((x) => [x, ps.filter((p) => p.pos === x).length])) };
  });
  const strat = lg.managers.filter((m) => S.career[m.key].seasons > 1).map((m) => {
    const ps = D.picks.filter((p) => p.key === m.key && p.rd <= 5);
    return { key: m.key, n: ps.length, ...Object.fromEntries(POS.map((x) => [x, ps.filter((p) => p.pos === x).length / ps.length])) };
  });
  const pickCols = [
    { k: "player", label: "Player", fmt: (p) => `${plink(p.pid, pn(p.pid))} <span class="muted small">${p.pos}</span>`, val: (p) => pn(p.pid), asc: true },
    { k: "key", label: "Drafted by", fmt: (p) => mlink(p.key), val: (p) => N(p.key) },
    { k: "y", label: "Year", fmt: (p) => `<a href="#/draft?y=${p.y}">${p.y}</a>` },
    { k: "ov", label: "Pick", n: 1, fmt: (p) => `${p.rd}.${String(p.pk).padStart(2, "0")}`, asc: true },
    { k: "pts", label: "Pts", n: 1, fmt: (p) => f0(p.pts) },
    { k: "pos_finish", label: "Finish", n: 1, fmt: (p) => `${p.pos}${p.pos_finish}`, asc: true },
    { k: "val", label: "Value", n: 1, fmt: (p) => sgn(p.val, 0) },
  ];
  const slotFinish = lg.seasons.filter((r) => r.draft_slot).map((r) => [r.draft_slot, r.finish, r]);
  const corr = (() => { const xs = slotFinish.map((x) => x[0]), ys = slotFinish.map((x) => x[1]); const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length; let sxy = 0, sxx = 0, syy = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; }); return sxy / Math.sqrt(sxx * syy); })();

  app.innerHTML = `
  <div class="page-head"><div><h1>Draft hits & misses</h1><p>Each pick is judged against <b>replacement level</b> at its position, then against what that <b>pick slot</b> has historically returned across all ${lg.years.length} drafts. Positive = beat the slot. Season points count the whole NFL season, whoever rostered him.</p></div></div>
  ${card(`${y} draft board`, `<p class="sub">${lg.years.map((yy) => `<a class="chip ${yy === y ? "on" : ""}" href="#/draft?y=${yy}">${yy}</a>`).join(" ")}</p>${board}`)}
  ${card("Draft grades", grades, "Letter grade = this draft's total value vs the league that year. Click a year to see its board.")}
  ${card("Every pick ever", `${focusBar()}<div id="dscatter" class="chart tall"></div>`, "Points above replacement by overall pick. The line is what each slot usually returns.")}
  <div class="grid g2">
    ${card("All-time steals", table(pickCols, [...D.picks].sort((a, b) => b.val - a.val).slice(0, 40), { sort: "val", limit: 12 }))}
    ${card("All-time busts", table(pickCols, [...D.picks].sort((a, b) => a.val - b.val).slice(0, 40), { sort: "val", dir: 1, limit: 12 }))}
    ${card("First-round shame wall", table(pickCols, D.picks.filter((p) => p.rd === 1 && p.par <= 0), { sort: "val", dir: 1, limit: 12 }), "First-rounders who finished at or below replacement level: a waiver guy would have done the same.", "shame")}
    ${card("Late-round lottery tickets", table(pickCols, D.picks.filter((p) => p.rd >= 10), { sort: "val", limit: 12 }), "Best picks from round 10 on.")}
    ${card("Hit rate by round", `<div id="hits" class="chart short"></div>`, "Share of picks that finished as a starter at their position (QB1–10, RB/WR1–25, TE1–10…).")}
    ${card("Who gets drafted when", `<div id="posrd" class="chart short"></div>`, "Picks per round by position, all drafts.")}
    ${card("Early-round strategy (rounds 1–5)", `<div id="strat" class="chart"></div>`, "Share of each manager's first five picks by position.")}
    ${card("Does draft slot matter?", `<div id="slot" class="chart"></div>`, `Draft slot vs final finish. Correlation r = ${f2(corr)} ${Math.abs(corr) < 0.2 ? "(basically nothing)" : ""}.`)}
  </div>`;

  const focus = getFocus();
  const exp = Object.entries(D.expected).map(([ov, v]) => [+ov, v]);
  chart("dscatter", {
    grid: grid({ top: 30 }),
    tooltip: tip({ trigger: "item", formatter: (x) => { const p = x.data.p; return p ? `<b>${esc(pn(p.pid))}</b> ${p.pos} · ${esc(N(p.key))} ${p.y}<br>Pick ${p.ov} · ${f0(p.pts)} pts · ${p.pos}${p.pos_finish}<br>Value ${sgn(p.val, 0)}` : `Expected at pick ${x.value[0]}: ${f0(x.value[1])}`; } }),
    xAxis: axis({ type: "value", name: "overall pick", nameLocation: "middle", nameGap: 26, min: 1, max: D.picks.reduce((m, p) => Math.max(m, p.ov), 0) }),
    yAxis: axis({ type: "value", name: "points above replacement" }),
    series: [
      { type: "scatter", symbolSize: 6, data: D.picks.filter((p) => !focus.includes(p.key)).map((p) => ({ value: [p.ov, p.par], p })), itemStyle: { color: css("--mark"), opacity: 0.7 }, large: false },
      ...focus.map((k) => ({ type: "scatter", symbolSize: 9, z: 10, data: D.picks.filter((p) => p.key === k).map((p) => ({ value: [p.ov, p.par], p })), itemStyle: { color: focusColor(k), borderColor: css("--surface"), borderWidth: 1.5 } })),
      { type: "line", data: exp, symbol: "none", smooth: true, lineStyle: { color: css("--text"), width: 2 }, z: 12 },
    ],
  });
  chart("hits", {
    grid: grid(),
    tooltip: tip({ trigger: "item", formatter: (x) => `Round ${x.name}: ${pct0(x.value)} hit` }),
    xAxis: axis({ type: "category", data: byRound.map((r) => r.rd), splitLine: { show: false } }),
    yAxis: axis({ type: "value", max: 1, axisLabel: { formatter: (v) => pct0(v), color: css("--text-2") } }),
    series: [{ type: "bar", barMaxWidth: 22, data: byRound.map((r) => r.hit), itemStyle: { color: css("--s2"), borderRadius: [4, 4, 0, 0] } }],
  });
  chart("posrd", {
    grid: grid({ top: 34 }),
    legend: { top: 0, textStyle: { color: css("--text-2") }, itemWidth: 10, itemHeight: 10 },
    tooltip: tip({ trigger: "axis" }),
    xAxis: axis({ type: "category", data: byRound.map((r) => r.rd), splitLine: { show: false } }),
    yAxis: axis({ type: "value" }),
    series: POS.map((p) => ({ name: p, type: "bar", stack: "a", barMaxWidth: 26, data: byRound.map((r) => r.pos[p]), itemStyle: { color: posColor(p), borderColor: css("--surface"), borderWidth: 1 } })),
  });
  chart("strat", {
    grid: grid({ top: 34 }),
    legend: { top: 0, textStyle: { color: css("--text-2") }, itemWidth: 10, itemHeight: 10 },
    tooltip: tip({ trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => pct0(v) }),
    xAxis: axis({ type: "value", max: 1, axisLabel: { formatter: (v) => pct0(v), color: css("--text-2") } }),
    yAxis: axis({ type: "category", data: strat.map((s) => N(s.key)), splitLine: { show: false } }),
    series: POS.filter((p) => strat.some((s) => s[p] > 0)).map((p) => ({ name: p, type: "bar", stack: "a", barMaxWidth: 18, data: strat.map((s) => s[p]), itemStyle: { color: posColor(p), borderColor: css("--surface"), borderWidth: 1 } })),
  });
  chart("slot", {
    grid: grid({ top: 20 }),
    tooltip: tip({ trigger: "item", formatter: (x) => { const r = x.data.r; return `${esc(N(r.key))} ${r.y}<br>Slot ${r.draft_slot} → finished ${ord(r.finish)}`; } }),
    xAxis: axis({ type: "value", name: "draft slot", nameLocation: "middle", nameGap: 26, min: 0, max: 11, interval: 1, axisLabel: { formatter: (v) => (v >= 1 && v <= 10 ? v : ""), color: css("--text-2") } }),
    yAxis: axis({ type: "value", inverse: true, min: 0, max: 11, interval: 1, name: "finish", axisLabel: { formatter: (v) => (v >= 1 && v <= 10 ? ord(v) : ""), color: css("--text-2") } }),
    series: [{ type: "scatter", symbolSize: 11, data: slotFinish.map(([x, yv, r]) => ({ value: [x + (Math.random() - 0.5) * 0.3, yv], r, itemStyle: { color: focusColor(r.key) || css("--mark-2"), borderColor: css("--surface"), borderWidth: 2 } })) }],
  });
}

// ================================================================= WAIVERS
export async function waivers(app) {
  const lg = L();
  const M = await load("moves");
  const pn = (pid) => M.players[pid]?.name ?? pid;
  const pp = (pid) => M.players[pid]?.pos ?? "";
  const wm = M.waiver_mgr.map((r) => ({ ...r, per_season: r.adds / r.seasons }));
  const best = [...wm].filter((r) => r.seasons > 1).sort((a, b) => b.pts / b.seasons - a.pts / a.seasons)[0];
  const activity = lg.seasons.map((r) => [r.adds, r.finish, r]);
  app.innerHTML = `
  <div class="page-head"><div><h1>Waiver wire</h1><p>A pickup's value is the points he scored <b>in your starting lineup</b> after you added him, until you dropped or traded him (regular season + playoffs). Bench points don't count: a gem you never started was just a hoard.</p></div></div>
  ${tiles([
    { lab: "Total pickups", val: f0(lg.seasons.reduce((s, r) => s + r.adds, 0)), det: `${lg.years[0]}–${lg.years.at(-1)}` },
    { lab: "Best waiver wizard", val: esc(N(best.key)), det: `${f0(best.pts / best.seasons)} starter pts per season` },
    { lab: "Best pickup ever", val: esc(pn(M.top_adds[0].pid)), det: `${f0(M.top_adds[0].pts)} pts for ${esc(N(M.top_adds[0].key))}, ${M.top_adds[0].y}` },
    { lab: "Biggest regret", val: esc(pn(M.drops[0].pid)), det: `dropped by ${esc(N(M.drops[0].key))}, ${f0(M.drops[0].after)} pts elsewhere` },
  ])}
  <div class="grid g2">
    ${card("Volume vs value", `<div id="wbub" class="chart"></div>`, "Pickups per season vs starter points per pickup.")}
    ${card("Waiver report card", table([
      { k: "key", label: "Manager", fmt: (r) => mlink(r.key), val: (r) => N(r.key), asc: true },
      { k: "adds", label: "Adds", n: 1 },
      { k: "per_season", label: "/season", n: 1, fmt: (r) => f1(r.per_season) },
      { k: "pts", label: "Starter pts", n: 1, fmt: (r) => f0(r.pts) },
      { k: "per_add", label: "Pts/add", n: 1, fmt: (r) => f1(r.per_add) },
      { k: "hit_rate", label: "Hit rate", n: 1, fmt: (r) => pct0(r.hit_rate), title: "Share of pickups started 3+ times" },
      { k: "regret", label: "Drop regret", n: 1, fmt: (r) => f0(r.regret), title: "Starter points dropped players later scored for other managers" },
    ], wm, { sort: "pts" }))}
  </div>
  ${card("Best pickups ever", table([
    { k: "pts", label: "Pts", n: 1, fmt: (r) => `<b>${f1(r.pts)}</b>` },
    { k: "pid", label: "Player", fmt: (r) => `${plink(r.pid, pn(r.pid))} <span class="muted small">${pp(r.pid)}</span>`, val: (r) => pn(r.pid) },
    { k: "key", label: "Picked up by", fmt: (r) => mlink(r.key), val: (r) => N(r.key) },
    { k: "y", label: "When", fmt: (r) => `${ylink(r.y)} wk ${r.w}`, val: (r) => r.y * 100 + r.w },
    { k: "type", label: "How", fmt: (r) => (r.type === "WAIVER" ? "waivers" : "free agent") },
    { k: "starts", label: "Starts", n: 1 },
    { k: "dropped_by", label: "Dropped by", fmt: (r) => (r.dropped_by ? mlink(r.dropped_by) : "–"), val: (r) => N(r.dropped_by) },
  ], M.top_adds, { sort: "pts", limit: 15 }))}
  <div class="grid g2">
    ${card("The one that got away", table([
      { k: "after", label: "Pts after", n: 1, fmt: (r) => `<b>${f0(r.after)}</b>` },
      { k: "pid", label: "Player", fmt: (r) => plink(r.pid, pn(r.pid)), val: (r) => pn(r.pid) },
      { k: "key", label: "Dropped by", fmt: (r) => mlink(r.key), val: (r) => N(r.key) },
      { k: "y", label: "When", fmt: (r) => `${ylink(r.y)} wk ${r.w}`, val: (r) => r.y * 100 + r.w },
      { k: "to", label: "Who benefited", fmt: (r) => `${mlink(r.to)} <span class="muted small">${f0(r.to_pts)}</span>`, val: (r) => N(r.to) },
    ], M.drops, { sort: "after", limit: 12 }), "Starter points a dropped player scored for other managers that season.", "shame")}
    ${card("When do good pickups happen?", `<div id="timing" class="chart"></div>`, "Average starter points per pickup, by NFL week added.")}
    ${card("Does tinkering help?", `${focusBar()}<div id="act" class="chart"></div>`, "Pickups in a season vs final finish.")}
    ${card("Streamers", table([
      { k: "key", label: "Manager", fmt: (r) => mlink(r.key), val: (r) => N(r.key) },
      { k: "n", label: "K/DST adds", n: 1 },
      { k: "pts", label: "Starter pts", n: 1, fmt: (r) => f0(r.pts) },
      { k: "per", label: "Pts/add", n: 1, val: (r) => (r.n ? r.pts / r.n : 0), fmt: (r) => (r.n ? f1(r.pts / r.n) : "–") },
    ], M.streamers.filter((r) => r.n > 0), { sort: "n" }), "Kicker and defense streaming.")}
  </div>`;

  chart("wbub", {
    grid: grid({ top: 20, right: 30 }),
    tooltip: tip({ trigger: "item", formatter: (x) => { const r = x.data.r; return `<b>${esc(N(r.key))}</b><br>${f1(r.per_season)} adds/season<br>${f1(r.per_add)} starter pts per add<br>${f0(r.pts)} total`; } }),
    xAxis: axis({ type: "value", name: "adds per season", nameLocation: "middle", nameGap: 26, scale: true }),
    yAxis: axis({ type: "value", name: "pts per add", scale: true }),
    series: [{ type: "scatter", data: wm.filter((r) => r.seasons > 1).map((r) => ({ value: [r.per_season, r.per_add], r, symbolSize: 8 + Math.sqrt(r.pts) / 3, itemStyle: { color: focusColor(r.key) || css("--s2"), opacity: 0.85, borderColor: css("--surface"), borderWidth: 2 }, label: { show: true, formatter: N(r.key), position: "right", color: css("--text"), fontSize: 11 } })) }],
  });
  chart("timing", {
    grid: grid(),
    tooltip: tip({ trigger: "item", formatter: (x) => { const r = M.add_timing[x.dataIndex]; return `Week ${r.w}: ${r.n} adds, ${f1(r.avg)} pts each`; } }),
    xAxis: axis({ type: "category", data: M.add_timing.map((r) => r.w), name: "week", splitLine: { show: false } }),
    yAxis: axis({ type: "value" }),
    series: [{ type: "bar", barMaxWidth: 20, data: M.add_timing.map((r) => r.avg), itemStyle: { color: css("--s2"), borderRadius: [4, 4, 0, 0] } }],
  });
  chart("act", {
    grid: grid({ top: 20 }),
    tooltip: tip({ trigger: "item", formatter: (x) => { const r = x.data.r; return `${esc(N(r.key))} ${r.y}: ${r.adds} adds → ${ord(r.finish)}`; } }),
    xAxis: axis({ type: "value", name: "pickups", nameLocation: "middle", nameGap: 26 }),
    yAxis: axis({ type: "value", inverse: true, min: 1, max: 10, interval: 1, name: "finish" }),
    series: [{ type: "scatter", symbolSize: 10, data: activity.map(([x, yv, r]) => ({ value: [x, yv], r, itemStyle: { color: focusColor(r.key) || css("--mark-2"), borderColor: css("--surface"), borderWidth: 2 } })) }],
  });
}

// ================================================================= TRADES
export async function trades(app) {
  const lg = L();
  const M = await load("moves");
  const pn = (pid) => M.players[pid]?.name ?? pid;
  const T = M.trades;
  const net = lg.career.filter((c) => c.trades > 0).sort((a, b) => b.trade_net - a.trade_net);
  const keys = lg.managers.filter((m) => S.career[m.key].trades > 0).map((m) => m.key);
  const pair = {};
  T.forEach((t) => { const k = [t.a, t.b].sort().join("|"); pair[k] = (pair[k] || 0) + 1; });
  const maxPair = Math.max(...Object.values(pair));
  const side = (k, got, pts) => `${mlink(k)} got ${got.length ? got.map((x) => `${plink(x.pid, pn(x.pid))} <span class="muted small">${f0(x.pts)}</span>`).join(", ") : `<span class="muted">nothing on record</span>`} <span class="muted">→ ${f0(pts)}</span>`;
  const fleece = [...T].sort((a, b) => b.margin - a.margin)[0];
  app.innerHTML = `
  <div class="page-head"><div><h1>Trades</h1><p>Each side is credited with the <b>starter points</b> the players they received scored for them after the trade, for the rest of that season (including playoffs). Bench points don't count.</p><p class="muted small">ESPN only shares trade details with the teams involved, so trades marked <span class="badge" title="Reconstructed from weekly rosters">≈</span> were rebuilt from week-to-week rosters. They're close, but a player flipped and flipped back within one week won't show, and the occasional return piece is missing.</p></div></div>
  ${tiles([
    { lab: "Trades", val: T.length, det: `${lg.years[0]}–${lg.years.at(-1)}` },
    { lab: "Busiest trader", val: esc([...lg.career].sort((a, b) => b.trades - a.trades)[0].name), det: `${[...lg.career].sort((a, b) => b.trades - a.trades)[0].trades} trades` },
    { lab: "Best trader", val: esc(net[0].name), det: `${sgn(net[0].trade_net, 0)} net pts` },
    { lab: "Worst trader", val: esc(net.at(-1).name), det: `${sgn(net.at(-1).trade_net, 0)} net pts` },
    { lab: "Biggest fleece", val: `${f0(fleece.margin)} pts`, det: `${esc(N(fleece.winner))} over ${esc(N(fleece.winner === fleece.a ? fleece.b : fleece.a))}, ${fleece.y}` },
  ])}
  <div class="grid g2">
    ${card("Net trade points", `<div id="tnet" class="chart"></div>`, "Points received minus points given up, all trades.")}
    ${card("Trade partners", `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${keys.map((k) => `<th>${esc(N(k))}</th>`).join("")}</tr></thead><tbody>${keys.map((a) => `<tr><th class="row">${mlink(a)}</th>${keys.map((b) => {
      if (a === b) return `<td class="self"></td>`;
      const n = pair[[a, b].sort().join("|")] || 0;
      if (!n) return "<td></td>";
      const bg = seqColor(n / maxPair);
      return `<td class="cell" style="background:${bg};color:${inkOn(bg)}" onclick="location.hash='#/rivalry/${a}/${b}'">${n}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div>`, "Number of trades between each pair.")}
  </div>
  ${card("Trade ledger", table([
    { k: "y", label: "When", fmt: (t) => `${ylink(t.y)} wk ${t.w}${t.inferred ? ` <span class="badge" title="Reconstructed from weekly rosters">≈</span>` : ""}`, val: (t) => t.y * 100 + t.w },
    { k: "a", label: "Side A", fmt: (t) => side(t.a, t.a_got, t.a_pts), cls: "wrap", nosort: 1 },
    { k: "b", label: "Side B", fmt: (t) => side(t.b, t.b_got, t.b_pts), cls: "wrap", nosort: 1 },
    { k: "margin", label: "Verdict", n: 1, fmt: (t) => (t.partial ? `<span class="muted">incomplete</span>` : t.winner ? `${mlink(t.winner)} by ${f0(t.margin)}` : "even") },
  ], T, { sort: "y", limit: 25 }))}`;
  chart("tnet", {
    grid: grid({ right: 50 }),
    tooltip: tip({ trigger: "item", formatter: (x) => `${esc(x.name)}: ${sgn(x.value, 0)} pts` }),
    xAxis: axis({ type: "value" }),
    yAxis: axis({ type: "category", data: net.map((c) => c.name).reverse(), splitLine: { show: false } }),
    series: [{ type: "bar", barMaxWidth: 16, data: net.map((c) => ({ value: c.trade_net, itemStyle: { color: c.trade_net >= 0 ? css("--div-pos") : css("--div-neg"), borderRadius: c.trade_net >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })).reverse(),
      label: { show: true, position: "right", formatter: (p) => sgn(p.value, 0), color: css("--text-2"), fontSize: 11 } }],
  });
}
