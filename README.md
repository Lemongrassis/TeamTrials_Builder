<div align="center">

# Uma Team Trials Builder

**Build optimal [Team Trials](https://gametora.com/umamusume/team-trials-pvp-scoring) teams in _Uma Musume: Pretty Derby_ from the characters on your account — and see exactly what the [top 100 ranked players](#-top-100-meta--what-the-best-actually-run) actually run.**

[![Deploy](https://github.com/DualChimerra/TeamTrials_Builder/actions/workflows/deploy.yml/badge.svg)](https://github.com/DualChimerra/TeamTrials_Builder/actions/workflows/deploy.yml)
[![Refresh data](https://github.com/DualChimerra/TeamTrials_Builder/actions/workflows/update-data.yml/badge.svg)](https://github.com/DualChimerra/TeamTrials_Builder/actions/workflows/update-data.yml)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4-38BDF8?logo=tailwindcss&logoColor=white)

### 🐎 **[Open the app →](https://lemongrassis.github.io/TeamTrials_Builder/)**

</div>

---

## Why this exists

Team Trials scoring is unusual. Two things dominate a team's score:

- **Skill activations.** Every skill that fires pays points: white 500, gold 1 200, pink (evolved)
  1 200, and the horse's own unique 1 500–2 600 depending on its stars. A skill only pays if its
  condition actually happens in that race and running style — and if it passes the wit check.
- **Distinct running styles.** Two horses on the same style fight each other for positioning
  bonuses — duplicating a style throws away **~4 000 points**. So a good team runs **three
  different styles**.

This tool encodes those rules. You tell it what you own; it tells you the best teams and **why**.

## Features

| | |
|---|---|
| 🗂️ **Roster tracking** | Mark owned cards, **stars (★)**, **potential level (1–5)**, with search & filters. Saved in your browser. |
| 📥 **umadump import** | Load your owned horses (with ★ and potential) straight from a [umadump](https://github.com/jalbarrang/umadump) `card_data.json` — or a `trained_chara_data.json` veteran list — via **Settings → Import**. |
| 🎴 **Support cards** | A **Supports** tab for your support cards and their limit breaks — import umadump `support_card_data.json`, plus `friend_data.json` for the cards your friends lend. |
| 🧩 **Deck builder** | Hover a horse in a team → **Deck**: picks 6 support cards for that horse, race and style — the scenario's own card (Riko, Light Hello, Darley Arabian …) when the scenario has one, one card you don't own (borrowed from a friend: any Global card at max limit break, or only your friends' cards), and a sane type mix (2–3 speed, 1–2 wit, stamina only where the distance needs it). Optionally set your own min–max cards per type and a minimum limit break in the same window. Cards are rated on training power at their level and on the skills they teach that this horse doesn't have yet. Each card shows a better swap if one exists (even of another type), and any slot can be re-picked from your cards or a friend's, filtered by type. A deck never holds the horse's own character or two cards of one character. |
| 🏇 **5 teams** | Suggests 3 horses for each race category: **Sprint / Mile / Medium / Long / Dirt**. |
| 🎯 **Smart assignment** | Picks **3 distinct running styles** per team and assigns each horse the style where its skills earn the most. Aptitudes are a floor only (default E — parents fix the rest), never scored. |
| 🥇 **Expected-points scoring** | Each horse is worth the points its own skills are expected to earn per race: unique (by ★), innate, potential skills up to its level, pink evolutions — × activation chance × wit check. |
| 🌸 **Pink & scenario skills** | Evolved skills replace the skill they grow from. Skills of the current scenario (now Grandmasters) — which every horse trained there gets — are tagged and not counted by default; older scenarios' skills count normally. |
| 🔄 **Quick Change** | Each slot has a dropdown of the next best-fitting horses (sorted by score) to swap in manually. |
| 🔁 **Unique-across-teams toggle** | Keep every horse to one team (real Team Trials rules), or allow reuse. |
| 🔒 **Locks** | Exclude a horse globally or per race category. |
| 🧪 **Toggles** | Race wit, event skills, pink skills, scenario skills. |
| 💡 **Breakdown** | Every pick lists each skill with where it comes from, its chance to fire and the points it brings. |
| 🏆 **Top-100 meta** | A dedicated tab showing what the **top 100 ranked players** actually field — per race & running style. *(see below)* |
| ✨ **Meta-aware swaps** | Horses popular in the top-100 are tagged **Meta #N** right in the swap dropdown, with an optional "prioritize meta" mode. |

## 🏆 Top-100 meta — what the best *actually* run

Most team builders score horses in a vacuum. This one goes further: it analyzes the **real teams of
the 100 highest-ranked Team Trials players** and turns them into a meta breakdown you can act on.

For **every race × running style** (Sprint / Mile / Medium / Long / Dirt × Front / Pace / Late / End) it shows:

- 🐎 **Most-used horses** — ranked by how many of the top 100 field them there, with usage %.
- 🎴 **Support-card builds** — the actual support cards the top players trained those horses on.
- 📊 **Average stats** — the real Speed / Stamina / Power / Guts / Wisdom the top teams hit.
- ⚡ **Most-used skills** — the skills that win at the top, by frequency.

And it feeds back into team-building: in the swap dropdown, top-100 picks are flagged **Meta #N**, so
you can match the meta using **the horses you already own**.

> As far as we know, **no other Team Trials tool surfaces the live top-100 like this** — usage,
> builds, supports, stats and skills, broken down by race and style. The meta dataset
> ([`public/data/tt_meta.json`](public/data/tt_meta.json)) is aggregated, fully anonymous (counts only),
> and refreshed from the current top 100 global ranking.

## How a horse is scored

```mermaid
flowchart LR
  A[Own skills<br/>unique by ★ · innate · potential · event · pink] --> B[Points per activation<br/>white 500 · gold 1200 · pink 1200 · unique 1500–2600]
  B --> C[× chance the condition happens<br/>for this style + race]
  C --> D[× wit check]
  D --> E[Horse value]
  E --> F[Team = best 3 horses<br/>on 3 distinct styles]
```

- **Activation chances** are precomputed for every skill × running style × race by
  [`scripts/build_tt_values.py`](scripts/build_tt_values.py) from the game's skill conditions:
  position bands per style, Team Trials weather / ground / season odds, and the geometry of every
  Team Trials course (corners, slopes, straights). Opponent-dependent conditions count 60 %.
  Output: [`public/data/tt_values.json`](public/data/tt_values.json), rebuilt by the daily data refresh.
- **Scoring** — [`src/scoring/value.ts`](src/scoring/value.ts)
- **Team-assignment search** — [`src/scoring/optimizer.ts`](src/scoring/optimizer.ts)

Not modelled: placement, win margin and other race-result points (they depend on stats and
training, not on which horse you picked).

## Tech

React + TypeScript + Vite + Tailwind v4, Zustand state, fully static (no backend), deployed to
GitHub Pages via Actions.

```bash
npm install
npm run dev      # http://localhost:5173/TeamTrials_Builder/
npm run build    # production build → dist/
```

## Data & auto-updates

The dataset ([`public/data/dataset.json`](public/data) + `skills.json`) is generated from
**gametora's English (global) game data** plus the community **`master.mdb`** (for potential
unlock ranks), and committed so the app needs no network at build time.

A scheduled GitHub Action ([`update-data.yml`](.github/workflows/update-data.yml)) re-pulls the
data **weekly**, so **new global horses and skills appear automatically** — gametora tags each
card with its global release date, and the Roster's *Global (EN) only* filter picks them up.

Support-card names ([`public/data/supports.json`](public/data)) come from the same gametora data
layer. The **top-100 meta** ([`public/data/tt_meta.json`](public/data)) is an aggregated, anonymous
snapshot (usage counts per race & style — no player identities) of the current global top 100.
It is built from the **real in-game ranking**: profiles opened in the game's Team Trials ranking
are captured locally and only the aggregated counts are published (the collection tooling is kept
out of this repo).

Refresh manually any time:

```bash
bash scripts/fetch_raw.sh     # re-download raw data + rebuild public/data
# or rebuild from existing data/raw:
python3 scripts/build_dataset.py
```

<details>
<summary>Data field reference</summary>

- `aptitude` order: `[turf, dirt, short, mile, medium, long, front, pace, late, end]`
- skill `rarity`: `1` normal (white) · `2` gold · `3/4/5` unique · `6` evolution
- potential `rank`: `0` inherit (innate) · `1–5` awakening / talent level

</details>

## Disclaimer

Unofficial fan tool. *Uma Musume: Pretty Derby*, all game data, and images are © Cygames.
Not affiliated with or endorsed by Cygames. Character art and skill icons are loaded from
[gametora.com](https://gametora.com/umamusume).
