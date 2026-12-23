import {
  S, load, esc, f0, f1, f2, pct, pct0, sgn, rec, ord, N, mlink, plink, ylink, wk, teamName, note,
  css, divColor, seqColor, inkOn, focusBar, focusColor, mgrStyle, getFocus, table, chart, tip, axis, grid,
  tiles, card, posColor, POS,
} from "../core.js";
import { boxScore } from "./skill.js";

const L = () => S.L;

// ================================================================= SEASONS INDEX
export async function seasons(app) {
  const lg = L();
  const T = lg.trend;
  app.innerHTML = `
  <div class="page-head"><div><h1>Seasons</h1><p>Every year of ${esc(lg.name)}, and how the league has changed.</p></div></div>
  <div class="awards">${[...lg.years].reverse().map((y) => {
    const a = lg.awards[y];
    return `<a class="award glory" href="#/season/${y}"><div class="t">${y}</div><div class="who">🏆 ${esc(N(a.champion))}</div><div class="d">${esc(teamName(a.champion, y))}</div><div class="d">🥈 ${esc(N(a.runner_up))} · 🚽 ${esc(N(a.sacko))}</div><div class="d">High score ${f1(a.high.score)} (${esc(N(a.high.key))})</div></a>`;
  }).join("")}</div>
  <div class="grid g2" style="margin-top:16px">
    ${card("Scoring by season", `<div id="tr1" class="chart"></div>`, "Average weekly score, with the season high and low. Season lengths differ (13–15 regular-season weeks), so these are per-game.")}
    ${card("Where the points come from", `<div id="tr2" class="chart"></div>`, "Share of starting-lineup points by position.")}
    ${card("Activity", `<div id="tr3" class="chart"></div>`, "Pickups and trades per season.")}
    ${card("Parity", `<div id="tr4" class="chart"></div>`, "Spread (standard deviation) of win% across teams. Lower = more parity.")}
  </div>`;
  const xs = T.map((t) => String(t.y));
  chart("tr1", {
    grid: grid({ top: 30 }), tooltip: tip({ trigger: "axis" }),
    legend: { top: 0, textStyle: { color: css("--text-2") } },
    xAxis: axis({ type: "category", data: xs, splitLine: { show: false } }), yAxis: axis({ type: "value", scale: true }),
    series: [
      { name: "high", type: "line", data: T.map((t) => t.max), lineStyle: { color: css("--mark-2"), width: 1.5 }, itemStyle: { color: css("--mark-2") }, symbolSize: 6 },
      { name: "average", type: "line", data: T.map((t) => t.avg), lineStyle: { color: css("--accent"), width: 2.5 }, itemStyle: { color: css("--accent") }, symbolSize: 8, label: { show: true, formatter: (p) => f1(p.value), color: css("--text"), position: "top" } },
      { name: "low", type: "line", data: T.map((t) => t.min), lineStyle: { color: css("--mark-2"), width: 1.5 }, itemStyle: { color: css("--mark-2") }, symbolSize: 6 },
    ],
  });
  chart("tr2", {
    grid: grid({ top: 34 }), tooltip: tip({ trigger: "axis", valueFormatter: (v) => `${f1(v)}%` }),
    legend: { top: 0, textStyle: { color: css("--text-2") }, itemWidth: 10, itemHeight: 10 },
    xAxis: axis({ type: "category", data: xs, splitLine: { show: false } }), yAxis: axis({ type: "value", max: 100 }),
    series: POS.map((p) => ({ name: p, type: "bar", stack: "a", barMaxWidth: 36, data: T.map((t) => t.pos_share[p] || 0), itemStyle: { color: posColor(p), borderColor: css("--surface"), borderWidth: 1 } })),
  });
  chart("tr3", {
    grid: grid({ top: 30 }), tooltip: tip({ trigger: "axis" }), legend: { top: 0, textStyle: { color: css("--text-2") } },
    xAxis: axis({ type: "category", data: xs, splitLine: { show: false } }), yAxis: axis({ type: "value" }),
    series: [
      { name: "pickups", type: "bar", barMaxWidth: 22, data: T.map((t) => t.adds), itemStyle: { color: css("--s2"), borderRadius: [4, 4, 0, 0] } },
      { name: "trades", type: "bar", barMaxWidth: 22, data: T.map((t) => t.trades), itemStyle: { color: css("--s1"), borderRadius: [4, 4, 0, 0] } },
    ],
  });
  chart("tr4", {
    grid: grid(), tooltip: tip({ trigger: "axis", valueFormatter: (v) => f2(v) }),
    xAxis: axis({ type: "category", data: xs, splitLine: { show: false } }), yAxis: axis({ type: "value", min: 0 }),
    series: [{ type: "line", data: T.map((t) => t.parity), lineStyle: { color: css("--s3"), width: 2.5 }, itemStyle: { color: css("--s3") }, symbolSize: 8 }],
  });
}

// ================================================================= SEASON
export async function season(app, yStr, wStr) {
  const lg = L();
  const y = +yStr;
  const s = await load(`seasons/${y}`);
  const a = s.awards;
  const P = s.players;
  const pn = (pid) => P[pid]?.name ?? pid;
  const rows = s.rows;
  const keys = [...rows].sort((x, z) => x.finish - z.finish).map((r) => r.key);
  const regWeeks = [...new Set(s.games.filter((g) => g.k === "reg").map((g) => g.w))].sort((x, z) => x - z);
  const allWeeks = [...new Set(Object.values(s.weeks).flat().map((r) => r.w))].sort((x, z) => x - z);
  const gameWeeks = [...new Set(s.games.map((g) => g.w))].sort((x, z) => x - z);
  const selW = wStr ? +wStr : regWeeks.at(-1);
  const scores = Object.values(s.weeks).flat().filter((r) => r.kind === "reg").map((r) => r.s);
  const lo = Math.min(...scores), hi = Math.max(...scores);
  const yi = lg.years.indexOf(y);

  const award = (t, who, d, cls = "") => `<div class="award ${cls}"><div class="t">${t}</div><div class="who">${who}</div><div class="d">${d}</div></div>`;
  const awards = [
    award("Champion", mlink(a.champion), `${esc(teamName(a.champion, y))}${note(a.champion, y) ? ` (${esc(note(a.champion, y))})` : ""}`, "glory"),
    award("Runner-up", mlink(a.runner_up), esc(teamName(a.runner_up, y))),
    award("#1 seed", mlink(a.top_seed), `${rec(rows.find((r) => r.key === a.top_seed).w, rows.find((r) => r.key === a.top_seed).l)}`),
    award("Most points", mlink(a.most_pf), `${f0(rows.find((r) => r.key === a.most_pf).pf)} PF`),
    award("MVP", plink(a.mvp.pid, a.mvp.player), `${f0(a.mvp.pts)} starter pts for ${mlink(a.mvp.key)}`),
    a.gem && award("Waiver gem", plink(a.gem.pid, a.gem.player), `${f0(a.gem.pts)} pts for ${mlink(a.gem.key)} (added wk ${a.gem.w})`),
    award("Draft steal", plink(a.steal.pid, a.steal.player), `${mlink(a.steal.key)}, pick ${a.steal.rd}.${a.steal.pk}: ${sgn(a.steal.val, 0)} vs slot`),
    award("Bust of the year", plink(a.bust.pid, a.bust.player), `${mlink(a.bust.key)}, round ${a.bust.rd}: ${f0(a.bust.pts)} pts`, "shame"),
    a.regret && award("Worst drop", plink(a.regret.pid, a.regret.player), `${mlink(a.regret.key)} dropped him wk ${a.regret.w}; ${f0(a.regret.pts)} pts elsewhere (mostly ${mlink(a.regret.to)})`, "shame"),
    a.fleece && award("Fleece of the year", a.fleece.winner ? mlink(a.fleece.winner) : "even", `won a trade with ${mlink(a.fleece.winner === a.fleece.a ? a.fleece.b : a.fleece.a)} by ${f0(a.fleece.margin)} pts`),
    award("High score", `${f1(a.high.score)}`, `${mlink(a.high.key)}, week ${a.high.w}`),
    award("Low score", `${f1(a.low.score)}`, `${mlink(a.low.key)}, week ${a.low.w}`, "shame"),
    award("Best coach", mlink(a.coach), `${pct0(rows.find((r) => r.key === a.coach).coach)} of optimal`),
    award("Bench warmer", mlink(a.bench_king), `${f0(rows.find((r) => r.key === a.bench_king).plob)} pts left on the bench`, "shame"),
    award("Luckiest", mlink(a.lucky), `${sgn(rows.find((r) => r.key === a.lucky).luck)} wins vs all-play`),
    award("Most robbed", mlink(a.unlucky), `${sgn(rows.find((r) => r.key === a.unlucky).luck)} wins vs all-play`),
    award("Tinkerer", mlink(a.tinkerer), `${rows.find((r) => r.key === a.tinkerer).adds} pickups`),
    award("Set it & forget it", mlink(a.lazy), `${rows.find((r) => r.key === a.lazy).adds} pickups`),
    award("Last place", mlink(a.sacko), esc(teamName(a.sacko, y)), "shame"),
  ].filter(Boolean).join("");

  // bracket
  const po = s.games.filter((g) => g.k !== "reg");
  const periods = [...new Set(po.map((g) => g.p))].sort((x, z) => x - z);
  const roundName = (i, n) => (i === n - 1 ? "Final" : i === n - 2 ? "Semifinals" : `Round ${i + 1}`);
  const gameCard = (g) => {
    const aw = g.sa > g.sb;
    return `<div class="game" data-box="${y}|${g.w}|${g.a}|${g.b}|sbox"><div class="muted small">${g.k === "reg" ? "&nbsp;" : g.tier === "WINNERS_BRACKET" ? "playoffs" : g.tier === "WINNERS_CONSOLATION_LADDER" ? "3rd place" : "consolation"}${g.nw > 1 ? " · 2-week matchup" : ""}</div><div class="r ${aw ? "win" : ""}">${mlink(g.a)}<span>${f1(g.sa)}</span></div><div class="r ${!aw ? "win" : ""}">${mlink(g.b)}<span>${f1(g.sb)}</span></div></div>`;
  };
  const bracket = `<div class="grid" style="grid-template-columns:repeat(${periods.length},minmax(0,1fr))">${periods.map((p, i) => `<div><h3>${roundName(i, periods.length)}</h3>${po.filter((g) => g.p === p && g.tier === "WINNERS_BRACKET").map(gameCard).join("")}<details style="margin-top:8px"><summary>Consolation</summary>${po.filter((g) => g.p === p && g.tier !== "WINNERS_BRACKET").map(gameCard).join("")}</details></div>`).join("")}</div>`;

  const heat = `<div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${allWeeks.map((w) => `<th>${w}</th>`).join("")}</tr></thead><tbody>${keys.map((k) => `<tr><th class="row">${mlink(k)}</th>${allWeeks.map((w) => {
    const r = s.weeks[k].find((x) => x.w === w);
    if (!r) return "<td></td>";
    const bg = seqColor((r.s - lo) / (hi - lo));
    const won = r.s > r.os;
    return `<td class="cell" style="background:${bg};color:${inkOn(bg)};${won ? "font-weight:700;" : "opacity:.85;"}${r.kind !== "reg" ? "outline:1px dashed var(--text-3);" : ""}" title="Wk ${w}: ${f1(r.s)} vs ${esc(N(r.o))} ${f1(r.os)} (${won ? "W" : "L"}) · optimal ${f1(r.opt)}" data-box="${y}|${w}|${k}|${r.o}|sbox">${Math.round(r.s)}</td>`;
  }).join("")}</tr>`).join("")}</tbody></table></div><div class="legend-scale">low <span class="bar" style="background:linear-gradient(90deg,${seqColor(0)},${seqColor(1)})"></span> high · bold = win · dashed = playoffs/consolation · click any cell for the box score</div>`;

  const weekGames = s.games.filter((g) => g.w === selW);
  app.innerHTML = `
  <div class="page-head"><div><h1>${y} season</h1><p>${s.reg_weeks}-week regular season · ${s.playoff_teams}-team playoff</p></div>
    <div class="seg">${yi > 0 ? `<a class="chip" href="#/season/${lg.years[yi - 1]}">← ${lg.years[yi - 1]}</a>` : ""} ${yi < lg.years.length - 1 ? `<a class="chip" href="#/season/${lg.years[yi + 1]}">${lg.years[yi + 1]} →</a>` : ""}</div></div>
  <p class="blurb">${esc(a.blurb)}</p>
  <div class="awards">${awards}</div>
  ${card("Standings", table([
    { k: "finish", label: "Finish", n: 1, asc: true, fmt: (r) => (r.finish === 1 ? "🏆" : ord(r.finish)) },
    { k: "key", label: "Manager", fmt: (r) => mlink(r.key) + (r.note ? ` <span class="badge">${esc(r.note)}</span>` : ""), val: (r) => N(r.key) },
    { k: "team", label: "Team", cls: "muted" },
    { k: "seed", label: "Seed", n: 1, asc: true },
    { k: "w", label: "Record", n: 1, fmt: (r) => rec(r.w, r.l, r.t), val: (r) => r.w + 0.5 * r.t },
    { k: "pf", label: "PF", n: 1, fmt: (r) => f1(r.pf) },
    { k: "pa", label: "PA", n: 1, fmt: (r) => f1(r.pa) },
    { k: "ap_pct", label: "All-play", n: 1, fmt: (r) => `${f1(r.apw)}-${f1(r.apl)}`, title: "Record vs every team every week" },
    { k: "luck", label: "Luck", n: 1, fmt: (r) => sgn(r.luck) },
    { k: "opt_w", label: "Optimal rec", n: 1, fmt: (r) => `${r.opt_w}-${r.opt_l} <span class="muted small">(${ord(r.opt_seed)})</span>`, title: "Record if everyone started their optimal lineup" },
    { k: "coach", label: "Coach", n: 1, fmt: (r) => pct0(r.coach) },
    { k: "adds", label: "Adds", n: 1 },
    { k: "trades", label: "Trades", n: 1 },
    { k: "draft_grade", label: "Draft", n: 1, val: (r) => r.draft_z, fmt: (r) => r.draft_grade },
  ], rows, { sort: "finish", dir: 1 }))}
  ${card("Standings race", `${focusBar(keys)}<div id="sbump" class="chart"></div>`, "Rank after each regular-season week (wins, then points).")}
  ${card("Every score", heat)}
  ${card("Playoffs", bracket, "Click a game for the box score.")}
  ${card("Scoreboard", `<div class="focus">${gameWeeks.map((w) => `<a class="chip ${w === selW ? "on" : ""}" href="#/season/${y}/week/${w}">Wk ${w}</a>`).join("")}</div><div class="games">${weekGames.map(gameCard).join("")}</div><div id="sbox" style="margin-top:14px"></div>`, "Pick a week, then a game.")}
  <div class="grid g2">
    ${card("Best pickups", table([
      { k: "pts", label: "Pts", n: 1, fmt: (r) => `<b>${f0(r.pts)}</b>` },
      { k: "pid", label: "Player", fmt: (r) => plink(r.pid, pn(r.pid)), val: (r) => pn(r.pid) },
      { k: "key", label: "By", fmt: (r) => mlink(r.key), val: (r) => N(r.key) },
      { k: "w", label: "Wk", n: 1 },
      { k: "starts", label: "Starts", n: 1 },
    ], s.adds, { sort: "pts", limit: 10 }))}
    ${card("Trades", s.trades.length ? table([
      { k: "w", label: "Wk", n: 1 },
      { k: "a", label: "Deal", cls: "wrap", nosort: 1, fmt: (t) => `${mlink(t.a)}: ${t.a_got.map((x) => plink(x.pid, pn(x.pid))).join(", ") || "—"} (${f0(t.a_pts)})<br>${mlink(t.b)}: ${t.b_got.map((x) => plink(x.pid, pn(x.pid))).join(", ") || "—"} (${f0(t.b_pts)})` },
      { k: "margin", label: "Won by", n: 1, fmt: (t) => (t.winner ? `${mlink(t.winner)} +${f0(t.margin)}` : "even") },
    ], s.trades, { sort: "w", dir: 1, limit: 10 }) : `<p class="muted">No trades this year.</p>`)}
    ${card("Draft: best value", table([
      { k: "pid", label: "Player", fmt: (p) => `${plink(p.pid, pn(p.pid))} <span class="muted small">${p.pos}</span>`, nosort: 1 },
      { k: "key", label: "By", fmt: (p) => mlink(p.key), nosort: 1 },
      { k: "ov", label: "Pick", n: 1, fmt: (p) => `${p.rd}.${String(p.pk).padStart(2, "0")}` },
      { k: "val", label: "Value", n: 1, fmt: (p) => sgn(p.val, 0) },
    ], s.draft, { sort: "val", limit: 8 }), `<a href="#/draft?y=${y}">Full ${y} draft board →</a>`)}
    ${card("Draft: worst value", table([
      { k: "pid", label: "Player", fmt: (p) => `${plink(p.pid, pn(p.pid))} <span class="muted small">${p.pos}</span>`, nosort: 1 },
      { k: "key", label: "By", fmt: (p) => mlink(p.key), nosort: 1 },
      { k: "ov", label: "Pick", n: 1, fmt: (p) => `${p.rd}.${String(p.pk).padStart(2, "0")}` },
      { k: "val", label: "Value", n: 1, fmt: (p) => sgn(p.val, 0) },
    ], s.draft, { sort: "val", dir: 1, limit: 8 }))}
  </div>`;

  chart("sbump", {
    grid: grid({ right: 90, top: 16 }),
    tooltip: tip({ trigger: "item", formatter: (p) => `<b>${esc(p.seriesName)}</b><br>After week ${p.dataIndex + 1}: ${ord(p.value)}` }),
    xAxis: axis({ type: "category", data: regWeeks.map((w) => `wk ${w}`), boundaryGap: false, splitLine: { show: false } }),
    yAxis: axis({ type: "value", inverse: true, min: 1, max: keys.length, interval: 1, axisLabel: { formatter: (v) => ord(v), color: css("--text-2") } }),
    series: keys.map((k) => {
      const st = mgrStyle(k);
      return {
        name: N(k), type: "line", z: st.z, data: s.bump[k], symbolSize: st.focused ? 8 : 5,
        lineStyle: { color: st.color, width: st.width }, itemStyle: { color: st.color, borderColor: css("--surface"), borderWidth: 1.5 },
        endLabel: { show: true, formatter: N(k), color: st.focused ? st.color : css("--text-3"), fontWeight: st.focused ? 700 : 400, fontSize: 11 },
        emphasis: { focus: "series", lineStyle: { width: 3 } },
      };
    }),
  });
  if (wStr) document.querySelector("#sbox").closest(".card").scrollIntoView({ block: "start" });
}

// ================================================================= MANAGERS INDEX
export async function managers(app) {
  const lg = L();
  app.innerHTML = `
  <div class="page-head"><div><h1>Managers</h1><p>Everyone who has ever owned a team, with every team name they've hidden behind.</p></div></div>
  <div class="awards">${lg.career.map((c) => {
    const m = S.mgr[c.key];
    return `<a class="award ${c.titles ? "glory" : ""}" href="#/manager/${c.key}"><div class="t">${c.seasons} season${c.seasons > 1 ? "s" : ""} · ${c.years[0]}–${c.years.at(-1)}</div><div class="who">${esc(c.name)} ${"🏆".repeat(c.titles)}</div><div class="d">${rec(c.w, c.l, c.t)} · ${pct(c.pct)} · avg finish ${f1(c.avg_finish)}</div><div class="d">${Object.values(m.teams).slice(-2).map(esc).join(" · ")}</div></a>`;
  }).join("")}</div>`;
}

// ================================================================= MANAGER
const ROAST = {
  Draft: ["Treats draft day like the Super Bowl. And wins it.", "Fine on draft day.", "Draft board was written in crayon."],
  Waivers: ["Lives on the waiver wire. Probably checks it at weddings.", "Picks up a guy now and then.", "Thinks waivers are something you sign at a trampoline park."],
  Trades: ["A trade with them is a donation.", "Trades are a wash.", "Has been fleeced so often they qualify as wool."],
  Lineups: ["Sets lineups like a robot.", "Leaves a few points on the bench.", "Starts players on bye out of principle."],
  Scoring: ["Scores like it's against the rules not to.", "Middle of the pack on points.", "Points are optional, apparently."],
  Clutch: ["Ice in the veins in close games and playoffs.", "Coin flip when it matters.", "Folds like a lawn chair when it's close."],
};
const grade = (p) => (p >= 85 ? "A" : p >= 65 ? "B" : p >= 40 ? "C" : p >= 20 ? "D" : "F");

export async function manager(app, key) {
  const lg = L();
  const d = await load(`managers/${key}`);
  const c = d.career;
  const P = d.players;
  const pn = (pid) => P[pid]?.name ?? pid;
  const teams = Object.entries(d.teams);
  const reg = d.weekly.filter((w) => w.kind === "reg");
  const h2hRows = Object.entries(d.h2h).map(([o, h]) => ({ o, ...h, g: h.w + h.l + h.t, pct: (h.w + 0.5 * h.t) / (h.w + h.l + h.t) }));
  const radarKeys = Object.keys(c.radar);
  const report = radarKeys.map((k) => { const p = c.radar[k]; return `<tr><td>${k}</td><td class="n"><b>${grade(p)}</b></td><td class="muted small wrap">${ROAST[k][p >= 65 ? 0 : p >= 35 ? 1 : 2]}</td></tr>`; }).join("");
  const seqStrip = (() => {
    let out = "", i = 0;
    for (const s of d.seasons) {
      out += `<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px"><span class="muted small" style="width:38px">${s.y}</span><span class="streak">`;
      for (let j = 0; j < s.gp; j++) out += `<i class="${d.streak_seq[i + j]}" title="${s.y}: ${d.streak_seq[i + j]}"></i>`;
      out += `</span><span class="muted small">${rec(s.w, s.l, s.t)}</span></div>`;
      i += s.gp;
    }
    return out;
  })();
  const gutPct = d.gut.n ? d.gut.right / d.gut.n : null;
  const homer = d.homer.filter((h) => h.lift > 1.3).slice(0, 3);

  app.innerHTML = `
  <div class="hero">
    <h1>${esc(c.name)} ${"🏆".repeat(c.titles)}</h1>
    <p>${c.seasons} season${c.seasons > 1 ? "s" : ""} (${c.years[0]}–${c.years.at(-1)}) · ${c.nemesis ? `nemesis: ${mlink(c.nemesis)} · ` : ""}${c.victim ? `punching bag: ${mlink(c.victim)}` : ""}</p>
    <div class="banners">${teams.map(([y, t]) => `<a class="banner" href="#/season/${y}"><div class="y">${y}</div><div class="n">${esc(t)}</div>${note(key, y) ? `<div class="muted small">${esc(note(key, y))}</div>` : ""}</a>`).join("")}</div>
  </div>
  ${tiles([
    { lab: "Record", val: rec(c.w, c.l, c.t), det: `${pct(c.pct)} · all-play ${pct(c.ap_pct)}` },
    { lab: "Titles", val: c.titles, det: `${c.runner_up} runner-up · ${c.playoffs} playoff trips` },
    { lab: "Playoff record", val: rec(c.po_w, c.po_l), det: "winners bracket" },
    { lab: "Avg finish", val: f1(c.avg_finish), det: `best ${ord(c.best_finish)} · ${c.sackos} last place` },
    { lab: "Points/game", val: f1(c.pf_pg), det: `allowed ${f1(c.pa_pg)}` },
    { lab: "Luck", val: sgn(c.luck), det: "wins vs all-play" },
    { lab: "Coach rating", val: pct0(c.coach), det: `${c.lineup_lost} games thrown` },
    { lab: "Longest streaks", val: `${c.streak_w}W / ${c.streak_l}L`, det: "across seasons" },
  ])}
  <div class="grid g2">
    ${card("Manager DNA", `<div class="radar-wrap"><div id="radar" class="chart" style="height:300px"></div><table>${report}</table></div>`, "Percentile vs every manager in league history.", "span2")}
    ${card("Season by season", table([
      { k: "y", label: "Year", fmt: (r) => ylink(r.y) },
      { k: "team", label: "Team", cls: "muted" },
      { k: "w", label: "Record", n: 1, fmt: (r) => rec(r.w, r.l, r.t) },
      { k: "pf", label: "PF", n: 1, fmt: (r) => f0(r.pf) },
      { k: "seed", label: "Seed", n: 1 },
      { k: "finish", label: "Finish", n: 1, fmt: (r) => (r.finish === 1 ? "🏆" : ord(r.finish)) },
      { k: "luck", label: "Luck", n: 1, fmt: (r) => sgn(r.luck) },
      { k: "coach", label: "Coach", n: 1, fmt: (r) => pct0(r.coach) },
      { k: "draft_grade", label: "Draft", n: 1, val: (r) => r.draft_z },
      { k: "adds", label: "Adds", n: 1 },
    ], d.seasons, { sort: "y", dir: 1 }), "", "span2")}
    ${card("Finish by season", `<div id="mfin" class="chart short"></div>`)}
    ${card("Weekly scores", `<div id="mdist" class="chart short"></div>`, "Regular-season weekly scores (bars) vs the league (line).")}
    ${card("How often they top the league", `<div id="mrank" class="chart short"></div>`, "Weekly score rank among all teams, regular season.")}
    ${card("Every result", seqStrip, "Regular-season wins and losses in order.")}
    ${card("Head-to-head", table([
      { k: "o", label: "Opponent", fmt: (r) => `<a href="#/rivalry/${key}/${r.o}">${esc(N(r.o))}</a>`, val: (r) => N(r.o), asc: true },
      { k: "pct", label: "Record", n: 1, fmt: (r) => rec(r.w, r.l, r.t) },
      { k: "po_w", label: "Playoffs", n: 1, val: (r) => r.po_w - r.po_l, fmt: (r) => (r.po_w + r.po_l ? rec(r.po_w, r.po_l) : "") },
      { k: "pf", label: "Avg score", n: 1, val: (r) => r.pf / r.g - r.pa / r.g, fmt: (r) => `${f1(r.pf / r.g)}–${f1(r.pa / r.g)}` },
    ], h2hRows, { sort: "pct" }))}
    ${card("Their guys", table([
      { k: "name", label: "Player", fmt: (r) => `${plink(r.pid, r.name)} <span class="muted small">${r.pos}</span>`, asc: true },
      { k: "pts", label: "Starter pts", n: 1, fmt: (r) => f0(r.pts) },
      { k: "starts", label: "Starts", n: 1 },
      { k: "years", label: "Years", fmt: (r) => r.years.join(", "), val: (r) => r.years.length, cls: "small muted" },
    ], d.top_players, { sort: "pts", limit: 10 }), "Most points scored in their lineup.")}
    ${card("Best pickups", table([
      { k: "pts", label: "Pts", n: 1, fmt: (r) => `<b>${f0(r.pts)}</b>` },
      { k: "pid", label: "Player", fmt: (r) => plink(r.pid, pn(r.pid)), val: (r) => pn(r.pid) },
      { k: "y", label: "When", fmt: (r) => `${ylink(r.y)} wk ${r.w}`, val: (r) => r.y * 100 + r.w },
      { k: "starts", label: "Starts", n: 1 },
    ], d.adds, { sort: "pts", limit: 8 }))}
    ${card("Ones that got away", d.drops.length ? table([
      { k: "after", label: "Pts after", n: 1, fmt: (r) => `<b>${f0(r.after)}</b>` },
      { k: "pid", label: "Player", fmt: (r) => plink(r.pid, pn(r.pid)), val: (r) => pn(r.pid) },
      { k: "y", label: "Dropped", fmt: (r) => `${ylink(r.y)} wk ${r.w}`, val: (r) => r.y * 100 + r.w },
      { k: "to", label: "Enjoyed by", fmt: (r) => mlink(r.to), val: (r) => N(r.to) },
    ], d.drops, { sort: "after", limit: 8 }) : `<p class="muted">Clean record.</p>`, "", "shame")}
    ${card("Draft history", table([
      { k: "pid", label: "Player", fmt: (p) => `${plink(p.pid, pn(p.pid))} <span class="muted small">${p.pos}</span>`, val: (p) => pn(p.pid), asc: true },
      { k: "y", label: "Year", fmt: (p) => `<a href="#/draft?y=${p.y}">${p.y}</a>` },
      { k: "ov", label: "Pick", n: 1, asc: true, fmt: (p) => `${p.rd}.${String(p.pk).padStart(2, "0")}` },
      { k: "pts", label: "Pts", n: 1, fmt: (p) => f0(p.pts) },
      { k: "val", label: "Value", n: 1, fmt: (p) => sgn(p.val, 0) },
    ], d.draft, { sort: "val", limit: 10 }), `Rounds 1–5 by position: ${Object.entries(d.draft_pos).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(" · ")}. First kicker taken in round ${f1(d.first_k)} on average, first defense in round ${f1(d.first_dst)}.`)}
    ${card("Trades", d.trades.length ? table([
      { k: "y", label: "When", fmt: (t) => `${ylink(t.y)} wk ${t.w}`, val: (t) => t.y * 100 + t.w },
      { k: "who", label: "With", fmt: (t) => mlink(t.a === key ? t.b : t.a), nosort: 1 },
      { k: "got", label: "Got", cls: "wrap small", nosort: 1, fmt: (t) => (t.a === key ? t.a_got : t.b_got).map((x) => plink(x.pid, pn(x.pid))).join(", ") || "—" },
      { k: "gave", label: "Gave", cls: "wrap small", nosort: 1, fmt: (t) => (t.a === key ? t.b_got : t.a_got).map((x) => plink(x.pid, pn(x.pid))).join(", ") || "—" },
      { k: "net", label: "Net", n: 1, val: (t) => (t.a === key ? t.a_pts - t.b_pts : t.b_pts - t.a_pts), fmt: (t) => sgn(t.a === key ? t.a_pts - t.b_pts : t.b_pts - t.a_pts, 0) },
    ], d.trades, { sort: "y", limit: 10 }) : `<p class="muted">Never traded. Commitment issues.</p>`)}
    ${card("Gut calls", `${tiles([
      { lab: "Went against ESPN", val: d.gut.n, det: "started a lower-projected player over a bench option" },
      { lab: "Gut was right", val: gutPct == null ? "–" : pct0(gutPct), det: `${d.gut.right} times` },
    ])}<h3>Best calls</h3><ul class="small">${d.gut.best.map((g) => `<li>Started ${esc(g[0])} (${f1(g[1])}) over ${esc(g[2])} (${f1(g[3])})</li>`).join("")}</ul><h3>Worst calls</h3><ul class="small">${d.gut.worst.map((g) => `<li>Started ${esc(g[0])} (${f1(g[1])}) over ${esc(g[2])} (${f1(g[3])})</li>`).join("")}</ul>`)}
    ${card("Psychology", `<dl class="kv">
      <dt>Pickups the week after a loss</dt><dd>${f2(d.tilt.L.adds)}</dd>
      <dt>Pickups the week after a win</dt><dd>${f2(d.tilt.W.adds)}</dd>
      <dt>Coach rating after a loss</dt><dd>${pct0(d.tilt.L.coach)}</dd>
      <dt>Coach rating after a win</dt><dd>${pct0(d.tilt.W.coach)}</dd>
      <dt>Close games (&lt;10 pts)</dt><dd>${rec(c.close_w, c.close_l)}</dd>
      <dt>Weekly high scores</dt><dd>${c.high}</dd>
      <dt>Weekly low scores</dt><dd>${c.low}</dd>
      <dt>Perfect lineups</dt><dd>${c.perfect}</dd>
      <dt>vs ESPN projections</dt><dd>${sgn(c.proj_diff_pw)} pts/week</dd>
    </dl>${d.tilt.L.adds > d.tilt.W.adds * 1.25 ? `<p class="small muted">Tilt detected: noticeably more roster moves after losses.</p>` : ""}`)}
    ${card("NFL team loyalty", `<p class="small">${homer.length ? `Over-indexes on ${homer.map((h) => `<b>${esc(h.team)}</b> (${f1(h.share)}% of starter points vs ${f1(h.league)}% league-wide)`).join(", ")}.` : "No obvious homerism."}</p>${table([
      { k: "team", label: "NFL team" }, { k: "share", label: "Their share", n: 1, fmt: (r) => `${f1(r.share)}%` }, { k: "league", label: "League", n: 1, fmt: (r) => `${f1(r.league)}%` }, { k: "lift", label: "Lift", n: 1, fmt: (r) => `${f2(r.lift)}×` },
    ], d.homer, { sort: "lift", limit: 6 })}`)}
    ${card("Exes", d.ex.length ? table([
      { k: "name", label: "Former player", fmt: (r) => plink(r.pid, r.name), asc: true },
      { k: "pts", label: "Pts scored against them", n: 1, fmt: (r) => f0(r.pts) },
    ], d.ex, { sort: "pts", limit: 8 }) : `<p class="muted">No exes have come back to haunt them.</p>`, "Players they used to roster, scoring for their opponent.")}
    ${card("Games thrown", d.lineup_lost.length ? `<div class="games">${d.lineup_lost.slice(0, 8).map((b) => `<div class="game" data-box="${b.y}|${b.w}|${b.key}|${b.opp}|mbox"><div class="muted small">${b.y} wk ${b.w} vs ${esc(N(b.opp))}</div><div class="r"><span>${f1(b.score)}–${f1(b.opp_score)}</span><span class="muted">opt ${f1(b.opt)}</span></div><div class="small muted">Benched ${b.in.slice(0, 2).map((p) => esc(p[0])).join(", ")}</div></div>`).join("")}</div><div id="mbox" style="margin-top:12px"></div>` : `<p class="muted">Never lost a game to their own lineup.</p>`, "Losses their optimal lineup would have won.", "span2")}
  </div>`;

  chart("radar", {
    tooltip: tip({ trigger: "item" }),
    radar: { indicator: radarKeys.map((k) => ({ name: k, max: 100 })), radius: "65%", splitNumber: 4,
      axisName: { color: css("--text-2"), fontSize: 12 }, splitLine: { lineStyle: { color: css("--grid") } }, splitArea: { show: false }, axisLine: { lineStyle: { color: css("--grid") } } },
    series: [{ type: "radar", data: [{ value: radarKeys.map((k) => c.radar[k]), name: c.name }], symbolSize: 6,
      lineStyle: { color: css("--accent"), width: 2 }, itemStyle: { color: css("--accent") }, areaStyle: { color: css("--accent"), opacity: 0.18 } }],
  });
  chart("mfin", {
    grid: grid(), tooltip: tip({ trigger: "item", formatter: (p) => `${p.name}: ${ord(p.value)}` }),
    xAxis: axis({ type: "category", data: d.seasons.map((s) => String(s.y)), splitLine: { show: false } }),
    yAxis: axis({ type: "value", inverse: true, min: 1, max: 10, interval: 3, axisLabel: { formatter: (v) => ord(v), color: css("--text-2") } }),
    series: [{ type: "line", data: d.seasons.map((s) => s.finish), symbolSize: 9, lineStyle: { color: css("--accent"), width: 2 }, itemStyle: { color: css("--accent"), borderColor: css("--surface"), borderWidth: 2 },
      label: { show: true, formatter: (p) => (p.value === 1 ? "🏆" : ord(p.value)), position: "top", color: css("--text"), fontSize: 11 } }],
  });
  const lgScores = lg.games.filter((g) => g.k === "reg").flatMap((g) => [g.sa, g.sb]);
  const bins = []; for (let b = 40; b <= 220; b += 10) bins.push(b);
  const hist = (arr) => bins.map((b) => arr.filter((x) => x >= b && x < b + 10).length / arr.length);
  chart("mdist", {
    grid: grid(), tooltip: tip({ trigger: "axis", valueFormatter: (v) => pct0(v) }),
    xAxis: axis({ type: "category", data: bins.map((b) => b), splitLine: { show: false }, name: "pts" }),
    yAxis: axis({ type: "value", axisLabel: { formatter: (v) => pct0(v), color: css("--text-2") } }),
    series: [
      { name: c.name, type: "bar", barCategoryGap: "8%", data: hist(reg.map((w) => w.s)), itemStyle: { color: css("--accent"), borderRadius: [3, 3, 0, 0] } },
      { name: "league", type: "line", smooth: true, symbol: "none", data: hist(lgScores), lineStyle: { color: css("--text-2"), width: 2 } },
    ],
  });
  chart("mrank", {
    grid: grid(), tooltip: tip({ trigger: "item", formatter: (p) => `${ord(+p.name)} highest: ${p.value} weeks` }),
    xAxis: axis({ type: "category", data: d.ranks.map((_, i) => i + 1), splitLine: { show: false }, axisLabel: { formatter: (v) => ord(+v), color: css("--text-2") } }),
    yAxis: axis({ type: "value" }),
    series: [{ type: "bar", barMaxWidth: 22, data: d.ranks, itemStyle: { color: css("--s2"), borderRadius: [4, 4, 0, 0] } }],
  });
}

// ================================================================= PLAYERS
export async function players(app) {
  const idx = await load("players/index");
  const pos = new URLSearchParams(location.hash.split("?")[1] || "").get("pos") || "";
  const rows = idx.filter((p) => !pos || p.p === pos);
  const cursed = idx.filter((p) => p.c != null && p.st >= 8).sort((a, b) => a.c - b.c);
  const cols = [
    { k: "n", label: "Player", fmt: (p) => `${plink(p.id, p.n)} <span class="muted small">${esc(p.p || "")}${p.t ? ` · ${esc(p.t)}` : ""}</span>`, asc: true },
    { k: "pts", label: "League starter pts", n: 1, fmt: (p) => f0(p.pts) },
    { k: "st", label: "Starts", n: 1 },
    { k: "m", label: "Managers", n: 1 },
    { k: "y", label: "Seasons", n: 1, val: (p) => p.y.length, fmt: (p) => `${p.y[0]}–${p.y.at(-1)}` },
  ];
  app.innerHTML = `
  <div class="page-head"><div><h1>Players</h1><p>Every NFL player who has been on a ${esc(L().name)} roster. Press <b>/</b> to search from anywhere.</p></div>
    <div class="focus">${["", ...POS].map((p) => `<a class="chip ${p === pos ? "on" : ""}" href="#/players${p ? `?pos=${encodeURIComponent(p)}` : ""}">${p || "All"}</a>`).join("")}</div></div>
  ${card("League legends", table(cols, rows, { sort: "pts", limit: 25 }), "Most points scored in fantasy starting lineups, all managers combined.")}
  <div class="grid g2">
    ${card("Journeymen", table(cols, [...idx].sort((a, b) => b.m - a.m || b.pts - a.pts).slice(0, 30), { sort: "m", limit: 10 }), "Rostered by the most different managers.")}
    ${card("Cursed & blessed", table([
      { k: "n", label: "Player", fmt: (p) => plink(p.id, p.n), asc: true },
      { k: "c", label: "Win% vs normal", n: 1, fmt: (p) => sgn(100 * p.c, 0) + "%", title: "Manager's win% in weeks they started him, minus that manager's season win%" },
      { k: "st", label: "Starts", n: 1 },
    ], [...cursed.slice(0, 10), ...cursed.slice(-10).reverse()], { sort: "c", dir: 1, limit: 20 }), "When you start him, do you win more or less than usual? (8+ starts)")}
  </div>`;
}

export async function player(app, idStr) {
  const id = +idStr;
  const shard = await load(`players/${Math.abs(id) % 64}`);
  const p = shard[id];
  if (!p) { app.innerHTML = `<div class="card"><h2>Unknown player</h2></div>`; return; }
  const byMgr = {};
  for (const s of p.stints) {
    const m = (byMgr[s.key] ??= { key: s.key, weeks: 0, starts: 0, start_pts: 0, bench_pts: 0, years: new Set() });
    m.weeks += s.weeks; m.starts += s.starts; m.start_pts += s.start_pts; m.bench_pts += s.bench_pts; m.years.add(s.y);
  }
  const mrows = Object.values(byMgr).map((m) => ({ ...m, years: [...m.years], rate: m.starts / m.weeks }));
  const events = [
    ...p.draft.map((d) => ({ y: d.y, w: 0, html: `Drafted by ${mlink(d.key)} at ${d.rd}.${String(d.pk).padStart(2, "0")} (pick ${d.ov}) · ${f0(d.pts)} season pts, ${d.pos}${d.pos_finish} · value ${sgn(d.val, 0)}` })),
    ...p.adds.map((a) => ({ y: a.y, w: a.w, html: `${a.type === "WAIVER" ? "Claimed off waivers" : "Signed as a free agent"} by ${mlink(a.key)} · ${f0(a.pts)} starter pts in ${a.starts} starts` })),
    ...p.drops.map((d) => ({ y: d.y, w: d.w, html: `Dropped by ${mlink(d.key)}${d.after ? ` · scored ${f0(d.after)} for others after` : ""}` })),
    ...p.trades.map((t) => ({ y: t.y, w: t.w, html: `Traded from ${mlink(t.from)} to ${mlink(t.to)} · ${f0(t.pts)} starter pts after` })),
  ].sort((a, b) => a.y - b.y || a.w - b.w);
  const wkly = p.weekly;
  const label = wkly.map(([y, w]) => `${String(y).slice(2)}·${w}`);
  app.innerHTML = `
  <div class="page-head"><div><h1>${esc(p.name)}</h1><p>${esc(p.pos || "")}${p.nfl ? ` · ${esc(p.nfl)}` : ""} · in the league ${p.years[0]}–${p.years.at(-1)}</p></div></div>
  ${tiles([
    { lab: "Starter points", val: f0(p.total_start_pts), det: "for all managers" },
    { lab: "Starts", val: p.total_starts, det: `${wkly.length} weeks rostered` },
    { lab: "Managers", val: p.managers, det: mrows.map((m) => esc(N(m.key))).join(", ") },
    { lab: "Record when started", val: rec(p.start_w, p.start_l), det: p.curse == null ? "" : `${sgn(100 * p.curse, 0)}% vs that manager's usual${p.curse < -0.12 ? " · cursed" : p.curse > 0.12 ? " · lucky charm" : ""}` },
  ])}
  ${card("Every week in the league", `<div id="pweek" class="chart"></div>`, "Bars are weekly points: colored = started, gray = benched. Hover for who had him.")}
  <div class="grid g2">
    ${card("By manager", table([
      { k: "key", label: "Manager", fmt: (r) => mlink(r.key), val: (r) => N(r.key), asc: true },
      { k: "years", label: "Years", fmt: (r) => r.years.join(", "), cls: "small muted", nosort: 1 },
      { k: "weeks", label: "Weeks", n: 1 },
      { k: "starts", label: "Starts", n: 1 },
      { k: "start_pts", label: "Starter pts", n: 1, fmt: (r) => f0(r.start_pts) },
      { k: "bench_pts", label: "Bench pts", n: 1, fmt: (r) => f0(r.bench_pts) },
      { k: "rate", label: "Start%", n: 1, fmt: (r) => pct0(r.rate) },
    ], mrows, { sort: "start_pts" }))}
    ${card("Transaction history", events.length ? `<ul class="talk small">${events.map((e) => `<li><b>${e.y}${e.w ? ` wk ${e.w}` : " draft"}</b> · ${e.html}</li>`).join("")}</ul>` : `<p class="muted">No transactions.</p>`)}
  </div>`;
  chart("pweek", {
    grid: grid({ top: 20 }),
    dataZoom: wkly.length > 60 ? [{ type: "inside" }, { type: "slider", height: 18, bottom: 0, borderColor: css("--line"), textStyle: { color: css("--text-2") } }] : [],
    tooltip: tip({ trigger: "item", formatter: (x) => { const [y, w, k, pt, slot, proj] = wkly[x.dataIndex]; return `${y} week ${w}<br><b>${f1(pt)}</b> pts (proj ${f1(proj)})<br>${esc(N(k))} · ${slot === "BE" ? "bench" : slot === "IR" ? "IR" : "started"}`; } }),
    xAxis: axis({ type: "category", data: label, splitLine: { show: false }, axisLabel: { color: css("--text-2"), fontSize: 10 } }),
    yAxis: axis({ type: "value" }),
    series: [{ type: "bar", barCategoryGap: "15%", data: wkly.map(([y, w, k, pt, slot]) => ({ value: pt, itemStyle: { color: slot === "BE" || slot === "IR" ? css("--mark") : focusColor(k) || css("--s2"), borderRadius: [3, 3, 0, 0] } })) }],
  });
}
