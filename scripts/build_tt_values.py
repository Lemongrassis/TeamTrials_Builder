#!/usr/bin/env python3
"""Expected Team Trials value of every skill, per running style x race category.

Team Trials pays points for EVERY skill activation (base score, before the
match-wide multipliers): white / green / inherited unique 500, gold and evolved
(pink) 1200, own unique 1500-3000 by star tier and level. So a horse is worth,
skill-wise, the sum over its own skills of

    points(skill) x P(activates | style, category) x wit_check

This script computes P(activates) without the wit check (the app applies it,
because the assumed Wit is a user setting). Model, after uma-consult's ttplan:

  * position: each style runs in a band of the 12-horse field
    (Front 0-12%, Pace 12-45%, Late 45-75%, End 75-100%); order / order_rate
    conditions are the share of that band that satisfies them;
  * course geometry (phase, corner, straight, final corner, remaining metres,
    slopes, course length, track, rotation): the share of the category's
    courses on which a metre satisfying every geometric clause exists;
  * environment: season / weather / ground frequencies of Team Trials
    (uma.guide, Mango & Ruben);
  * opponents (overtakes, blocks, nearby runners, duels): 0.6 and tagged
    "field" - these cannot be known without running races;
  * not rushed: 1 - rush chance at the assumed Wit;
  * '@' alternatives and several condition groups: the best one counts.

Inputs  data/raw/skills.raw.json, racetracks.raw.json, evolutions.raw.json,
        races.raw.json, character-cards.raw.json
Output  public/data/tt_values.json
"""
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "public", "data")

STYLES = ["front", "pace", "late", "end"]
CATS = ["sprint", "mile", "medium", "long", "dirt"]
STYLE_INT = {"front": 1, "pace": 2, "late": 3, "end": 4}
DIST_INT = {"sprint": 1, "mile": 2, "medium": 3, "long": 4}
BAND = {"front": (0, 12), "pace": (12, 45), "late": (45, 75), "end": (75, 100)}

# Team Trials environment (uma.guide "How consistent are Team Trials track features")
SEASON = {1: .2, 2: .2, 3: .2, 4: .2, 5: .2}  # spring 40% = spring + sakura
WEATHER = {1: .59, 2: .30, 3: .10, 4: .01}
GROUND = {1: .77, 2: .12, 3: .06, 4: .05}
# Typical TT stats (uma.moe top TT profiles, Grandmasters medians) for base_* thresholds
STATS = {
    "sprint": (1504, 565, 1226, 821, 1220), "mile": (1500, 668, 1214, 729, 1208),
    "medium": (1476, 853, 1198, 729, 1184), "long": (1440, 1003, 1086, 675, 1142),
    "dirt": (1500, 653, 1201, 843, 1174),
}
WIT = 1200  # only for the rush chance inside conditions; the wit check itself is applied in the app

FIELD = ("overtake", "change_order", "blocked", "near", "bashin", "behind", "surrounded", "infront", "compete",
         "is_move_lane", "visiblehorse", "same_skill", "running_style_count", "running_style_equal", "temptation_opponent",
         "distance_diff", "is_temptation", "is_other_character", "is_popularity_top")
GEO = {"phase", "distance_rate", "remain_distance", "corner", "is_finalcorner", "is_last_straight", "straight",
       "slope", "rotation", "is_basis_distance", "course_distance", "track_id", "is_finalcorner_laterhalf",
       "phase_firsthalf", "phase_laterhalf", "phase_firstquarter", "straight_front_type"}
# "fires at a random point of <segment>" - true when the course has that kind of segment
EXISTS = {
    "corner_random": "corner", "all_corner_random": "corner", "is_finalcorner_random": "corner",
    "phase_corner_random": "corner", "straight_random": "straight", "phase_straight_random": "straight",
    "last_straight_random": "straight", "phase_latter_half_straight_random": "straight",
    "phase_first_half_straight_random": "straight", "up_slope_random": "up", "up_slope_random_later_half": "up",
    "down_slope_random": "down",
}

TERM = re.compile(r"^([a-z_0-9]+)(==|!=|>=|<=|>|<)(-?\d+)$")


def load(name):
    with open(os.path.join(RAW, name), encoding="utf-8") as f:
        return json.load(f)


def cmp(op, a, b):
    return {">=": a >= b, ">": a > b, "<=": a <= b, "<": a < b, "==": a == b, "!=": a != b}[op]


def race_stat(x):
    return x if x <= 1200 else 1200 + (x - 1200) / 2


def rush(wit):
    return min(1.0, (6.5 / math.log10(.1 * race_stat(wit) + 1)) ** 2 / 100)


# ------------------------------------------------------------------ courses
def tt_courses():
    """JRA courses (tracks 10001-10010) by TT category; each course equally likely."""
    out = {c: [] for c in CATS}
    for t in load("racetracks.raw.json"):
        tid = int(t["id"])
        if not 10001 <= tid <= 10010:
            continue
        for c in t["courses"]:
            c = dict(c, track=tid)
            if c["terrain"] == 2:
                out["dirt"].append(c)
            elif c["distance"] in (1, 2, 3, 4):
                out[CATS[c["distance"] - 1]].append(c)
    return out


COURSES = tt_courses()
DIRT_DIST = {}
for _c in COURSES["dirt"]:
    DIRT_DIST[_c["distance"]] = DIRT_DIST.get(_c["distance"], 0) + 1
_n = sum(DIRT_DIST.values()) or 1
DIRT_DIST = {k: v / _n for k, v in DIRT_DIST.items()}


def geo_val(c, k, m):
    D = c["length"]
    if k == "phase":
        return 0 if m < D / 6 else 1 if m < 2 * D / 3 else 2 if m < 5 * D / 6 else 3
    if k in ("phase_firsthalf", "phase_laterhalf", "phase_firstquarter"):
        # the phase id while inside the first half / later half / first quarter of that phase, else -1
        edges = [0, D / 6, 2 * D / 3, 5 * D / 6, D]
        ph = 0 if m < edges[1] else 1 if m < edges[2] else 2 if m < edges[3] else 3
        lo, hi = edges[ph], edges[ph + 1]
        frac = (m - lo) / (hi - lo)
        inside = frac < .5 if k == "phase_firsthalf" else frac >= .5 if k == "phase_laterhalf" else frac < .25
        return ph if inside else -1
    if k == "distance_rate":
        return m / D * 100
    if k == "remain_distance":
        return D - m
    if k == "corner":
        return next((x["number"] for x in c.get("corners", []) if x["start"] <= m < x["end"]), 0)
    if k in ("is_finalcorner", "is_finalcorner_laterhalf"):
        cs = c.get("corners", [])
        if not cs:
            return 0
        fc = max(cs, key=lambda x: x["start"])
        if k == "is_finalcorner":
            return int(m >= fc["start"])
        return int(m >= (fc["start"] + fc["end"]) / 2)
    if k == "is_last_straight":
        st = c.get("straights", [])
        return int(bool(st) and st[-1]["start"] <= m)
    if k == "straight":
        return int(any(x["start"] <= m < x["end"] for x in c.get("straights", [])))
    if k == "straight_front_type":
        return next((x.get("frontType", 0) for x in c.get("straights", []) if x["start"] <= m < x["end"]), 0)
    if k == "slope":
        sl = next((x["slope"] for x in c.get("slopes", []) if x["start"] <= m < x["end"]), 0)
        return 1 if sl > 0 else 2 if sl < 0 else 0
    if k == "rotation":
        return c.get("turn", 1)
    if k == "is_basis_distance":
        return int(D % 400 == 0)
    if k == "course_distance":
        return D
    if k == "track_id":
        return c["track"]
    return None


def has_segment(c, kind):
    if kind == "corner":
        return bool(c.get("corners"))
    if kind == "straight":
        return bool(c.get("straights"))
    if kind == "up":
        return any(x["slope"] > 0 for x in c.get("slopes", []))
    return any(x["slope"] < 0 for x in c.get("slopes", []))


_GEO_CACHE = {}


def geo_frac(clauses, exists, cat):
    key = (tuple(clauses), tuple(sorted(exists)), cat)
    if key in _GEO_CACHE:
        return _GEO_CACHE[key]
    cs = COURSES[cat]
    if not cs or (not clauses and not exists):
        _GEO_CACHE[key] = 1.0
        return 1.0
    ok = 0
    for c in cs:
        if not all(has_segment(c, k) for k in exists):
            continue
        if not clauses:
            ok += 1
            continue
        for m in range(0, c["length"], 10):
            if all(cmp(op, geo_val(c, k, m), v) for k, op, v in clauses):
                ok += 1
                break
    r = ok / len(cs)
    _GEO_CACHE[key] = r
    return r


# ------------------------------------------------------------------ position bands
def band_frac(op, v, band, as_order=False):
    lo, hi = band
    xs = [lo + (hi - lo) * (i + .5) / 40 for i in range(40)]
    if as_order:
        xs = [min(12, int(r / 100 * 12) + 1) for r in xs]
    return sum(1 for x in xs if cmp(op, x, v)) / 40


# ------------------------------------------------------------------ one clause
def clause(k, op, v, style, cat):
    """(probability, tag) of a non-geometric clause."""
    band = BAND[style]
    if k == "running_style":
        return float(cmp(op, STYLE_INT[style], v)), ""
    if k == "distance_type":
        if cat == "dirt":
            return sum(p for d, p in DIRT_DIST.items() if cmp(op, d, v)), ""
        return float(cmp(op, DIST_INT[cat], v)), ""
    if k == "ground_type":
        return float(cmp(op, 2 if cat == "dirt" else 1, v)), ""
    if k == "is_dirtgrade":
        return float(cmp(op, 1 if cat == "dirt" else 0, v)), ""
    if k == "order_rate":
        return band_frac(op, v, band), ""
    if k == "order":
        return band_frac(op, v, band, as_order=True), ""
    m = re.match(r"order_rate_(in|out)(\d+)_continue", k)
    if m:
        x = int(m[2])
        lo, hi = band
        part = (min(hi, x) - lo) / (hi - lo) if m[1] == "in" else (hi - max(lo, x)) / (hi - lo)
        part = max(0., min(1., part))
        return ((.9 * part if part >= .99 else .5 * part) if v == 1 else 1 - part), ""
    if k == "temptation_count":
        return ((1 - rush(WIT)) if (op == "==" and v == 0) else rush(WIT)), "rush"
    if k in ("is_badstart",):
        return (.95 if v == 0 else .05), ""
    if k == "is_goodstart":
        return (.2 if v == 1 else .8), "start"
    if k == "season":
        return sum(p for s, p in SEASON.items() if cmp(op, s, v)), "season"
    if k == "weather":
        return sum(p for s, p in WEATHER.items() if cmp(op, s, v)), "weather"
    if k == "ground_condition":
        return sum(p for s, p in GROUND.items() if cmp(op, s, v)), "ground"
    if k in ("post_number", "popularity", "popularity_rank"):
        return .5, "gate"
    if k == "motivation":
        return sum(.2 for s in range(1, 6) if cmp(op, s, v)), "mood"
    if k.startswith("base_"):
        idx = {"base_speed": 0, "base_stamina": 1, "base_power": 2, "base_guts": 3, "base_wiz": 4}.get(k)
        if idx is not None:
            return float(cmp(op, STATS[cat][idx], v)), "stats"
    if k == "grade" or k == "is_abroad":
        return float(cmp(op, 0 if k == "is_abroad" else 100, v)), ""
    if k.startswith("activate_count") or k.startswith("is_activate") or k.startswith("is_used_skill") \
            or k == "is_exist_skill_id" or k == "succession_skill_count":
        return .85, "skills"
    if k == "hp_per":
        return .9, ""
    if k == "is_lastspurt" or k == "lastspurt":
        return (.9 if v >= 1 else .1), ""
    if k == "always" or k == "lane_type" or k == "accumulatetime" or k == "time" or k == "furlong":
        return 1., ""
    if k == "random_lot":
        return v / 100 if op in (">=", "==") else 1 - v / 100, "random"
    if k == "run_at_full_speed_random" or k == "is_run_at_full_speed":
        return .9, ""
    if k == "distance_rate_after_random":
        return 1., ""
    if k.endswith("_random") or k == "phase_random":
        return 1., ""
    if any(t in k for t in FIELD):
        return .6, "field"
    return .7, "?"


def term_list(text):
    return [t.strip() for t in (text or "").split("&") if t.strip()]


def alt_prob(terms, style, cat, pair_ok):
    p, tags, geo, exists = 1., set(), [], set()
    for t in terms:
        m = TERM.match(t)
        if not m:
            p *= .7
            tags.add("?")
            continue
        k, op, v = m[1], m[2], int(m[3])
        if k in pair_ok:
            continue
        if k in EXISTS:
            exists.add(EXISTS[k])
            continue
        if k in GEO:
            geo.append((k, op, v))
            continue
        x, tg = clause(k, op, v, style, cat)
        p *= x
        if tg:
            tags.add(tg)
        if p == 0:
            return 0., tags
    gf = geo_frac(geo, exists, cat)
    if gf < .97:
        tags.add("track")
    return p * gf, tags


def reliability(skill, style, cat):
    groups = (((skill.get("loc") or {}).get("en") or {}).get("condition_groups")
              or skill.get("condition_groups") or [])
    # complementary activate_count pairs (">=k" in one group, "<=k-1" in another) cover every race
    acts = {}
    for g in groups:
        for c in re.findall(r"(activate_count_\w+)(>=|<=)", (g.get("precondition") or "") + "&" + (g.get("condition") or "")):
            acts.setdefault(c[0], set()).add(c[1])
    pair_ok = {k for k, ops in acts.items() if len(ops) == 2}
    best, best_tags = 0., set()
    for g in groups:
        pres = (g.get("precondition") or "").split("@")
        conds = (g.get("condition") or "").split("@")
        for pre in pres:
            for cond in conds:
                p, tg = alt_prob(term_list(pre) + term_list(cond), style, cat, pair_ok)
                if p > best:
                    best, best_tags = p, tg
    return best, best_tags


def is_passive(skill):
    groups = skill.get("condition_groups") or []
    effs = [e for g in groups for e in (g.get("effects") or [])]
    return bool(effs) and all(e.get("type") in (1, 2, 3, 4, 5) for e in effs)


# ------------------------------------------------------------------ evolution conditions (EN)
STAT = {1: "Speed", 2: "Stamina", 3: "Power", 4: "Guts", 5: "Wit"}
STRAT = {1: "Front Runner", 2: "Pace Chaser", 3: "Late Surger", 4: "End Closer"}
DISTN = {1: "Sprint", 2: "Mile", 3: "Medium", 4: "Long", 0: "Sprint"}
EFFECT = {"speed": "velocity", "accel": "acceleration", "heal": "recovery", "recovery": "recovery",
          "lane": "lane", "start": "start", "vision": "vision", "debuff": "debuff"}
GRADE = {100: "G1", 200: "G2", 300: "G3", "g": "graded"}


def evo_text(c, race_name):
    k, a = c[0], c[1:]
    try:
        if k == "stat":
            return f"{STAT.get(a[0], '?')} ≥ {a[1]}"
        if k == "e_skill":
            return f"{a[1]}+ {EFFECT.get(a[0], a[0])} skills"
        if k == "a_skill":
            what = STRAT.get(a[1]) if a[0] == "strat" else DISTN.get(a[1]) if a[0] == "dist" else str(a[1])
            return f"{a[2]}+ {what} skills"
        if k == "skill":
            return "own a specific skill"
        if k == "win":
            return f"win {race_name(a[0])}"
        if k == "win_all":
            return "win " + " & ".join(race_name(x) for x in a[0])
        if k == "race_w2":
            return f"win {race_name(a[0])} twice"
        if k == "participate":
            return f"run {race_name(a[0])}"
        if k == "race_place":
            return f"top {max(a[1])} in {race_name(a[0])}"
        if k == "gn_race_w":
            return f"{a[1]}+ {GRADE.get(a[0], 'graded')} wins"
        if k == "s_gn_race_w":
            return f"{a[2]}+ graded wins as {STRAT.get(a[0], '?')}"
        if k == "dt_gn_race_w":
            return f"{a[3]}+ graded {DISTN.get(a[1], '?')} wins"
        if k == "fan":
            return f"{a[0]:,} fans"
        if k == "rest":
            return f"rest {a[0]}+ times"
        if k == "train_nf":
            return "no failed training"
    except (IndexError, TypeError):
        pass
    return "career event"


# ------------------------------------------------------------------ scenario skills
# Skills any horse can learn in a scenario. Only the CURRENT Global scenario's skills
# are left out of a horse's value (everyone trains there now, so every horse gets
# them); older scenarios' skills count like any other skill. Update on a new scenario.
CURRENT_SCENARIO = "Grandmasters"
# Scenario-mechanic skills (not tagged by gametora); each skill's ◎/○/gold/white versions are added below.
SCENARIO_MECHANIC = {
    "Grandmasters": [210261, 210271, 210281],
    "Grand Concert": [210091, 210101, 210111, 210121, 210131, 210141],
    "Unity Cup": [210011, 210021, 210031, 210041, 210051],
    "Trackblazer": [210061],
}
# gametora's `sce_e`: skills taught by a scenario's own events (scenario-names ids). Global scenarios only.
SCENARIO_EVENT_IDS = {2: "Unity Cup", 3: "Grand Concert", 4: "Trackblazer", 5: "Grandmasters"}


def scenario_skills(skills):
    """Scenario name -> every skill a horse trained there can learn from the scenario itself."""
    by_id = {s["id"]: s for s in skills}
    out: dict[str, set[int]] = {}
    # Mechanic skills come with their ◎/○ versions; event-tagged ones are exact (their versions,
    # e.g. Firm Conditions ○ next to Firm Course Menace, are ordinary skills).
    for name, ids in SCENARIO_MECHANIC.items():
        out[name] = set(ids)
        for i in ids:
            out[name].update(v for v in by_id.get(i, {}).get("versions") or [] if v in by_id)
    for s in skills:
        for sid in s.get("sce_e") or []:
            if sid in SCENARIO_EVENT_IDS:
                out.setdefault(SCENARIO_EVENT_IDS[sid], set()).add(s["id"])
    return {name: sorted(ids) for name, ids in out.items()}


def main():
    skills = load("skills.raw.json")
    cards = load("character-cards.raw.json")
    races = {r["id"]: r.get("name_en") or r.get("name_ja") for r in load("races.raw.json")}
    evo = load("evolutions.raw.json")
    race_name = lambda rid: races.get(rid, "a race")  # noqa: E731

    out_sk = {}
    for s in skills:
        rar = s.get("rarity")
        if rar is None or 900000 <= s.get("id", 0) < 1000000:
            continue
        grid, tags = [], set()
        for style in STYLES:
            for cat in CATS:
                p, tg = reliability(s, style, cat)
                grid.append(round(p * 100))
                if p > 0:
                    tags |= tg
        if not any(grid):
            continue
        e = {"p": grid}
        if is_passive(s):
            e["pas"] = 1
        tags.discard("")
        if tags:
            e["t"] = sorted(tags)
        out_sk[str(s["id"])] = e

    # 1-2* cards get an upgraded unique at 3*: the higher-rarity unique of the same card
    by_card = {}
    for s in skills:
        if s.get("rarity") in (3, 4, 5) and s.get("id", 0) < 900000:
            for cid in s.get("char") or []:
                by_card.setdefault(cid, []).append(s)
    unique_up = {}
    for c in cards:
        base = (c.get("skills_unique") or [None])[0]
        if c.get("rarity", 3) >= 3 or base is None:
            continue
        cands = [s for s in by_card.get(c["card_id"], []) if s["id"] != base and s.get("rarity", 0) >= 4]
        if cands:
            unique_up[str(c["card_id"])] = max(cands, key=lambda s: s["rarity"])["id"]

    evolutions = {}
    for ev in evo:
        rows = []
        for x in ev.get("evolutions", []):
            if "en" not in (x.get("servers") or []):
                continue
            rows.append({"old": x["old"], "new": x["new"],
                         "cond": [[evo_text(c, race_name) for c in grp] for grp in x.get("conditions") or []]})
        if rows:
            evolutions[str(ev["card_id"])] = rows

    out = {
        "model": {
            "bands": BAND, "season": SEASON, "weather": WEATHER, "ground": GROUND,
            "courses": {c: len(v) for c, v in COURSES.items()},
            "styles": STYLES, "cats": CATS,
        },
        "skills": out_sk,
        "uniqueUp": unique_up,
        "evolutions": evolutions,
        "scenario": scenario_skills(skills),
        # Linked versions of a skill (◎ upgrade of a ○, the white base of a gold): learnable
        # wherever the skill itself is.
        "versions": {str(s["id"]): s["versions"] for s in skills if s.get("versions")},
        "currentScenario": CURRENT_SCENARIO,
    }
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "tt_values.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"tt_values: {len(out_sk)} skills, {len(evolutions)} cards with global evolutions, "
          f"{len(unique_up)} upgraded uniques -> {os.path.relpath(path, ROOT)}")


if __name__ == "__main__":
    main()
