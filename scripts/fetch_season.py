"""Pull one season of an ESPN fantasy football league into data/raw/<year>.json.

Usage: python scripts/fetch_season.py 2025
Reads ESPN_S2 and SWID from .env (never printed).
"""
import hashlib
import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from espn_api.football import League

LEAGUE_ID = 81072484
ROOT = Path(__file__).resolve().parent.parent
BENCH_SLOTS = {"BE", "IR"}


def owner_hash(x):
    """One-way id so raw ESPN member ids (one is the SWID cookie) never get committed."""
    return "o_" + hashlib.sha256(str(x).strip("{}").upper().encode()).hexdigest()[:12] if x else x


def owner_info(team):
    """Return (owner_id, owner_name) for a team. Owner id is the ESPN SWID-style GUID."""
    owners = getattr(team, "owners", None) or []
    if not owners:
        return None, None
    o = owners[0]
    if isinstance(o, dict):
        name = (o.get("firstName") or o.get("displayName") or "").split(" ")[0]  # first names only
        return owner_hash(o.get("id")), name
    return owner_hash(o), str(o)


def main():
    year = int(sys.argv[1]) if len(sys.argv) > 1 else 2025
    load_dotenv(ROOT / ".env")
    s2, swid = os.getenv("ESPN_S2"), os.getenv("SWID")
    if not s2 or not swid:
        sys.exit("Missing ESPN_S2 / SWID in .env")

    league = League(league_id=LEAGUE_ID, year=year, espn_s2=s2, swid=swid)
    reg_weeks = league.settings.reg_season_count
    # NFL scoring weeks (playoff matchups can span 2 weeks, so don't count matchup periods)
    mp = {int(k): v for k, v in league.settings.matchup_periods.items()}
    week_to_mp = {w: k for k, ws in mp.items() for w in ws}
    last_week = max(week_to_mp) if year < 2026 else min(league.current_week, max(week_to_mp))

    teams = []
    for t in league.teams:
        oid, oname = owner_info(t)
        teams.append({
            "team_id": t.team_id,
            "team_name": t.team_name,
            "owner_id": oid,
            "owner_name": oname,
            "all_owners": [owner_hash(o) if isinstance(o, str) else
                           {"id": owner_hash(o.get("id")), "firstName": o.get("firstName")}
                           for o in (t.owners or [])],
            "wins": t.wins, "losses": t.losses, "ties": t.ties,
            "points_for": round(t.points_for, 2), "points_against": round(t.points_against, 2),
            "standing": t.standing, "final_standing": t.final_standing,
            "division": getattr(t, "division_name", None), "logo": getattr(t, "logo_url", None),
            "acquisitions": getattr(t, "acquisitions", None), "drops": getattr(t, "drops", None),
            "trades": getattr(t, "trades", None), "streak": f"{getattr(t, 'streak_type', '')}{getattr(t, 'streak_length', '')}",
            "playoff_pct": getattr(t, "playoff_pct", None),
            "roster_end": [{"id": r.playerId, "name": r.name, "pos": r.position, "acq": getattr(r, "acquisitionType", None),
                            "total": round(r.total_points or 0, 2)} for r in t.roster],
        })

    matchups = []
    for week in range(1, last_week + 1):
        try:
            boxes = league.box_scores(week)
        except Exception as e:
            print(f"  week {week}: box scores unavailable ({type(e).__name__})")
            continue
        period = week_to_mp.get(week)
        for b in boxes:
            if not b.home_team or not b.away_team:  # bye
                continue
            def side(team, total, lineup):
                starters = [p for p in lineup if p.slot_position not in BENCH_SLOTS]
                return {"team_id": team.team_id,
                        "score": round(sum(p.points for p in starters), 2),  # this NFL week only
                        "matchup_total": round(total, 2),  # whole matchup (2-week playoff rounds)
                        "bench": round(sum(p.points for p in lineup if p.slot_position == "BE"), 2),
                        "lineup": [{"id": p.playerId, "name": p.name, "pos": p.position, "slot": p.slot_position,
                                    "pts": round(p.points, 2), "proj": round(p.projected_points or 0, 2),
                                    "elig": getattr(p, "eligibleSlots", []), "nfl": getattr(p, "proTeam", None),
                                    "opp": getattr(p, "pro_opponent", None), "injury": getattr(p, "injuryStatus", None),
                                    "played": getattr(p, "game_played", None)} for p in lineup]}
            matchups.append({
                "week": week,
                "matchup_period": period,
                "period_weeks": mp.get(period, [week]),
                "playoff": period > reg_weeks,
                "tier": b.matchup_type,  # NONE / WINNERS_BRACKET / LOSERS_CONSOLATION_LADDER / ...
                "home": side(b.home_team, b.home_score, b.home_lineup),
                "away": side(b.away_team, b.away_score, b.away_lineup),
            })

    draft = [{"round": p.round_num, "pick": p.round_pick, "team_id": p.team.team_id,
              "player_id": p.playerId, "player": p.playerName,
              "keeper": getattr(p, "keeper_status", False), "bid": getattr(p, "bid_amount", 0)}
             for p in league.draft]

    # Season fantasy points for drafted players (for draft hits/misses)
    ids = [d["player_id"] for d in draft]
    totals = {}
    for i in range(0, len(ids), 50):
        players = league.player_info(playerId=ids[i:i + 50]) or []
        if not isinstance(players, list):
            players = [players]
        for pl in players:
            totals[pl.playerId] = {"pos": pl.position, "season_pts": round(pl.total_points or 0, 2)}
    for d in draft:
        d.update(totals.get(d["player_id"], {}))

    # Transactions: waiver claims, free-agent adds, drops, trades (executed only)
    pmap = league.player_map
    pname = lambda pid: pmap.get(pid) or str(pid)
    transactions, seen = [], set()
    for wk in range(0, last_week + 1):
        data = league.espn_request.league_get(params={"view": "mTransactions2", "scoringPeriodId": wk})
        for t in data.get("transactions", []):
            if t.get("status") != "EXECUTED" or t["id"] in seen:
                continue
            if t.get("type") not in ("WAIVER", "FREEAGENT", "TRADE_ACCEPT", "TRADE_UPHOLD"):
                continue
            seen.add(t["id"])
            transactions.append({
                "id": t["id"], "type": t["type"], "week": t.get("scoringPeriodId"),
                "date": t.get("processDate") or t.get("proposedDate"),
                "team_id": t.get("teamId"), "bid": t.get("bidAmount", 0),
                "items": [{"type": i.get("type"), "player_id": i.get("playerId"), "player": pname(i.get("playerId")),
                           "from": i.get("fromTeamId"), "to": i.get("toTeamId")} for i in t.get("items", [])],
            })
    transactions.sort(key=lambda t: t["date"] or 0)

    out = {"year": year, "league_name": league.settings.name, "reg_season_weeks": reg_weeks,
           "playoff_teams": league.settings.playoff_team_count,
           "settings": {k: v for k, v in vars(league.settings).items() if isinstance(v, (int, float, str, bool, list, dict))},
           "teams": teams, "matchups": matchups, "draft": draft, "transactions": transactions}
    path = ROOT / "data" / "raw" / f"{year}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, indent=1))

    # Summary for review
    print(f"\n{league.settings.name} — {year}  ({len(teams)} teams, {reg_weeks} reg-season weeks)")
    print(f"{'Fin':>3} {'Team':<28} {'Owner':<22} {'W-L-T':<8} {'PF':>8} {'PA':>8}")
    for t in sorted(teams, key=lambda t: t["final_standing"] or t["standing"]):
        print(f"{t['final_standing'] or '-':>3} {t['team_name'][:28]:<28} {str(t['owner_name'])[:22]:<22} "
              f"{t['wins']}-{t['losses']}-{t['ties']:<4} {t['points_for']:>8} {t['points_against']:>8}")
    print(f"\nMatchups: {len(matchups)}  |  Draft picks: {len(draft)}  |  "
          f"Drafted players w/ season pts: {sum('season_pts' in d for d in draft)}")
    print("First 5 picks:", ", ".join(f"{d['player']} ({d.get('season_pts')})" for d in draft[:5]))
    # Pickup value = points the player scored in that team's starting lineup after the add
    from collections import Counter
    print("Transactions:", dict(Counter(t["type"] for t in transactions)))
    started = {}
    for m in matchups:
        for side in (m["home"], m["away"]):
            for pl in side["lineup"]:
                if pl["slot"] not in BENCH_SLOTS:
                    started.setdefault((side["team_id"], pl["id"]), []).append((m["week"], pl["pts"]))
    names = {t["team_id"]: t["team_name"] for t in teams}
    adds = []
    for t in transactions:
        if t["type"] not in ("WAIVER", "FREEAGENT"):
            continue
        for i in t["items"]:
            if i["type"] == "ADD":
                pts = sum(p for w, p in started.get((i["to"], i["player_id"]), []) if w >= (t["week"] or 0))
                adds.append((round(pts, 1), i["player"], names.get(i["to"]), t["type"], t["week"], t["bid"]))
    print("Top pickups (pts as starter after add):")
    for a in sorted(adds, reverse=True)[:8]:
        print(f"  {a[0]:>6}  {a[1]:<22} {a[2]:<26} {a[3]:<9} wk{a[4]} ${a[5]}")
    print(f"Saved {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
