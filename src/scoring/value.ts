import type { Card, Category, Evolution, Skill, SkillValue, Style, TtValues } from '../types'
import { CATEGORIES, STYLES } from '../types'

// ---------------------------------------------------------------------------
// Team Trials scoring, per race (base points, before the match multipliers):
//   every skill activation pays: white / green 500 · gold 1200 · evolved (pink) 1200
//   own unique: 1–2★ 1500 / 1700 / +100 per level · 3★+ 2000 / 2200 / +100 per level
//   (unique level = ★ + 1, max 6 without fan goals)
// A horse's value = Σ over its OWN skills of points × P(fires for this style and
// race) × wit check. Skills of the CURRENT scenario are learned by every horse
// trained there now, so they don't tell horses apart: shown but not counted by
// default. Skills of older scenarios count like any other skill.
// Aptitudes are not scored: low ones are fixed with parents.
// ---------------------------------------------------------------------------

export const POINTS = { white: 500, gold: 1200, evolved: 1200 }

export function uniqueLevel(stars: number): number {
  return Math.max(1, Math.min(6, stars + 1))
}

export function uniquePoints(stars: number): number {
  const lvl = uniqueLevel(stars)
  const base = stars >= 3 ? 2000 : 1500
  return lvl <= 1 ? base : base + 200 + 100 * (lvl - 2)
}

// Wisdom check: max(20%, 1 − 90 / Wit), Wit over 1200 counts half (race stat).
export function witCheck(wit: number): number {
  const s = wit <= 1200 ? wit : 1200 + (wit - 1200) / 2
  return Math.max(0.2, 1 - 90 / Math.max(1, s))
}

export type Origin = 'unique' | 'innate' | 'potential' | 'event' | 'evolved'
export type Kind = 'unique' | 'gold' | 'white' | 'evolved'

export interface ScoredSkill {
  skillId: number
  name: string
  iconid: number
  kind: Kind
  origin: Origin
  potentialRank?: number
  points: number // per activation
  chance: number // 0..1, condition only
  wit: number // 0..1 wit check applied (1 for uniques & passives)
  value: number // expected points per race
  tags: string[]
  scenario?: string // also obtainable from this scenario by any horse
  currentScenario?: boolean // that scenario is the current one (not counted by default)
  evolvedFrom?: number
  evoCond?: string[][]
  counted: boolean
}

export interface CardEval {
  skills: ScoredSkill[] // counted first, then by value
  score: number // Σ value of counted skills (expected base points per race)
  unique: number // value of the unique alone
  upside: number // Σ points of counted skills if all fired
}

export interface ScoreOptions {
  stars: number
  potential: number
  includeEvent: boolean
  includeEvolutions: boolean
  countScenario: boolean
  wit: number
}

let VALUES: TtValues | null = null
let SCENARIO_OF = new Map<number, string>()

export function setValues(v: TtValues | null): void {
  VALUES = v
  SCENARIO_OF = new Map()
  if (v) for (const [name, ids] of Object.entries(v.scenario)) for (const id of ids) SCENARIO_OF.set(id, name)
}

export const scenarioOf = (skillId: number) => SCENARIO_OF.get(skillId)
export const currentScenario = () => VALUES?.currentScenario
export const isCurrentScenario = (skillId: number) => {
  const s = SCENARIO_OF.get(skillId)
  return s != null && s === VALUES?.currentScenario
}
export const skillValue = (skillId: number): SkillValue | undefined => VALUES?.skills[String(skillId)]
export const evolutionsOf = (card: Card): Evolution[] => VALUES?.evolutions[String(card.cardId)] ?? []

export function chanceOf(skillId: number, style: Style, category: Category): number {
  const v = skillValue(skillId)
  if (!v) return 0
  return (v.p[STYLES.indexOf(style) * 5 + CATEGORIES.indexOf(category)] ?? 0) / 100
}

export function kindOf(skill: Skill): Kind | null {
  if (skill.rarity === 1) return 'white'
  if (skill.rarity === 2) return 'gold'
  if (skill.rarity === 6) return 'evolved'
  if (skill.rarity >= 3 && skill.rarity <= 5) return 'unique'
  return null
}

const isSelfDebuff = (s: Skill) => /×\s*$/.test(s.name) || s.iconid % 10 === 4

export function uniqueIdFor(card: Card, stars: number): number | undefined {
  const base = card.unique[0]
  if (base == null) return undefined
  if (card.rarity < 3 && stars >= 3) return VALUES?.uniqueUp[String(card.cardId)] ?? base
  return base
}

// The horse's own skills for the account state: unique, innate, unlocked potential,
// optional event skills; evolutions replace the skill they grow from.
function ownSkills(card: Card, opts: ScoreOptions) {
  const out: { id: number; origin: Origin; rank?: number; from?: number; cond?: string[][] }[] = []
  const u = uniqueIdFor(card, opts.stars)
  if (u != null) out.push({ id: u, origin: 'unique' })
  for (const id of card.innate) out.push({ id, origin: 'innate' })
  for (const p of card.potential) if (p.rank <= opts.potential) out.push({ id: p.id, origin: 'potential', rank: p.rank })
  if (opts.includeEvent) for (const id of card.event) out.push({ id, origin: 'event' })
  if (opts.includeEvolutions) {
    for (const ev of evolutionsOf(card)) {
      const i = out.findIndex((s) => s.id === ev.old)
      if (i !== -1) out[i] = { id: ev.new, origin: 'evolved', from: ev.old, cond: ev.cond, rank: out[i].rank }
    }
  }
  return out
}

export function evalCard(
  card: Card,
  style: Style,
  category: Category,
  skills: Record<string, Skill>,
  opts: ScoreOptions,
): CardEval {
  const wc = witCheck(opts.wit)
  // One skill per family (id / 10): a gold replaces its white, ◎ replaces ○.
  const best = new Map<number, ScoredSkill>()
  for (const own of ownSkills(card, opts)) {
    const sk = skills[String(own.id)]
    if (!sk || isSelfDebuff(sk)) continue
    const kind = own.origin === 'unique' ? 'unique' : kindOf(sk)
    if (!kind || (kind === 'unique' && own.origin !== 'unique')) continue
    const v = skillValue(own.id)
    const chance = chanceOf(own.id, style, category)
    const points = kind === 'unique' ? uniquePoints(opts.stars) : POINTS[kind]
    const wit = kind === 'unique' || v?.pas ? 1 : wc
    const scenario = scenarioOf(own.id)
    const current = isCurrentScenario(own.id)
    const counted = chance > 0 && (opts.countScenario || !current)
    const s: ScoredSkill = {
      skillId: own.id,
      name: sk.name,
      iconid: sk.iconid,
      kind,
      origin: own.origin,
      potentialRank: own.rank,
      points,
      chance,
      wit,
      value: points * chance * wit,
      tags: v?.t ?? [],
      scenario,
      currentScenario: current,
      evolvedFrom: own.from,
      evoCond: own.cond,
      counted,
    }
    // an evolution consumes the family it grows from (the gold and the white it replaced)
    const fam = kind === 'unique' ? -1 : Math.floor((own.from ?? own.id) / 10)
    const prev = best.get(fam)
    if (kind === 'evolved' || !prev || (prev.kind !== 'evolved' && (s.value > prev.value || (s.value === prev.value && s.points > prev.points))))
      best.set(fam, s)
  }
  const list = [...best.values()].sort(
    (a, b) => Number(b.counted) - Number(a.counted) || b.value - a.value || a.name.localeCompare(b.name),
  )
  let score = 0
  let upside = 0
  let unique = 0
  for (const s of list) {
    if (!s.counted) continue
    score += s.value
    upside += s.points
    if (s.kind === 'unique') unique = s.value
  }
  return { skills: list, score: Math.round(score), unique: Math.round(unique), upside }
}

// Plain-language reading of what a skill's chance depends on.
export const TAG_LABEL: Record<string, string> = {
  field: 'depends on other runners',
  track: 'not on every course',
  weather: 'weather',
  ground: 'ground condition',
  season: 'season',
  rush: 'must not be rushed',
  gate: 'gate / popularity',
  mood: 'mood',
  stats: 'stat threshold',
  skills: 'needs other skills to fire',
  random: 'random roll',
  start: 'start timing',
  '?': 'unmodelled condition',
}
