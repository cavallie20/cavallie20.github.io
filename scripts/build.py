"""Turn data/raw/<year>.json into the JSON the site reads (data/site/).

Everything is keyed by manager (owner), never by team name. Manager identity comes
from scripts/owners.json, which can merge several ESPN accounts into one person.

Run: python scripts/build.py
"""
import json
import math
import statistics as st
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "site"

NON_STARTER = {"BE", "IR"}
FLEX_ORDER = ["QB", "TE", "K", "D/ST", "RB", "WR"]  # fill strict slots first, flex last
POS_STARTERS = {"QB": 1, "RB": 2.5, "WR": 2.5, "TE": 1, "K": 1, "D/ST": 1}  # per team, flex split RB/WR


def r1(x):
    return round(x, 1) if x is not None else None


def r2(x):
    return round(x, 2) if x is not None else None


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))


# --------------------------------------------------------------------------- load

cfg = json.loads((ROOT / "scripts" / "owners.json").read_text())
OWNER = cfg["owners"]
NOTES = cfg.get("notes", {})

seasons = {}
for f in sorted(RAW.glob("*.json")):
    seasons[int(f.stem)] = json.loads(f.read_text())
YEARS = sorted(seasons)


def infer_trades(d):
    """ESPN only returns trade details (items) to the teams involved; for everyone else a past
    season has just an empty TRADE_UPHOLD. Rebuild those trades from weekly rosters: replay every
    known add/drop/trade, and any player who shows up on a team that the record says doesn't own
    him moved there by trade. Moves between the same two teams in the same week form one trade."""
    tx = sorted(d["transactions"], key=lambda t: t["date"] or 0)
    by_week = defaultdict(list)
    for t in tx:
        by_week[t["week"] or 0].append(t)
    rosters = defaultdict(list)  # week -> [(team_id, pid)]
    for m in d["matchups"]:
        for s in (m["home"], m["away"]):
            rosters[m["week"]] += [(s["team_id"], p["id"]) for p in s["lineup"]]
    pname = {p["id"]: p["name"] for m in d["matchups"] for s in (m["home"], m["away"]) for p in s["lineup"]}

    owner = {}
    moves = defaultdict(list)  # (week, frozenset(teams)) -> items

    def apply(t, w):
        if t["type"] not in ("WAIVER", "FREEAGENT", "TRADE_ACCEPT"):
            return
        for i in t["items"]:
            pid = i["player_id"]
            if i["type"] == "DROP":
                # a team dropping a player we thought was elsewhere got him by trade first
                if owner.get(pid) and owner[pid] != i["from"] and i["from"]:
                    moves[(w, frozenset((owner[pid], i["from"])))].append(
                        {"type": "TRADE", "player_id": pid, "player": i["player"], "from": owner[pid], "to": i["from"]})
                owner[pid] = None
            elif i["type"] in ("ADD", "TRADE"):
                owner[pid] = i["to"]

    for w in range(0, max(rosters, default=0) + 1):
        pre = dict(owner)
        for t in by_week.get(w, []):
            apply(t, w)
        for tid, pid in rosters.get(w, []):
            if tid in (pre.get(pid), owner.get(pid)):
                continue
            frm = owner.get(pid) or pre.get(pid)
            if frm:
                moves[(w, frozenset((frm, tid)))].append(
                    {"type": "TRADE", "player_id": pid, "player": pname[pid], "from": frm, "to": tid})
            owner[pid] = tid

    # a drop-revealed side and a roster-revealed side can land a week apart: merge one-way
    # groups with an opposite one-way group between the same teams in the next week
    for (w, pair) in sorted(moves, key=lambda k: k[0]):
        items = moves.get((w, pair))
        nxt = moves.get((w + 1, pair))
        if not items or not nxt:
            continue
        dirs = lambda its: {(i["from"], i["to"]) for i in its}
        if len(dirs(items)) == 1 and len(dirs(nxt)) == 1 and dirs(items) != dirs(nxt):
            items += moves.pop((w + 1, pair))

    # ESPN's own (empty) trade records give the processing date
    stubs = [t for t in tx if t["type"].startswith("TRADE") and not t["items"]]
    out = []
    for (w, pair), items in sorted(moves.items(), key=lambda kv: kv[0][0]):
        near = [t for t in stubs if w - 1 <= (t["week"] or 0) <= w] or \
               [t for t in tx if (t["week"] or 0) in (w - 1, w)]
        out.append({"id": f"inferred-{w}-{'-'.join(map(str, sorted(pair)))}", "type": "TRADE_ACCEPT",
                    "week": w, "date": max((t["date"] or 0) for t in near) if near else None,
                    "team_id": None, "bid": 0, "inferred": True, "items": items})
    return out


for d in seasons.values():
    d["transactions"] = sorted(d["transactions"] + infer_trades(d), key=lambda t: t["date"] or 0)

mgr_of = {}  # (year, team_id) -> manager key
team_name = {}  # (year, key) -> team name
names = {}
for y, d in seasons.items():
    for t in d["teams"]:
        o = OWNER[t["owner_id"]]
        mgr_of[(y, t["team_id"])] = o["key"]
        team_name[(y, o["key"])] = t["team_name"]
        names[o["key"]] = o["name"]


def M(y, tid):
    return mgr_of.get((y, tid))


# --------------------------------------------------------------------------- lineups / optimal

def slot_counts(d):
    """Starting slots from what teams actually fielded (ESPN's settings names are unreliable pre-2020)."""
    per = Counter()
    n = 0
    for m in d["matchups"]:
        if m["playoff"]:
            continue
        for s in (m["home"], m["away"]):
            c = Counter(p["slot"] for p in s["lineup"] if p["slot"] not in NON_STARTER)
            per.update(c)
            n += 1
    return {k: round(v / n) for k, v in per.items() if round(v / n) > 0}


def eligible(p):
    e = set(p.get("elig") or [])
    if not e:
        e = {p["pos"]}
        if p["pos"] in ("RB", "WR", "TE"):
            e.add("RB/WR/TE")
    return e


def optimal(lineup, slots):
    pool = [p for p in lineup if p["slot"] != "IR"]
    used, total, chosen = set(), 0.0, []
    order = [s for s in FLEX_ORDER if s in slots] + [s for s in slots if s not in FLEX_ORDER]
    for s in order:
        for _ in range(slots[s]):
            best = None
            for p in pool:
                if p["id"] in used or s not in eligible(p):
                    continue
                if best is None or p["pts"] > best["pts"]:
                    best = p
            if best:
                used.add(best["id"])
                total += best["pts"]
                chosen.append((s, best))
    return total, chosen


# --------------------------------------------------------------------------- per-season assembly

TW = {}  # (y, week, key) -> team-week record
GAMES = []  # one row per matchup (2-week playoff rounds merged)
SLOTS = {}
REG = {}
for y, d in seasons.items():
    SLOTS[y] = slot_counts(d)
    REG[y] = d["reg_season_weeks"]
    seen_period = {}
    for m in d["matchups"]:
        h, a = m["home"], m["away"]
        hk, ak = M(y, h["team_id"]), M(y, a["team_id"])
        kind = "reg" if not m["playoff"] else ("playoff" if m["tier"] == "WINNERS_BRACKET" else "consolation")
        for me, op, mk, ok in ((h, a, hk, ak), (a, h, ak, hk)):
            opt, chosen = optimal(me["lineup"], SLOTS[y])
            TW[(y, m["week"], mk)] = {
                "y": y, "week": m["week"], "key": mk, "opp": ok, "kind": kind,
                "period": m["matchup_period"], "nweeks": len(m["period_weeks"]),
                # official result: ESPN matchup total for 1-week games (respects commissioner edits),
                # lineup sum per NFL week for 2-week playoff rounds
                "score": me["matchup_total"] if len(m["period_weeks"]) == 1 else me["score"],
                "opp_score": op["matchup_total"] if len(m["period_weeks"]) == 1 else op["score"],
                "lineup_score": me["score"], "override": len(m["period_weeks"]) == 1 and abs(me["score"] - me["matchup_total"]) > 0.05,
                "total": me["matchup_total"], "opp_total": op["matchup_total"],
                "bench": me["bench"], "lineup": me["lineup"],
                "optimal": round(opt, 2), "opt_ids": {p["id"] for _, p in chosen}, "opt_chosen": chosen,
            }
        pk = (m["matchup_period"], tuple(sorted((hk, ak))))
        if pk in seen_period:
            continue
        seen_period[pk] = True
        multi = len(m["period_weeks"]) > 1
        GAMES.append({
            "y": y, "w": m["week"], "p": m["matchup_period"], "k": kind, "tier": m["tier"], "nw": len(m["period_weeks"]),
            "a": hk, "b": ak,
            "sa": h["matchup_total"], "sb": a["matchup_total"],
            "override": any(abs(x["score"] - x["matchup_total"]) > 0.05 for x in (h, a)) and not multi,
        })

for g in GAMES:
    g["win"] = g["a"] if g["sa"] > g["sb"] else g["b"] if g["sb"] > g["sa"] else None


def counting(tw):
    """Weeks that matter: regular season + winners bracket."""
    return tw["kind"] in ("reg", "playoff")


# --------------------------------------------------------------------------- standings per season

def team_by_key(y):
    return {M(y, t["team_id"]): t for t in seasons[y]["teams"]}


SEASON_ROWS = {}  # (y, key) -> dict
for y in YEARS:
    tk = team_by_key(y)
    reg_weeks = sorted({tw["week"] for tw in TW.values() if tw["y"] == y and tw["kind"] == "reg"})
    for key, t in tk.items():
        SEASON_ROWS[(y, key)] = {
            "y": y, "key": key, "team": t["team_name"], "w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0,
            "seed": t["standing"], "finish": t["final_standing"], "apw": 0.0, "apl": 0.0,
            "opt_pf": 0.0, "bench": 0.0, "plob": 0.0, "perfect": 0, "lineup_lost": 0, "lineup_saved": 0,
            "high": 0, "low": 0, "close_w": 0, "close_l": 0, "po_w": 0, "po_l": 0,
            "note": NOTES.get(str(y), {}).get(key),
        }
    for w in reg_weeks:
        week_tw = [tw for tw in TW.values() if tw["y"] == y and tw["week"] == w and tw["kind"] == "reg"]
        scores = sorted(tw["score"] for tw in week_tw)
        for tw in week_tw:
            r = SEASON_ROWS[(y, tw["key"])]
            s, o = tw["score"], tw["opp_score"]
            r["pf"] += s
            r["pa"] += o
            r["w" if s > o else "l" if s < o else "t"] += 1
            others = [x["score"] for x in week_tw if x is not tw]
            r["apw"] += sum(1 for x in others if s > x) + 0.5 * sum(1 for x in others if s == x)
            r["apl"] += sum(1 for x in others if s < x) + 0.5 * sum(1 for x in others if s == x)
            r["opt_pf"] += tw["optimal"]
            r["bench"] += tw["bench"]
            r["lineup_pf"] = r.get("lineup_pf", 0) + tw["lineup_score"]
            r["plob"] += tw["optimal"] - tw["lineup_score"]
            r["perfect"] += abs(tw["optimal"] - tw["lineup_score"]) < 0.01
            if s < o and tw["optimal"] > o:
                r["lineup_lost"] += 1
            opp_tw = TW[(y, w, tw["opp"])]
            if s > o and opp_tw["optimal"] > s:
                r["lineup_saved"] += 1
            r["high"] += s == scores[-1]
            r["low"] += s == scores[0]
            if abs(s - o) < 10:
                r["close_w" if s > o else "close_l"] += s != o
    for g in GAMES:
        if g["y"] == y and g["k"] == "playoff" and g["win"]:
            SEASON_ROWS[(y, g["win"])]["po_w"] += 1
            SEASON_ROWS[(y, g["b"] if g["win"] == g["a"] else g["a"])]["po_l"] += 1
    for (yy, key), r in SEASON_ROWS.items():
        if yy != y:
            continue
        gp = r["w"] + r["l"] + r["t"]
        r["gp"] = gp
        r["ap_pct"] = r["apw"] / (r["apw"] + r["apl"]) if r["apw"] + r["apl"] else 0
        r["xw"] = r["ap_pct"] * gp
        r["luck"] = (r["w"] + 0.5 * r["t"]) - r["xw"]
        r["coach"] = r.get("lineup_pf", 0) / r["opt_pf"] if r["opt_pf"] else 0

# Optimal-vs-optimal standings, and schedule swap matrix
SWAP = {}
OPT_REC = {}
for y in YEARS:
    keys = sorted(k for (yy, k) in SEASON_ROWS if yy == y)
    regw = sorted({tw["week"] for tw in TW.values() if tw["y"] == y and tw["kind"] == "reg"})
    mat = {}
    for a in keys:
        mat[a] = {}
        for b in keys:  # a playing b's schedule
            w = l = 0
            for wk in regw:
                opp = TW[(y, wk, b)]["opp"]
                if opp == a:
                    opp = b
                sa, so = TW[(y, wk, a)]["score"], TW[(y, wk, opp)]["score"]
                w += sa > so
                l += sa < so
            mat[a][b] = [w, l]
    SWAP[y] = mat
    for a in keys:
        w = l = 0
        for wk in regw:
            tw = TW[(y, wk, a)]
            o = TW[(y, wk, tw["opp"])]
            w += tw["optimal"] > o["optimal"]
            l += tw["optimal"] < o["optimal"]
        OPT_REC[(y, a)] = [w, l]

# Seed under optimal lineups (rank by wins then PF)
for y in YEARS:
    keys = [k for (yy, k) in SEASON_ROWS if yy == y]
    order = sorted(keys, key=lambda k: (-OPT_REC[(y, k)][0], -SEASON_ROWS[(y, k)]["opt_pf"]))
    for i, k in enumerate(order):
        SEASON_ROWS[(y, k)]["opt_w"], SEASON_ROWS[(y, k)]["opt_l"] = OPT_REC[(y, k)]
        SEASON_ROWS[(y, k)]["opt_seed"] = i + 1
    order = sorted(keys, key=lambda k: (-SEASON_ROWS[(y, k)]["ap_pct"]))
    for i, k in enumerate(order):
        SEASON_ROWS[(y, k)]["ap_seed"] = i + 1

# --------------------------------------------------------------------------- player stints & transactions

# Every lineup appearance: (y, key, pid) -> list of (week, pts, slot, kind, proj)
APPEAR = defaultdict(list)
PLAYER = {}
for (y, w, key), tw in TW.items():
    for p in tw["lineup"]:
        APPEAR[(y, key, p["id"])].append((w, p["pts"], p["slot"], tw["kind"], p["proj"]))
        PLAYER.setdefault(p["id"], {"name": p["name"], "pos": p["pos"], "nfl": p["nfl"]})
        PLAYER[p["id"]]["nfl"] = p["nfl"] or PLAYER[p["id"]]["nfl"]

for y, d in seasons.items():
    for pk in d["draft"]:
        PLAYER.setdefault(pk["player_id"], {"name": pk["player"], "pos": pk.get("pos"), "nfl": None})


def started_pts(y, key, pid, w_from=0, w_to=99, kinds=("reg", "playoff")):
    pts = starts = 0
    for w, p, slot, kind, _ in APPEAR.get((y, key, pid), []):
        if w_from <= w <= w_to and slot not in NON_STARTER and kind in kinds:
            pts += p
            starts += 1
    return pts, starts


ADDS, DROPS, TRADES = [], [], []
for y, d in seasons.items():
    removals = defaultdict(list)  # (key, pid) -> [week]
    tx = d["transactions"]
    for t in tx:
        for i in t["items"]:
            if i["type"] == "DROP" or (i["type"] == "TRADE" and i["from"]):
                k = M(y, i["from"])
                if k:
                    removals[(k, i["player_id"])].append((t["date"] or 0, t["week"] or 0))
    for t in tx:
        wk = t["week"] or 0
        if t["type"] in ("WAIVER", "FREEAGENT"):
            for i in t["items"]:
                if i["type"] == "ADD":
                    k = M(y, i["to"])
                    if not k:
                        continue
                    end = min([w for dt, w in removals[(k, i["player_id"])] if dt > (t["date"] or 0)] or [99])
                    pts, starts = started_pts(y, k, i["player_id"], wk, end)
                    PLAYER.setdefault(i["player_id"], {"name": i["player"], "pos": None, "nfl": None})
                    ADDS.append({"y": y, "w": wk, "key": k, "pid": i["player_id"], "type": t["type"],
                                 "pts": r1(pts), "starts": starts, "end": end, "date": t["date"]})
        for i in t["items"]:
            if i["type"] == "DROP" and t["type"] in ("WAIVER", "FREEAGENT", "TRADE_ACCEPT"):
                k = M(y, i["from"])
                if not k:
                    continue
                later = defaultdict(float)
                for (yy, kk, pid), apps in APPEAR.items():
                    if yy == y and pid == i["player_id"] and kk != k:
                        later[kk] += sum(p for w, p, s, kind, _ in apps
                                         if w >= wk and s not in NON_STARTER and kind in ("reg", "playoff"))
                best = max(later.items(), key=lambda kv: kv[1]) if later else (None, 0)
                before, _ = started_pts(y, k, i["player_id"], 0, wk - 1)
                DROPS.append({"y": y, "w": wk, "key": k, "pid": i["player_id"], "after": r1(sum(later.values())),
                              "to": best[0], "to_pts": r1(best[1]), "before": r1(before)})
        if t["type"] == "TRADE_ACCEPT":
            sides = defaultdict(list)  # receiving key -> [pids]
            for i in t["items"]:
                if i["type"] == "TRADE":
                    sides[M(y, i["to"])].append(i["player_id"])
                    if t.get("inferred"):
                        sides.setdefault(M(y, i["from"]), [])  # return side may be unseen
            if len(sides) != 2:
                continue
            (ka, pa), (kb, pb) = sides.items()
            def val(k, pids):
                tot = 0
                det = []
                for pid in pids:
                    p, s = started_pts(y, k, pid, wk)
                    tot += p
                    det.append({"pid": pid, "pts": r1(p), "starts": s})
                return tot, det
            va, da = val(ka, pa)
            vb, db = val(kb, pb)
            partial = not pa or not pb  # reconstructed trade whose return side wasn't seen: no verdict
            TRADES.append({"y": y, "w": wk, "date": t["date"], "a": ka, "b": kb, "a_got": da, "b_got": db,
                           "a_pts": r1(va), "b_pts": r1(vb), "margin": 0 if partial else r1(abs(va - vb)),
                           "winner": None if partial else ka if va > vb else kb if vb > va else None,
                           **({"inferred": True} if t.get("inferred") else {}),
                           **({"partial": True} if partial else {})})

for row in ADDS:
    prev = [x for x in DROPS if x["y"] == row["y"] and x["pid"] == row["pid"] and x["key"] != row["key"] and x["w"] <= row["w"]]
    row["dropped_by"] = prev[-1]["key"] if prev else None

# Season adds/trades per manager
for (y, k), r in SEASON_ROWS.items():
    r["adds"] = sum(1 for a in ADDS if a["y"] == y and a["key"] == k)
    r["add_pts"] = r1(sum(a["pts"] for a in ADDS if a["y"] == y and a["key"] == k))
    r["trades"] = sum(1 for t in TRADES if t["y"] == y and k in (t["a"], t["b"]))
    r["trade_net"] = r1(sum((t["a_pts"] - t["b_pts"]) if t["a"] == k else (t["b_pts"] - t["a_pts"])
                          for t in TRADES if t["y"] == y and k in (t["a"], t["b"]) and not t.get("partial")))

# --------------------------------------------------------------------------- draft value

DRAFT = []
for y, d in seasons.items():
    picks = d["draft"]
    n_teams = len(d["teams"])
    by_pos = defaultdict(list)
    for i, pk in enumerate(picks):
        pk["overall"] = i + 1
        by_pos[pk.get("pos")].append(pk)
    repl = {}
    for pos, lst in by_pos.items():
        ranked = sorted(lst, key=lambda p: -(p.get("season_pts") or 0))
        for r_, p in enumerate(ranked):
            p["pos_finish"] = r_ + 1
        for r_, p in enumerate(sorted(lst, key=lambda p: p["overall"])):
            p["pos_drafted"] = r_ + 1
        n = int(round(POS_STARTERS.get(pos, 1) * n_teams))
        idx = min(n, len(ranked) - 1)
        repl[pos] = ranked[idx].get("season_pts") or 0
    for pk in picks:
        k = M(y, pk["team_id"])
        pts = pk.get("season_pts") or 0
        sp, ss = started_pts(y, k, pk["player_id"])
        n = int(round(POS_STARTERS.get(pk.get("pos"), 1) * n_teams))
        DRAFT.append({"y": y, "rd": pk["round"], "pk": pk["pick"], "ov": pk["overall"], "key": k,
                      "pid": pk["player_id"], "pos": pk.get("pos"), "pts": r1(pts),
                      # below replacement counts as zero: you could have streamed a replacement-level guy
                      "par": r1(max(0.0, pts - repl.get(pk.get("pos"), 0))),
                      "pos_rank": pk["pos_drafted"], "pos_finish": pk["pos_finish"],
                      "hit": pk["pos_finish"] <= n, "kept_pts": r1(sp), "kept_starts": ss})

# expected PAR by overall pick: pooled across years, smoothed window
by_ov = defaultdict(list)
for p in DRAFT:
    by_ov[p["ov"]].append(p["par"])
max_ov = max(by_ov)
EXPECTED = {}
for ov in range(1, max_ov + 1):
    win = [v for o in range(ov - 6, ov + 7) for v in by_ov.get(o, [])]
    EXPECTED[ov] = st.mean(win) if win else 0
for p in DRAFT:
    p["exp"] = r1(EXPECTED[p["ov"]])
    p["val"] = r1(p["par"] - EXPECTED[p["ov"]])

for (y, k), r in SEASON_ROWS.items():
    mine = [p for p in DRAFT if p["y"] == y and p["key"] == k]
    r["draft_val"] = r1(sum(p["val"] for p in mine))
    r["draft_pts"] = r1(sum(p["pts"] for p in mine))
    r1p = [p for p in mine if p["rd"] == 1]
    r["draft_slot"] = r1p[0]["pk"] if r1p else None
for y in YEARS:
    vals = [SEASON_ROWS[(y, k)]["draft_val"] for (yy, k) in SEASON_ROWS if yy == y]
    mu, sd = st.mean(vals), st.pstdev(vals) or 1
    for (yy, k), r in SEASON_ROWS.items():
        if yy == y:
            z = (r["draft_val"] - mu) / sd
            r["draft_z"] = r2(z)
            r["draft_grade"] = ("A+" if z > 1.5 else "A" if z > 1 else "B+" if z > .5 else "B" if z > 0 else
                                "C+" if z > -.5 else "C" if z > -1 else "D" if z > -1.5 else "F")

# --------------------------------------------------------------------------- decision-making extras

def gut_calls(tw):
    """Starters chosen over a bench player ESPN projected higher at that slot. right = started outscored."""
    out = []
    bench = [p for p in tw["lineup"] if p["slot"] == "BE" and p["proj"] > 0]
    for s in tw["lineup"]:
        if s["slot"] in NON_STARTER:
            continue
        rivals = [b for b in bench if s["slot"] in eligible(b) and b["proj"] > s["proj"] + 0.5]
        if rivals:
            best = max(rivals, key=lambda b: b["pts"])
            out.append({"start": s, "over": best, "right": s["pts"] >= best["pts"]})
    return out


EXTRA = defaultdict(lambda: defaultdict(float))
GUT = defaultdict(list)
WORST_BENCHINGS = []
for (y, w, k), tw in TW.items():
    if tw["kind"] != "reg":
        continue
    e = EXTRA[(y, k)]
    starters = [p for p in tw["lineup"] if p["slot"] not in NON_STARTER]
    e["proj_diff"] += sum(p["pts"] - p["proj"] for p in starters)
    e["weeks"] += 1
    e["zero_starts"] += sum(1 for p in starters if p["pts"] == 0 and p["proj"] == 0)
    for g in gut_calls(tw):
        e["gut_n"] += 1
        e["gut_right"] += g["right"]
        GUT[k].append(g)
    # positional loss
    for slot, p in tw["opt_chosen"]:
        if p["slot"] == "BE":
            e["lost_" + p["pos"]] += p["pts"]
    for p in starters:
        if p["id"] not in tw["opt_ids"]:
            e["lost_" + p["pos"]] -= p["pts"]
    gap = tw["optimal"] - tw["lineup_score"]
    if gap > 0:
        ins = sorted([p for _, p in tw["opt_chosen"] if p["slot"] == "BE"], key=lambda p: -p["pts"])
        outs = sorted([p for p in starters if p["id"] not in tw["opt_ids"]], key=lambda p: p["pts"])
        WORST_BENCHINGS.append({"y": y, "w": w, "key": k, "gap": r1(gap), "score": tw["score"], "opt": tw["optimal"],
                                "opp": tw["opp"], "opp_score": tw["opp_score"],
                                "flipped": tw["score"] < tw["opp_score"] < tw["optimal"],
                                "in": [[p["name"], p["pos"], p["pts"]] for p in ins],
                                "out": [[p["name"], p["pos"], p["pts"]] for p in outs]})

# adds by week for tilt
ADDS_BY = Counter((a["y"], a["w"], a["key"]) for a in ADDS)
for (y, k), r in SEASON_ROWS.items():
    e = EXTRA[(y, k)]
    r["proj_diff_pw"] = r2(e["proj_diff"] / e["weeks"]) if e["weeks"] else None
    r["gut_n"] = int(e["gut_n"])
    r["gut_right"] = int(e["gut_right"])
    r["zero_starts"] = int(e["zero_starts"])
    r["pos_lost"] = {p: r1(EXTRA[(y, k)].get("lost_" + p, 0)) for p in ("QB", "RB", "WR", "TE", "K", "D/ST")}

# --------------------------------------------------------------------------- records

def tw_rows(kinds=("reg", "playoff", "consolation")):
    return [tw for tw in TW.values() if tw["kind"] in kinds]


def rec_row(tw, val, extra=None):
    row = {"y": tw["y"], "w": tw["week"], "key": tw["key"], "opp": tw["opp"], "val": r2(val),
           "score": tw["score"], "opp_score": tw["opp_score"], "kind": tw["kind"]}
    if extra:
        row.update(extra)
    return row


def top(rows, n=10, rev=True, key=lambda r: r["val"]):
    return sorted(rows, key=key, reverse=rev)[:n]


singles = [tw for tw in tw_rows() if tw["nweeks"] == 1 or True]
RECORDS = {}
RECORDS["high_score"] = top([rec_row(t, t["score"]) for t in singles])
RECORDS["low_score"] = top([rec_row(t, t["score"]) for t in singles], rev=False)
one_wk = [t for t in tw_rows(("reg", "playoff")) if t["nweeks"] == 1]
RECORDS["blowout"] = top([rec_row(t, t["score"] - t["opp_score"]) for t in one_wk if t["score"] > t["opp_score"]])
RECORDS["nailbiter"] = top([rec_row(t, t["score"] - t["opp_score"]) for t in one_wk if t["score"] > t["opp_score"]], rev=False)
RECORDS["best_loss"] = top([rec_row(t, t["score"]) for t in one_wk if t["score"] < t["opp_score"]])
RECORDS["worst_win"] = top([rec_row(t, t["score"]) for t in one_wk if t["score"] > t["opp_score"]], rev=False)
RECORDS["bench_week"] = top([rec_row(t, t["bench"]) for t in singles])
RECORDS["bench_loss"] = top([rec_row(t, t["bench"]) for t in one_wk if t["score"] < t["opp_score"]])
RECORDS["plob_week"] = top([rec_row(t, t["optimal"] - t["lineup_score"]) for t in tw_rows(("reg", "playoff"))])
RECORDS["combined"] = top([rec_row(t, t["score"] + t["opp_score"]) for t in one_wk if t["key"] < t["opp"]])

pg = []
bg = []
for t in tw_rows(("reg", "playoff")):
    for p in t["lineup"]:
        row = rec_row(t, p["pts"], {"pid": p["id"], "player": p["name"], "pos": p["pos"]})
        (bg if p["slot"] == "BE" else pg if p["slot"] not in NON_STARTER else []).append(row)
RECORDS["player_game"] = top(pg, 15)
RECORDS["bench_player_game"] = top(bg, 10)
RECORDS["dud_start"] = top([r for r in pg if r["pos"] not in ("D/ST", "K")], 10, rev=False)

srows = list(SEASON_ROWS.values())


def srec(field, rev=True, n=10, f=None):
    rows = [{"y": r["y"], "key": r["key"], "val": r2(f(r) if f else r[field]), "rec": f'{r["w"]}-{r["l"]}'} for r in srows]
    return top(rows, n, rev)


RECORDS["season_pf_pg"] = srec(None, f=lambda r: r["pf"] / r["gp"])
RECORDS["season_low_pf_pg"] = srec(None, rev=False, f=lambda r: r["pf"] / r["gp"])
RECORDS["season_win_pct"] = srec(None, f=lambda r: (r["w"] + .5 * r["t"]) / r["gp"])
RECORDS["season_loss_pct"] = srec(None, rev=False, f=lambda r: (r["w"] + .5 * r["t"]) / r["gp"])
RECORDS["season_pa_pg"] = srec(None, f=lambda r: r["pa"] / r["gp"])
RECORDS["season_luck"] = srec("luck")
RECORDS["season_unluck"] = srec("luck", rev=False)
RECORDS["season_coach"] = srec("coach")
RECORDS["season_bad_coach"] = srec("coach", rev=False)
RECORDS["season_adds"] = srec("adds")
RECORDS["season_bench"] = srec(None, f=lambda r: r["bench"] / r["gp"])

# streaks across consecutive regular seasons
STREAKS = {}
for k in names:
    seq = []
    for y in YEARS:
        for w in range(1, 20):
            tw = TW.get((y, w, k))
            if tw and tw["kind"] == "reg":
                seq.append(("W" if tw["score"] > tw["opp_score"] else "L" if tw["score"] < tw["opp_score"] else "T", y, w))
    best = {"W": (0, None, None), "L": (0, None, None)}
    i = 0
    while i < len(seq):
        j = i
        while j + 1 < len(seq) and seq[j + 1][0] == seq[i][0]:
            j += 1
        n = j - i + 1
        c = seq[i][0]
        if c in best and n > best[c][0]:
            best[c] = (n, f"{seq[i][1]} wk{seq[i][2]}", f"{seq[j][1]} wk{seq[j][2]}")
        i = j + 1
    STREAKS[k] = {"win": best["W"], "loss": best["L"], "seq": "".join(s[0] for s in seq)}
RECORDS["win_streak"] = sorted([{"key": k, "val": v["win"][0], "from": v["win"][1], "to": v["win"][2]} for k, v in STREAKS.items()], key=lambda r: -r["val"])[:10]
RECORDS["loss_streak"] = sorted([{"key": k, "val": v["loss"][0], "from": v["loss"][1], "to": v["loss"][2]} for k, v in STREAKS.items()], key=lambda r: -r["val"])[:10]

# record progression for highest single-week score
prog, best = [], -1
for t in sorted(singles, key=lambda t: (t["y"], t["week"])):
    if t["score"] > best:
        best = t["score"]
        prog.append(rec_row(t, t["score"]))
RECORDS["high_score_progression"] = prog

# --------------------------------------------------------------------------- all-time per manager

def career(k):
    rows = [r for r in srows if r["key"] == k]
    w = sum(r["w"] for r in rows)
    l = sum(r["l"] for r in rows)
    t = sum(r["t"] for r in rows)
    gp = w + l + t
    apw = sum(r["apw"] for r in rows)
    apl = sum(r["apl"] for r in rows)
    return {
        "key": k, "name": names[k], "seasons": len(rows), "w": w, "l": l, "t": t,
        "pct": r2((w + .5 * t) / gp) if gp else 0,
        "pf": r1(sum(r["pf"] for r in rows)), "pa": r1(sum(r["pa"] for r in rows)),
        "pf_pg": r2(sum(r["pf"] for r in rows) / gp) if gp else 0,
        "pa_pg": r2(sum(r["pa"] for r in rows) / gp) if gp else 0,
        "titles": sum(r["finish"] == 1 for r in rows),
        "runner_up": sum(r["finish"] == 2 for r in rows),
        "sackos": sum(r["finish"] == len(team_by_key(r["y"])) for r in rows),
        "playoffs": sum(r["seed"] <= seasons[r["y"]]["playoff_teams"] for r in rows),
        "po_w": sum(r["po_w"] for r in rows), "po_l": sum(r["po_l"] for r in rows),
        "avg_finish": r2(st.mean(r["finish"] for r in rows)),
        "best_finish": min(r["finish"] for r in rows),
        "ap_pct": r2(apw / (apw + apl)) if apw + apl else 0,
        "luck": r2(sum(r["luck"] for r in rows)),
        "coach": r2(sum(r.get("lineup_pf", 0) for r in rows) / sum(r["opt_pf"] for r in rows)),
        "plob": r1(sum(r["plob"] for r in rows)),
        "plob_pg": r2(sum(r["plob"] for r in rows) / gp),
        "bench_pg": r2(sum(r["bench"] for r in rows) / gp),
        "lineup_lost": sum(r["lineup_lost"] for r in rows),
        "lineup_saved": sum(r["lineup_saved"] for r in rows),
        "perfect": sum(r["perfect"] for r in rows),
        "high": sum(r["high"] for r in rows), "low": sum(r["low"] for r in rows),
        "close_w": sum(r["close_w"] for r in rows), "close_l": sum(r["close_l"] for r in rows),
        "adds": sum(r["adds"] for r in rows), "add_pts": r1(sum(r["add_pts"] for r in rows)),
        "trades": sum(r["trades"] for r in rows), "trade_net": r1(sum(r["trade_net"] for r in rows)),
        "draft_val": r1(sum(r["draft_val"] for r in rows)),
        "draft_z": r2(st.mean(r["draft_z"] for r in rows)),
        "gut_n": sum(r["gut_n"] for r in rows), "gut_right": sum(r["gut_right"] for r in rows),
        "proj_diff_pw": r2(st.mean(r["proj_diff_pw"] for r in rows if r["proj_diff_pw"] is not None)),
        "years": [r["y"] for r in rows],
        "streak_w": STREAKS[k]["win"][0], "streak_l": STREAKS[k]["loss"][0],
    }


CAREER = {k: career(k) for k in names}

# radar percentiles (managers with 3+ seasons define the scale)
RADAR_AXES = [("Draft", "draft_z"), ("Waivers", "add_pts_ps"), ("Trades", "trade_net_ps"),
              ("Lineups", "coach"), ("Scoring", "ap_pct"), ("Clutch", "clutch")]
for c in CAREER.values():
    c["add_pts_ps"] = c["add_pts"] / c["seasons"]
    c["trade_net_ps"] = c["trade_net"] / c["seasons"]
    po = c["po_w"] + c["po_l"]
    close = c["close_w"] + c["close_l"]
    c["clutch"] = ((c["po_w"] + c["close_w"]) / (po + close)) if po + close else 0.5
for name, field in RADAR_AXES:
    vals = sorted(c[field] for c in CAREER.values())
    for c in CAREER.values():
        below = sum(v < c[field] for v in vals)
        c.setdefault("radar", {})[name] = round(100 * below / max(1, len(vals) - 1))

# H2H (regular season + winners bracket)
H2H = defaultdict(lambda: {"w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0, "po_w": 0, "po_l": 0})
for g in GAMES:
    if g["k"] == "consolation":
        continue
    for me, op, sm, so in ((g["a"], g["b"], g["sa"], g["sb"]), (g["b"], g["a"], g["sb"], g["sa"])):
        h = H2H[(me, op)]
        h["w" if sm > so else "l" if sm < so else "t"] += 1
        h["pf"] += sm
        h["pa"] += so
        if g["k"] == "playoff":
            h["po_w" if sm > so else "po_l"] += sm != so
for c in CAREER.values():
    k = c["key"]
    opps = [(o, h) for (m, o), h in H2H.items() if m == k and h["w"] + h["l"] >= 3]
    if opps:
        c["nemesis"] = min(opps, key=lambda x: (x[1]["w"] - x[1]["l"], x[1]["w"]))[0]
        c["victim"] = max(opps, key=lambda x: (x[1]["w"] - x[1]["l"], -x[1]["l"]))[0]

# --------------------------------------------------------------------------- awards & blurbs per season

def pname(pid):
    return PLAYER.get(pid, {}).get("name", str(pid))


def season_awards(y):
    rows = [r for r in srows if r["y"] == y]
    n = len(rows)
    champ = next(r for r in rows if r["finish"] == 1)
    runner = next(r for r in rows if r["finish"] == 2)
    sacko = next(r for r in rows if r["finish"] == n)
    week = [t for t in TW.values() if t["y"] == y and t["kind"] in ("reg", "playoff")]
    hi = max(week, key=lambda t: t["score"])
    lo = min(week, key=lambda t: t["score"])
    # MVP: most starter points for one manager
    mvp = max(((k, pid, started_pts(y, k, pid)[0]) for (yy, k, pid) in APPEAR if yy == y), key=lambda x: x[2])
    adds = [a for a in ADDS if a["y"] == y]
    gem = max(adds, key=lambda a: a["pts"]) if adds else None
    drops = [x for x in DROPS if x["y"] == y and x["to"]]
    regret = max(drops, key=lambda x: x["after"]) if drops else None
    early = [p for p in DRAFT if p["y"] == y and p["rd"] <= 3]
    bust = min(early, key=lambda p: p["val"])
    steal = max([p for p in DRAFT if p["y"] == y], key=lambda p: p["val"])
    trades = [t for t in TRADES if t["y"] == y]
    fleece = max(trades, key=lambda t: t["margin"]) if trades else None
    games = [t for t in TW.values() if t["y"] == y and t["kind"] == "reg" and t["score"] > t["opp_score"] and t["key"]]
    close = min(games, key=lambda t: t["score"] - t["opp_score"])
    blow = max(games, key=lambda t: t["score"] - t["opp_score"])
    a = {
        "champion": champ["key"], "runner_up": runner["key"], "sacko": sacko["key"],
        "top_seed": next(r for r in rows if r["seed"] == 1)["key"],
        "most_pf": max(rows, key=lambda r: r["pf"])["key"],
        "high": rec_row(hi, hi["score"]), "low": rec_row(lo, lo["score"]),
        "mvp": {"key": mvp[0], "pid": mvp[1], "player": pname(mvp[1]), "pts": r1(mvp[2])},
        "gem": gem and {"key": gem["key"], "pid": gem["pid"], "player": pname(gem["pid"]), "pts": gem["pts"], "w": gem["w"]},
        "regret": regret and {"key": regret["key"], "pid": regret["pid"], "player": pname(regret["pid"]),
                              "pts": regret["after"], "to": regret["to"], "w": regret["w"]},
        "bust": {"key": bust["key"], "pid": bust["pid"], "player": pname(bust["pid"]), "rd": bust["rd"], "pk": bust["pk"], "pts": bust["pts"], "val": bust["val"]},
        "steal": {"key": steal["key"], "pid": steal["pid"], "player": pname(steal["pid"]), "rd": steal["rd"], "pk": steal["pk"], "pts": steal["pts"], "val": steal["val"]},
        "fleece": fleece,
        "coach": max(rows, key=lambda r: r["coach"])["key"],
        "bad_coach": min(rows, key=lambda r: r["coach"])["key"],
        "lucky": max(rows, key=lambda r: r["luck"])["key"],
        "unlucky": min(rows, key=lambda r: r["luck"])["key"],
        "tinkerer": max(rows, key=lambda r: r["adds"])["key"],
        "lazy": min(rows, key=lambda r: r["adds"])["key"],
        "bench_king": max(rows, key=lambda r: r["plob"])["key"],
        "nailbiter": rec_row(close, close["score"] - close["opp_score"]),
        "blowout": rec_row(blow, blow["score"] - blow["opp_score"]),
    }
    N = names
    seed = next(r for r in rows if r["key"] == champ["key"])["seed"]
    blurb = (f"{N[champ['key']]} won the {y} title as the #{seed} seed, beating {N[runner['key']]} in the final. "
             f"{N[a['most_pf']]} scored the most points, {N[a['lucky']]} was the luckiest manager "
             f"({SEASON_ROWS[(y, a['lucky'])]['luck']:+.1f} wins vs all-play), and {N[a['unlucky']]} had the worst luck. "
             f"{N[sacko['key']]} finished last. "
             f"Week {hi['week']} saw the high score: {N[hi['key']]} dropped {hi['score']:.1f}.")
    if gem:
        blurb += f" Waiver gem: {pname(gem['pid'])}, {gem['pts']:.0f} starter points for {N[gem['key']]}."
    a["blurb"] = blurb
    return a


AWARDS = {y: season_awards(y) for y in YEARS}

# trash talk lines for the home page
TALK = []
for b in sorted(WORST_BENCHINGS, key=lambda b: -b["gap"])[:12]:
    if b["flipped"] and b["in"]:
        TALK.append(f"{b['y']} week {b['w']}: {names[b['key']]} lost to {names[b['opp']]} {b['score']:.1f}–{b['opp_score']:.1f} "
                    f"with {b['in'][0][0]} ({b['in'][0][2]:.1f}) on the bench. The optimal lineup scores {b['opt']:.1f}.")
for c in sorted(CAREER.values(), key=lambda c: c["luck"])[:2]:
    TALK.append(f"{c['name']} has {c['luck']:+.1f} wins of career luck. The schedule has hated them since {min(c['years'])}.")
for c in sorted(CAREER.values(), key=lambda c: -c["luck"])[:2]:
    TALK.append(f"{c['name']} is {c['luck']:+.1f} wins luckier than their scoring deserves. Frauds are people too.")
for d in sorted(DROPS, key=lambda d: -d["after"])[:4]:
    if d["to"]:
        TALK.append(f"{names[d['key']]} dropped {pname(d['pid'])} in {d['y']} week {d['w']}. "
                    f"He scored {d['after']:.0f} starter points for other teams afterwards, {d['to_pts']:.0f} of them for {names[d['to']]}.")
for t in sorted(TRADES, key=lambda t: -t["margin"])[:3]:
    if t["winner"]:
        loser = t["b"] if t["winner"] == t["a"] else t["a"]
        TALK.append(f"{t['y']}: {names[t['winner']]} fleeced {names[loser]} by {t['margin']:.0f} points in a trade. Check the receipts.")
worst_first = sorted([p for p in DRAFT if p["rd"] == 1], key=lambda p: p["val"])[:2]
for p in worst_first:
    TALK.append(f"{names[p['key']]} took {pname(p['pid'])} at pick {p['ov']} in {p['y']}. That's {p['val']:.0f} points below what that slot usually returns.")

# --------------------------------------------------------------------------- write: league.json

mgr_order = sorted(names, key=lambda k: (-CAREER[k]["seasons"], -CAREER[k]["pct"]))


def srow_out(r):
    keep = ["y", "key", "team", "w", "l", "t", "gp", "seed", "finish", "apw", "apl", "ap_seed", "opt_w", "opt_l", "opt_seed",
            "lineup_lost", "lineup_saved", "perfect", "high", "low", "close_w", "close_l", "po_w", "po_l", "adds", "trades",
            "draft_slot", "draft_grade", "gut_n", "gut_right", "zero_starts", "note"]
    o = {k: r[k] for k in keep}
    for k in ("pf", "pa", "opt_pf", "bench", "plob", "add_pts", "trade_net", "draft_val", "draft_pts"):
        o[k] = r1(r[k])
    for k in ("ap_pct", "xw", "luck", "coach", "draft_z", "proj_diff_pw"):
        o[k] = r2(r[k])
    o["pos_lost"] = r["pos_lost"]
    return o


league = {
    "name": seasons[YEARS[-1]]["league_name"],
    "years": YEARS,
    "managers": [{"key": k, "name": names[k], "years": CAREER[k]["years"],
                  "teams": {y: team_name[(y, k)] for y in CAREER[k]["years"]},
                  "notes": {y: NOTES[str(y)][k] for y in CAREER[k]["years"] if k in NOTES.get(str(y), {})}}
                 for k in mgr_order],
    "career": [CAREER[k] for k in mgr_order],
    "seasons": [srow_out(r) for r in sorted(srows, key=lambda r: (r["y"], r["finish"]))],
    "awards": AWARDS,
    "games": [{k: (r2(v) if isinstance(v, float) else v) for k, v in g.items()} for g in GAMES],
    "h2h": {f"{a}|{b}": {k: (r1(v) if isinstance(v, float) else v) for k, v in h.items()} for (a, b), h in H2H.items()},
    "records": RECORDS,
    "streaks": STREAKS,
    "talk": TALK,
    "reg_weeks": REG,
    "slots": SLOTS,
    "lineup_lost": sorted([b for b in WORST_BENCHINGS if b["flipped"]], key=lambda b: -b["gap"]),
    "worst_benchings": sorted(WORST_BENCHINGS, key=lambda b: -b["gap"])[:40],
}

# league-wide trend per season
trend = []
for y in YEARS:
    sc = [t["score"] for t in TW.values() if t["y"] == y and t["kind"] == "reg"]
    pos_pts = Counter()
    for t in TW.values():
        if t["y"] == y and t["kind"] == "reg":
            for p in t["lineup"]:
                if p["slot"] not in NON_STARTER:
                    pos_pts[p["pos"]] += p["pts"]
    rows = [r for r in srows if r["y"] == y]
    trend.append({"y": y, "avg": r2(st.mean(sc)), "median": r2(st.median(sc)), "max": max(sc), "min": min(sc),
                  "sd": r2(st.pstdev(sc)), "adds": sum(r["adds"] for r in rows), "trades": sum(r["trades"] for r in rows),
                  "parity": r2(st.pstdev([(r["w"] + .5 * r["t"]) / r["gp"] for r in rows])),
                  "coach": r2(st.mean(r["coach"] for r in rows)),
                  "pos_share": {p: r1(100 * v / sum(pos_pts.values())) for p, v in pos_pts.items()}})
league["trend"] = trend
dump(OUT / "league.json", league)

# --------------------------------------------------------------------------- seasons/<y>.json + box scores

for y in YEARS:
    keys = [r["key"] for r in srows if r["y"] == y]
    weeks = sorted({t["week"] for t in TW.values() if t["y"] == y})
    regw = [w for w in weeks if any(TW.get((y, w, k), {}).get("kind") == "reg" for k in keys)]
    # bump chart: rank by cumulative wins then PF after each reg week
    bump = {k: [] for k in keys}
    cum = {k: [0, 0.0] for k in keys}
    for w in regw:
        for k in keys:
            t = TW[(y, w, k)]
            cum[k][0] += (t["score"] > t["opp_score"]) + 0.5 * (t["score"] == t["opp_score"])
            cum[k][1] += t["score"]
        order = sorted(keys, key=lambda k: (-cum[k][0], -cum[k][1]))
        for i, k in enumerate(order):
            bump[k].append(i + 1)
    week_rows = {k: [{"w": w, "s": TW[(y, w, k)]["score"], "o": TW[(y, w, k)]["opp"], "os": TW[(y, w, k)]["opp_score"],
                      "opt": TW[(y, w, k)]["optimal"], "kind": TW[(y, w, k)]["kind"]}
                     for w in weeks if (y, w, k) in TW] for k in keys}
    season = {
        "year": y, "reg_weeks": REG[y], "playoff_teams": seasons[y]["playoff_teams"], "slots": SLOTS[y],
        "rows": [srow_out(SEASON_ROWS[(y, k)]) for k in keys],
        "awards": AWARDS[y], "bump": bump, "weeks": week_rows, "swap": SWAP[y],
        "games": [g for g in league["games"] if g["y"] == y],
        "draft": [p for p in DRAFT if p["y"] == y],
        "adds": sorted([a for a in ADDS if a["y"] == y], key=lambda a: -a["pts"])[:25],
        "drops": sorted([d for d in DROPS if d["y"] == y and d["to"]], key=lambda d: -d["after"])[:15],
        "trades": [t for t in TRADES if t["y"] == y],
        "players": {},
    }
    pids = {p["pid"] for p in season["draft"]} | {a["pid"] for a in season["adds"]} | {d["pid"] for d in season["drops"]}
    for t in season["trades"]:
        pids |= {x["pid"] for x in t["a_got"] + t["b_got"]}
    season["players"] = {pid: PLAYER[pid] for pid in pids if pid in PLAYER}
    dump(OUT / "seasons" / f"{y}.json", season)

    box = {}
    for w in weeks:
        for k in keys:
            t = TW.get((y, w, k))
            if not t:
                continue
            box[f"{w}|{k}"] = [[p["name"], p["pos"], p["slot"], p["pts"], p["proj"], p["id"] in t["opt_ids"], p["id"]]
                               for p in t["lineup"]]
    dump(OUT / "seasons" / f"{y}-box.json", box)

# --------------------------------------------------------------------------- draft.json / moves.json

dump(OUT / "draft.json", {"picks": DRAFT, "expected": {ov: r1(v) for ov, v in EXPECTED.items()},
                          "players": {p["pid"]: PLAYER.get(p["pid"]) for p in DRAFT}})

waiver_mgr = []
for k in names:
    mine = [a for a in ADDS if a["key"] == k]
    if not mine:
        continue
    hits = [a for a in mine if a["starts"] >= 3]
    waiver_mgr.append({"key": k, "adds": len(mine), "pts": r1(sum(a["pts"] for a in mine)),
                       "per_add": r2(sum(a["pts"] for a in mine) / len(mine)), "hits": len(hits),
                       "hit_rate": r2(len(hits) / len(mine)), "seasons": CAREER[k]["seasons"],
                       "regret": r1(sum(d["after"] for d in DROPS if d["key"] == k))})
by_week = defaultdict(list)
for a in ADDS:
    by_week[a["w"]].append(a["pts"])
moves = {
    "top_adds": sorted(ADDS, key=lambda a: -a["pts"])[:60],
    "drops": sorted([d for d in DROPS if d["to"]], key=lambda d: -d["after"])[:60],
    "trades": sorted(TRADES, key=lambda t: (t["y"], t["w"])),
    "waiver_mgr": waiver_mgr,
    "add_timing": [{"w": w, "n": len(v), "avg": r2(st.mean(v))} for w, v in sorted(by_week.items()) if w > 0],
    "streamers": sorted([{"key": k, "n": sum(1 for a in ADDS if a["key"] == k and PLAYER.get(a["pid"], {}).get("pos") in ("D/ST", "K")),
                          "pts": r1(sum(a["pts"] for a in ADDS if a["key"] == k and PLAYER.get(a["pid"], {}).get("pos") in ("D/ST", "K")))}
                         for k in names], key=lambda r: -r["n"]),
}
pids = {a["pid"] for a in moves["top_adds"]} | {d["pid"] for d in moves["drops"]}
for t in TRADES:
    pids |= {x["pid"] for x in t["a_got"] + t["b_got"]}
moves["players"] = {pid: PLAYER.get(pid) for pid in pids}
dump(OUT / "moves.json", moves)

# --------------------------------------------------------------------------- players

PLAYERS_OUT = {}
for (y, k, pid), apps in APPEAR.items():
    p = PLAYERS_OUT.setdefault(pid, {"id": pid, **PLAYER[pid], "stints": [], "draft": [], "adds": [], "drops": [],
                                     "trades": [], "weekly": []})
    sp = sum(pt for w, pt, s, kind, _ in apps if s not in NON_STARTER and kind in ("reg", "playoff"))
    bp = sum(pt for w, pt, s, kind, _ in apps if s == "BE" and kind in ("reg", "playoff"))
    starts = sum(1 for w, pt, s, kind, _ in apps if s not in NON_STARTER and kind in ("reg", "playoff"))
    p["stints"].append({"y": y, "key": k, "weeks": len(apps), "starts": starts, "start_pts": r1(sp), "bench_pts": r1(bp),
                        "first": min(a[0] for a in apps), "last": max(a[0] for a in apps)})
    for w, pt, s, kind, proj in apps:
        p["weekly"].append([y, w, k, pt, s, proj])
for d in DRAFT:
    PLAYERS_OUT.setdefault(d["pid"], {"id": d["pid"], **PLAYER[d["pid"]], "stints": [], "draft": [], "adds": [], "drops": [], "trades": [], "weekly": []})
    PLAYERS_OUT[d["pid"]]["draft"].append(d)
for a in ADDS:
    if a["pid"] in PLAYERS_OUT:
        PLAYERS_OUT[a["pid"]]["adds"].append(a)
for d in DROPS:
    if d["pid"] in PLAYERS_OUT:
        PLAYERS_OUT[d["pid"]]["drops"].append(d)
for t in TRADES:
    for side, got in (("a", t["a_got"]), ("b", t["b_got"])):
        for x in got:
            if x["pid"] in PLAYERS_OUT:
                PLAYERS_OUT[x["pid"]]["trades"].append({"y": t["y"], "w": t["w"], "to": t[side],
                                                         "from": t["b"] if side == "a" else t["a"], "pts": x["pts"]})

# curse: owner win% in reg weeks the player started vs that owner's overall win% that season
for pid, p in PLAYERS_OUT.items():
    w = l = 0
    base = []
    for y, wk, k, pt, s, proj in p["weekly"]:
        t = TW[(y, wk, k)]
        if s in NON_STARTER or t["kind"] != "reg":
            continue
        won = t["score"] > t["opp_score"]
        w += won
        l += not won
        r = SEASON_ROWS[(y, k)]
        base.append((r["w"] + .5 * r["t"]) / r["gp"])
    p["start_w"], p["start_l"] = w, l
    p["curse"] = r2((w / (w + l)) - st.mean(base)) if w + l >= 8 else None
    p["managers"] = len({s["key"] for s in p["stints"]})
    p["total_start_pts"] = r1(sum(s["start_pts"] for s in p["stints"]))
    p["total_starts"] = sum(s["starts"] for s in p["stints"])
    p["years"] = sorted({s["y"] for s in p["stints"]} | {d["y"] for d in p["draft"]})
    p["weekly"].sort()

index = [{"id": p["id"], "n": p["name"], "p": p["pos"], "t": p.get("nfl"), "m": p["managers"], "pts": p["total_start_pts"],
          "st": p["total_starts"], "y": p["years"], "c": p["curse"]} for p in PLAYERS_OUT.values()]
index.sort(key=lambda x: -(x["pts"] or 0))
dump(OUT / "players" / "index.json", index)
shards = defaultdict(dict)
for pid, p in PLAYERS_OUT.items():
    shards[abs(pid) % 64][pid] = p
for s, obj in shards.items():
    dump(OUT / "players" / f"{s}.json", obj)

# --------------------------------------------------------------------------- managers/<key>.json

league_nfl = Counter()
for t in TW.values():
    if t["kind"] == "reg":
        for p in t["lineup"]:
            if p["slot"] not in NON_STARTER and p.get("nfl"):
                league_nfl[p["nfl"]] += p["pts"]
league_nfl_total = sum(league_nfl.values())

# first time each manager owned each player (for "ex factor")
first_owned = {}
for (y, w, k), t in sorted(TW.items()):
    for p in t["lineup"]:
        first_owned.setdefault((k, p["id"]), (y, w))

for k in names:
    my_tw = sorted([t for t in TW.values() if t["key"] == k], key=lambda t: (t["y"], t["week"]))
    reg = [t for t in my_tw if t["kind"] == "reg"]
    # most-started players
    pl = defaultdict(lambda: {"pts": 0.0, "starts": 0, "weeks": 0, "years": set()})
    for t in my_tw:
        if not counting(t):
            continue
        for p in t["lineup"]:
            x = pl[p["id"]]
            x["weeks"] += 1
            x["years"].add(t["y"])
            if p["slot"] not in NON_STARTER:
                x["pts"] += p["pts"]
                x["starts"] += 1
    top_players = sorted([{"pid": pid, "name": PLAYER[pid]["name"], "pos": PLAYER[pid]["pos"], "pts": r1(v["pts"]),
                           "starts": v["starts"], "weeks": v["weeks"], "years": sorted(v["years"])}
                          for pid, v in pl.items()], key=lambda x: -x["pts"])
    # NFL homerism
    nfl = Counter()
    for t in reg:
        for p in t["lineup"]:
            if p["slot"] not in NON_STARTER and p.get("nfl"):
                nfl[p["nfl"]] += p["pts"]
    tot = sum(nfl.values()) or 1
    homer = sorted([{"team": tm, "share": r1(100 * v / tot), "league": r1(100 * league_nfl[tm] / league_nfl_total),
                     "lift": r2((v / tot) / (league_nfl[tm] / league_nfl_total))} for tm, v in nfl.items()],
                   key=lambda x: -x["share"])
    # tilt: adds and coach rating in week after a loss vs after a win
    after = {"W": {"adds": [], "coach": []}, "L": {"adds": [], "coach": []}}
    for prev, cur in zip(reg, reg[1:]):
        if prev["y"] != cur["y"]:
            continue
        res = "W" if prev["score"] > prev["opp_score"] else "L"
        after[res]["adds"].append(ADDS_BY.get((cur["y"], cur["week"], k), 0) + ADDS_BY.get((cur["y"], cur["week"] - 1, k), 0) * 0)
        if cur["optimal"]:
            after[res]["coach"].append(cur["lineup_score"] / cur["optimal"])
    tilt = {res: {"adds": r2(st.mean(v["adds"])) if v["adds"] else None, "coach": r2(st.mean(v["coach"])) if v["coach"] else None}
            for res, v in after.items()}
    # weekly rank distribution
    ranks = Counter()
    for t in reg:
        week_scores = sorted([x["score"] for x in TW.values() if x["y"] == t["y"] and x["week"] == t["week"] and x["kind"] == "reg"], reverse=True)
        ranks[week_scores.index(t["score"]) + 1] += 1
    # ex factor: points scored against me by players I previously owned
    ex = defaultdict(float)
    for t in reg:
        opp_t = TW[(t["y"], t["week"], t["opp"])]
        for p in opp_t["lineup"]:
            fo = first_owned.get((k, p["id"]))
            if p["slot"] not in NON_STARTER and fo and fo < (t["y"], t["week"]):
                ex[p["id"]] += p["pts"]
    gut = GUT[k]
    gut_out = {"n": len(gut), "right": sum(g["right"] for g in gut),
               "best": [[g["start"]["name"], g["start"]["pts"], g["over"]["name"], g["over"]["pts"]]
                        for g in sorted([g for g in gut if g["right"]], key=lambda g: -(g["start"]["pts"] - g["over"]["pts"]))[:5]],
               "worst": [[g["start"]["name"], g["start"]["pts"], g["over"]["name"], g["over"]["pts"]]
                         for g in sorted([g for g in gut if not g["right"]], key=lambda g: g["start"]["pts"] - g["over"]["pts"])[:5]]}
    draft_pos = Counter(p["pos"] for p in DRAFT if p["key"] == k and p["rd"] <= 5)
    first_k = [p["rd"] for p in DRAFT if p["key"] == k and p["pos"] == "K"]
    first_d = [p["rd"] for p in DRAFT if p["key"] == k and p["pos"] == "D/ST"]
    out = {
        "key": k, "name": names[k], "career": CAREER[k],
        "seasons": [srow_out(SEASON_ROWS[(y, k)]) for y in CAREER[k]["years"]],
        "teams": {y: team_name[(y, k)] for y in CAREER[k]["years"]},
        "weekly": [{"y": t["y"], "w": t["week"], "s": t["score"], "os": t["opp_score"], "o": t["opp"], "opt": t["optimal"],
                    "kind": t["kind"]} for t in my_tw],
        "h2h": {o: {kk: (r1(v) if isinstance(v, float) else v) for kk, v in h.items()} for (m, o), h in H2H.items() if m == k},
        "top_players": top_players[:30],
        "homer": homer[:12],
        "tilt": tilt,
        "ranks": [ranks.get(i, 0) for i in range(1, 11)],
        "ex": sorted([{"pid": pid, "name": PLAYER[pid]["name"], "pts": r1(v)} for pid, v in ex.items()], key=lambda x: -x["pts"])[:10],
        "gut": gut_out,
        "draft_pos": dict(draft_pos), "first_k": r1(st.mean(first_k)) if first_k else None,
        "first_dst": r1(st.mean(first_d)) if first_d else None,
        "draft": [p for p in DRAFT if p["key"] == k],
        "adds": sorted([a for a in ADDS if a["key"] == k], key=lambda a: -a["pts"])[:25],
        "drops": sorted([d for d in DROPS if d["key"] == k and d["to"]], key=lambda d: -d["after"])[:15],
        "trades": [t for t in TRADES if k in (t["a"], t["b"])],
        "lineup_lost": [b for b in WORST_BENCHINGS if b["key"] == k and b["flipped"]],
        "streak_seq": STREAKS[k]["seq"],
        "players": {},
    }
    pids = {p["pid"] for p in out["draft"]} | {a["pid"] for a in out["adds"]} | {d["pid"] for d in out["drops"]}
    for t in out["trades"]:
        pids |= {x["pid"] for x in t["a_got"] + t["b_got"]}
    out["players"] = {pid: PLAYER.get(pid) for pid in pids}
    dump(OUT / "managers" / f"{k}.json", out)

# --------------------------------------------------------------------------- summary
print(f"Built {len(YEARS)} seasons, {len(names)} managers, {len(GAMES)} games, {len(ADDS)} adds, "
      f"{len(DROPS)} drops, {len(TRADES)} trades, {len(PLAYERS_OUT)} players")
for c in sorted(CAREER.values(), key=lambda c: -c["pct"]):
    print(f"  {c['name']:<8} {c['w']:>3}-{c['l']:<3} {c['pct']:.3f}  titles {c['titles']}  luck {c['luck']:+.1f}  "
          f"coach {c['coach']:.3f}  draft {c['draft_val']:+.0f}  waiver {c['add_pts']:.0f}  trades {c['trade_net']:+.0f}")
