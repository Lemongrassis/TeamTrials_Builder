"""
Build public/data/supports.json — a support_id -> {name, rarity, type, effects, ...}
map — and public/data/scenarios.json (Global scenarios and their scenario-linked
support cards), fetched from gametora (same source as the rest of the dataset).
Used by the Rankings tab to name support cards and by the deck builder to rate them.

Run: scripts/.venv/bin/python scripts/build_supports.py
"""

import json
import os
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(__file__))
OUT = os.path.join(ROOT, "public/data/supports.json")
OUT_SCEN = os.path.join(ROOT, "public/data/scenarios.json")
UA = "Mozilla/5.0 (compatible; uma-ttbuilder/1.0)"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    return json.load(urllib.request.urlopen(req))


def main():
    man = fetch("https://gametora.com/data/manifests/umamusume.json")
    h = man["support-cards"]
    cards = fetch(f"https://gametora.com/data/umamusume/support-cards.{h}.json")
    out = {}
    for c in cards:
        sid = c.get("support_id")
        if sid is None:
            continue
        char = c.get("char_name") or ""
        title = c.get("title_en") or ""
        hints = c.get("hints") or {}
        uniq = c.get("unique") or None
        out[str(sid)] = {
            "charId": c.get("char_id"),
            "name": char,
            "title": title,
            "rarity": c.get("rarity"),  # 1 R, 2 SR, 3 SSR
            "type": c.get("type"),
            "urlName": c.get("url_name"),
            # Skills this support can grant, split by how (used by the Skills tab
            # popover): hint_skills = taught via training hints ("random"),
            # event_skills = from the support's story events ("event").
            "hintSkills": hints.get("hint_skills") or [],
            "eventSkills": c.get("event_skills") or [],
            # EN/global release date (falsy = not yet on global).
            "releaseEn": c.get("release_en"),
            # [effect id, Lv1, Lv5, Lv10, ..., Lv50] (-1 = unchanged from the previous level)
            "effects": c.get("effects") or [],
            # unique effect: unlocks at `level`
            "unique": {"level": uniq.get("level"), "effects": [[e.get("type"), e.get("value")] for e in uniq.get("effects") or []]}
            if uniq
            else None,
        }
    # one card per line: compact, yet diffs stay readable
    with open(OUT, "w", encoding="utf-8") as f:
        lines = [f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in out.items()]
        f.write("{\n" + ",\n".join(lines) + "\n}\n")
    print(f"wrote {len(out)} support cards -> {OUT}")

    # Global scenarios (oldest first) and the friend / group cards of their linked characters:
    # the scenario card a deck trained there should carry.
    scen = fetch(f"https://gametora.com/data/umamusume/scenarios.{man['scenarios']}.json")
    now = time.time()
    scenarios = []
    for sc in sorted(scen, key=lambda x: x.get("start_en") or 0):
        if not sc.get("start_en") or sc["start_en"] > now:
            continue
        linked = [l["char_id"] for l in sc.get("scenario_linked_characters") or []]
        sc_cards = [
            c["support_id"]
            for c in cards
            if c.get("char_id") in linked and c.get("type") in ("friend", "group") and c.get("release_en")
        ]
        scenarios.append({"id": sc["id"], "name": sc.get("name_en") or sc.get("name_ja"), "linkedChars": linked, "cards": sc_cards})
    json.dump(scenarios, open(OUT_SCEN, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"wrote {len(scenarios)} Global scenarios -> {OUT_SCEN}")
    # show a couple we know appear in the captured data
    for sid in ("30010", "30036", "30086"):
        print(f"  {sid}: {out.get(sid)}")


if __name__ == "__main__":
    main()
