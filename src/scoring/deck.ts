import type { Card, Category, OwnedSupport, ScenarioInfo, Skill, Style, SupportCard, SupportType } from '../types'
import type { CardEval } from './value'
import { POINTS, chanceOf, isCurrentScenario, kindOf, skillValue, witCheck } from './value'

// ---------------------------------------------------------------------------
// Support-card deck for one horse in one race / style.
//
// A deck has 6 cards: up to 5 of mine and 1 borrowed from a friend. When the scenario
// has its own SSR card (Unity Cup → Riko, Grand Concert → Light Hello, Grandmasters →
// Darley Arabian) the deck must carry it — mine, or borrowed (then the borrow is spent).
// A card is worth
//   training: its effects at its level (friendship, training effectiveness, specialty,
//             stat bonuses …) × how much this race needs the stat it trains, and
//   skills:   the Team Trials points of the skills it can teach that THIS horse doesn't
//             already have, × the chance they fire for this style and race × wit check ×
//             the chance the card actually teaches them in a run.
// The type mix is held to sane bounds per scenario and race (2–3 speed, 1–2 wit, stamina
// only where the distance needs it …), so the search can't pile up six cards of one stat.
// Game rules: one card per character, and never the horse's own character.
// ---------------------------------------------------------------------------

export const SUPPORT_TYPES: SupportType[] = ['speed', 'stamina', 'power', 'guts', 'intelligence', 'friend', 'group']
export const TYPE_LABEL: Record<SupportType, string> = {
  speed: 'Speed',
  stamina: 'Stamina',
  power: 'Power',
  guts: 'Guts',
  intelligence: 'Wit',
  friend: 'Friend',
  group: 'Group',
}
export const TYPE_COLOR: Record<SupportType, string> = {
  speed: '#3b9cf0',
  stamina: '#ef5b5b',
  power: '#f09a3b',
  guts: '#ee6fb0',
  intelligence: '#3fbf7f',
  friend: '#e0b52c',
  group: '#a07cf0',
}
const RARITY = ['', 'R', 'SR', 'SSR']
export const rarityLabel = (r: number | null | undefined) => RARITY[r ?? 0] ?? ''

type StatType = 'speed' | 'stamina' | 'power' | 'guts' | 'intelligence'
const STAT_TYPES: StatType[] = ['speed', 'stamina', 'power', 'guts', 'intelligence']

// How much each race needs each stat (speed = 1).
const STAT_W: Record<Category, Record<StatType, number>> = {
  sprint: { speed: 1, stamina: 0.35, power: 0.8, guts: 0.45, intelligence: 0.85 },
  mile: { speed: 1, stamina: 0.45, power: 0.8, guts: 0.45, intelligence: 0.85 },
  medium: { speed: 1, stamina: 0.7, power: 0.75, guts: 0.45, intelligence: 0.8 },
  long: { speed: 1, stamina: 0.95, power: 0.7, guts: 0.5, intelligence: 0.75 },
  dirt: { speed: 1, stamina: 0.45, power: 0.9, guts: 0.45, intelligence: 0.8 },
}

// ---- levels & effects ----
const MILESTONES = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]
const BASE_MAX: Record<number, number> = { 1: 20, 2: 25, 3: 30 }
export const maxLevel = (rarity: number | null | undefined, lb: number) => (BASE_MAX[rarity ?? 3] ?? 30) + 5 * lb

// Value at `level`: the last milestone at or below it that sets one (-1 = unchanged).
function effectAt(row: number[], level: number): number {
  let v = 0
  for (let i = 0; i < MILESTONES.length; i++) {
    if (MILESTONES[i] > level) break
    const x = row[i + 1]
    if (x != null && x !== -1) v = x
  }
  return v
}

export function effectsAt(sup: SupportCard, level: number): Map<number, number> {
  const m = new Map<number, number>()
  for (const row of sup.effects ?? []) m.set(row[0], effectAt(row, level))
  if (sup.unique && level >= sup.unique.level) for (const [id, v] of sup.unique.effects) m.set(id, (m.get(id) ?? 0) + v)
  return m
}

// Training power of a card at a level for a race: roughly 100 for a top SSR at max level.
export function trainScore(sup: SupportCard, level: number, category: Category, scenario: string | null): number {
  const e = effectsAt(sup, level)
  const g = (id: number) => e.get(id) ?? 0
  const sw = STAT_W[category]
  const type = sup.type as SupportType | null
  const typeW = type && type in sw ? sw[type as StatType] : type === 'group' ? 0.85 : 0.75
  // friendship · training effectiveness · mood · specialty priority scale with the stat the card trains
  const core = g(1) + g(8) + 0.15 * g(2) + 0.5 * g(19)
  const statBonus = 4 * (sw.speed * g(3) + sw.stamina * g(4) + sw.power * g(5) + sw.guts * g(6) + sw.intelligence * g(7))
  const raceW = scenario === 'Trackblazer' ? 1.5 : 0.5 // Trackblazer careers are race-heavy
  return (
    typeW * core +
    statBonus +
    raceW * g(15) +
    0.5 * g(30) + // skill points
    3 * g(17) + // hint levels
    0.1 * g(18) + // hint frequency
    0.15 * g(27) + // failure protection
    0.3 * g(28) + // energy cost reduction
    3 * g(31) + // wit friendship recovery
    0.04 * (g(9) + g(10) + g(11) + g(12) + g(13)) + // initial stats
    0.08 * g(14) + // initial friendship gauge
    0.04 * g(25) +
    0.06 * g(26)
  )
}

// Training score → Team Trials points, by priority.
export type DeckPriority = 'balanced' | 'stats' | 'skills'
const TRAIN_PTS: Record<DeckPriority, number> = { balanced: 24, stats: 40, skills: 10 }
// Skill points buy only so many skills: the best ~8 count fully, the rest fade out.
const SP_FULL = 8
const SP_DECAY = 0.7

// ---- type mix ----
type Bounds = [number, number]
export type Mix = Record<StatType | 'other', Bounds> // 'other' = friend / group cards besides the scenario card
export type MixKey = keyof Mix
export const MIX_KEYS: MixKey[] = ['speed', 'stamina', 'power', 'guts', 'intelligence', 'other']
export const MIX_LABEL: Record<MixKey, string> = {
  speed: 'Speed',
  stamina: 'Stamina',
  power: 'Power',
  guts: 'Guts',
  intelligence: 'Wit',
  other: 'Friend / Group',
}

// Default bounds for a scenario and race, with the user's own bounds on top.
export function mixFor(category: Category, scenario: string | null, override?: Partial<Mix>): Mix {
  const mix = defaultMix(category, scenario)
  for (const k of MIX_KEYS) if (override?.[k]) mix[k] = override[k]!
  return mix
}

export function defaultMix(category: Category, scenario: string | null): Mix {
  const mix: Mix = {
    speed: [2, 3],
    stamina: category === 'long' ? [1, 2] : [0, 1],
    power: category === 'dirt' ? [0, 2] : [0, 1],
    guts: [0, 1],
    intelligence: [1, 2],
    other: [0, 1],
  }
  if (scenario === 'Trackblazer') mix.intelligence = [1, 3]
  if (scenario === 'URA Finale') mix.power = [0, 2]
  return mix
}
const mixKey = (t: SupportType | null | undefined): keyof Mix => (t && (STAT_TYPES as string[]).includes(t) ? (t as StatType) : 'other')

// ---- skills a card can teach ----
export interface SkillGain {
  skillId: number
  value: number // expected points per race if learned (over what the horse already has)
  chance: number // 0..1, chance it fires for this style and race
}
// A skill the card can teach that doesn't count for this horse here, and why.
export type SkipReason = 'no-fire' | 'owned' | 'scenario'
export interface SkippedSkill {
  skillId: number
  reason: SkipReason
}
export interface DeckCtx {
  horse: Card
  style: Style
  category: Category
  skills: Record<string, Skill>
  wit: number
  countScenario: boolean
  scenario: string | null
  priority: DeckPriority
  horseEval: CardEval
}

const fam = (id: number) => Math.floor(id / 10)

// Chance a card teaches a skill in one run: story-event skills usually come, hint skills are a
// draw among the card's hints (≈3 hints a run, more with hint frequency).
function teachChance(sup: SupportCard, fromEvent: boolean, level: number): number {
  if (fromEvent) return 0.8
  const n = sup.hintSkills?.length ?? 0
  if (!n) return 0
  const freq = effectsAt(sup, level).get(18) ?? 0
  return Math.min(0.9, (3 / n) * (1 + freq / 200))
}

function skillGains(
  sup: SupportCard,
  level: number,
  ctx: DeckCtx,
  owned: Map<number, number>,
): { gains: { gain: SkillGain; p: number }[]; skipped: SkippedSkill[] } {
  const out = new Map<number, { gain: SkillGain; p: number }>()
  const skipped = new Map<number, SkippedSkill>()
  const wc = witCheck(ctx.wit)
  const add = (id: number, fromEvent: boolean) => {
    const sk = ctx.skills[String(id)]
    if (!sk) return
    const kind = kindOf(sk)
    if (kind !== 'white' && kind !== 'gold') return
    const skip = (reason: SkipReason) => !skipped.has(id) && skipped.set(id, { skillId: id, reason })
    if (!ctx.countScenario && isCurrentScenario(id)) return skip('scenario')
    const ch = chanceOf(id, ctx.style, ctx.category)
    if (ch <= 0) return skip('no-fire')
    const v = POINTS[kind] * ch * (skillValue(id)?.pas ? 1 : wc) - (owned.get(fam(id)) ?? 0)
    if (v <= 0) return skip('owned')
    const p = teachChance(sup, fromEvent, level)
    const prev = out.get(fam(id))
    if (!prev || v * p > prev.gain.value * prev.p) out.set(fam(id), { gain: { skillId: id, value: v, chance: ch }, p })
  }
  for (const id of sup.eventSkills ?? []) add(id, true)
  for (const id of sup.hintSkills ?? []) add(id, false)
  const gains = [...out.values()]
  const counted = new Set(gains.map((g) => g.gain.skillId))
  return { gains, skipped: [...skipped.values()].filter((x) => !counted.has(x.skillId)) }
}

// ---- deck items ----
export type Source = 'own' | 'borrow'
export interface DeckItem {
  key: string // `${source}:${supportId}:${owner}`
  supportId: number
  sup: SupportCard
  source: Source
  owner?: string // friend's name for a borrowed card from the friend list
  lb: number
  level: number
  scenarioCard: boolean
  train: number // training score
  gains: { gain: SkillGain; p: number }[]
  skipped: SkippedSkill[] // skills it teaches that don't count for this horse here
}

export interface Pools {
  own: DeckItem[]
  borrow: DeckItem[]
}

export interface PoolInput {
  supports: Record<string, SupportCard>
  inventory: Record<number, OwnedSupport>
  friends: { supportId: number; lb: number; owner: string }[]
  friendPool: 'any' | 'friends'
  useLevel: boolean
  minLb: number // my cards (and listed friends' cards) below this limit break are left out
  scenario: ScenarioInfo | null
}

// The horse's own skills by family (expected points already earned) — the deck adds over these.
function horseFamilies(ev: CardEval): Map<number, number> {
  const m = new Map<number, number>()
  for (const s of ev.skills) {
    if (s.kind === 'unique') continue
    const f = fam(s.evolvedFrom ?? s.skillId)
    m.set(f, Math.max(m.get(f) ?? 0, s.counted ? s.value : 0))
  }
  return m
}

export function buildPools(input: PoolInput, ctx: DeckCtx): Pools {
  const owned = horseFamilies(ctx.horseEval)
  const scen = new Set(input.scenario?.cards ?? [])
  const make = (id: number, source: Source, lb: number, level: number, owner?: string): DeckItem | null => {
    const sup = input.supports[String(id)]
    if (!sup || !sup.type || sup.charId === ctx.horse.charId) return null
    return {
      key: `${source}:${id}:${owner ?? ''}`,
      supportId: id,
      sup,
      source,
      owner,
      lb,
      level,
      scenarioCard: scen.has(id),
      train: trainScore(sup, level, ctx.category, ctx.scenario),
      ...skillGains(sup, level, ctx, owned),
    }
  }
  const own: DeckItem[] = []
  for (const [id, st] of Object.entries(input.inventory)) {
    const sup = input.supports[id]
    if (!sup || st.lb < input.minLb) continue
    const lvl = input.useLevel && st.level ? Math.min(st.level, maxLevel(sup.rarity, st.lb)) : maxLevel(sup.rarity, st.lb)
    const it = make(Number(id), 'own', st.lb, lvl)
    if (it) own.push(it)
  }
  const borrow: DeckItem[] = []
  if (input.friendPool === 'friends') {
    for (const f of input.friends) {
      const sup = input.supports[String(f.supportId)]
      const it = sup && f.lb >= input.minLb && make(f.supportId, 'borrow', f.lb, maxLevel(sup.rarity, f.lb), f.owner)
      if (it) borrow.push(it)
    }
  } else {
    // the one card a deck may hold without owning it: any Global card, at max limit break
    for (const [id, sup] of Object.entries(input.supports)) {
      if (!sup.releaseEn) continue
      const it = make(Number(id), 'borrow', 4, maxLevel(sup.rarity, 4))
      if (it) borrow.push(it)
    }
  }
  return { own, borrow }
}

// ---- deck value ----
export interface DeckSkill {
  skillId: number
  value: number // expected points per race if learned
  p: number // chance the deck teaches it
  from: string[] // item keys
}
export interface DeckEval {
  total: number
  train: number // Σ training score
  trainPts: number
  skillPts: number
  skills: DeckSkill[]
}

export function evalDeck(items: DeckItem[], priority: DeckPriority): DeckEval {
  const byFam = new Map<number, DeckSkill & { miss: number }>()
  let train = 0
  for (const it of items) {
    train += it.train
    for (const { gain, p } of it.gains) {
      const f = fam(gain.skillId)
      const cur = byFam.get(f)
      if (!cur) byFam.set(f, { skillId: gain.skillId, value: gain.value, p, from: [it.key], miss: 1 - p })
      else {
        cur.miss *= 1 - p
        cur.from.push(it.key)
        if (gain.value > cur.value) {
          cur.value = gain.value
          cur.skillId = gain.skillId
        }
      }
    }
  }
  const skills: DeckSkill[] = []
  for (const s of byFam.values()) skills.push({ skillId: s.skillId, value: s.value, p: 1 - s.miss, from: s.from })
  skills.sort((a, b) => b.value * b.p - a.value * a.p)
  let skillPts = 0
  skills.forEach((s, k) => (skillPts += s.value * s.p * (k < SP_FULL ? 1 : SP_DECAY ** (k - SP_FULL + 1))))
  const trainPts = train * TRAIN_PTS[priority]
  return { total: trainPts + skillPts, train, trainPts, skillPts, skills }
}

// ---- search ----
const DECK_SIZE = 6

interface Search {
  mix: Mix
  priority: DeckPriority
}

function counts(items: DeckItem[]): Record<keyof Mix, number> {
  const c = { speed: 0, stamina: 0, power: 0, guts: 0, intelligence: 0, other: 0 }
  for (const it of items) if (!it.scenarioCard) c[mixKey(it.sup.type as SupportType)]++
  return c
}

// Can `items` (of which `free` slots are still empty) still meet the type minimums?
function feasible(items: DeckItem[], mix: Mix, free: number): boolean {
  const c = counts(items)
  let need = 0
  for (const k of Object.keys(mix) as (keyof Mix)[]) {
    if (c[k] > mix[k][1]) return false
    need += Math.max(0, mix[k][0] - c[k])
  }
  return need <= free
}

function compatible(deck: DeckItem[], it: DeckItem): boolean {
  if (it.source === 'borrow' && deck.some((d) => d.source === 'borrow')) return false
  return !deck.some((d) => d.sup.charId === it.sup.charId || d.supportId === it.supportId)
}

// Greedy fill, then 1-swap local search; minimums are relaxed when the inventory can't meet them.
function fill(fixed: DeckItem[], cands: DeckItem[], s: Search): DeckItem[] {
  let mix = s.mix
  const deck = [...fixed]
  const value = (d: DeckItem[]) => evalDeck(d, s.priority).total
  for (let relax = 0; relax < 2; relax++) {
    while (deck.length < DECK_SIZE) {
      let best: DeckItem | null = null
      let bestV = -Infinity
      for (const it of cands) {
        if (!compatible(deck, it)) continue
        const next = [...deck, it]
        if (!feasible(next, mix, DECK_SIZE - next.length)) continue
        const v = value(next)
        if (v > bestV) {
          bestV = v
          best = it
        }
      }
      if (!best) break
      deck.push(best)
    }
    if (deck.length === DECK_SIZE) break
    // not enough cards of the required types: drop the minimums, keep the caps
    mix = Object.fromEntries(Object.entries(mix).map(([k, [, hi]]) => [k, [0, hi]])) as Mix
  }
  if (deck.length < DECK_SIZE) {
    // still short (tiny inventory): ignore the caps too
    for (const it of [...cands].sort((a, b) => value([b]) - value([a]))) {
      if (deck.length >= DECK_SIZE) break
      if (compatible(deck, it)) deck.push(it)
    }
  }
  // local search: swap one non-fixed card for a better one, keeping the mix
  const nFixed = fixed.length
  let cur = value(deck)
  for (let iter = 0; iter < 30; iter++) {
    let improved = false
    for (let i = nFixed; i < deck.length; i++) {
      const rest = deck.filter((_, k) => k !== i)
      for (const it of cands) {
        if (it.key === deck[i].key || !compatible(rest, it)) continue
        const next = [...rest.slice(0, i), it, ...rest.slice(i)]
        if (!feasible(next, mix, 0)) continue
        const v = value(next)
        if (v > cur + 0.5) {
          deck.splice(0, deck.length, ...next)
          cur = v
          improved = true
          break
        }
      }
    }
    if (!improved) break
  }
  return deck
}

export interface DeckResult {
  items: DeckItem[]
  eval: DeckEval
  mix: Mix
  scenarioCardMissing: boolean // the scenario has an SSR card but neither I nor the friend pool has it
  mixMet: boolean // false: my cards couldn't meet the type bounds, the closest deck is shown
}

// Only the strongest few cards of each type and source can make a deck: search those.
const PRUNE_PER_GROUP = 12
function prune(items: DeckItem[], priority: DeckPriority): DeckItem[] {
  const groups = new Map<string, { it: DeckItem; v: number }[]>()
  for (const it of items) {
    const k = `${it.source}:${it.sup.type}`
    const v = it.train * TRAIN_PTS[priority] + it.gains.reduce((n, g) => n + g.gain.value * g.p, 0)
    const g = groups.get(k)
    if (g) g.push({ it, v })
    else groups.set(k, [{ it, v }])
  }
  const out: DeckItem[] = []
  for (const g of groups.values()) out.push(...g.sort((a, b) => b.v - a.v).slice(0, PRUNE_PER_GROUP).map((x) => x.it))
  return out
}

export function bestDeck(pools: Pools, scenario: ScenarioInfo | null, category: Category, priority: DeckPriority, override?: Partial<Mix>): DeckResult {
  const mix = mixFor(category, scenario?.name ?? null, override)
  const s: Search = { mix, priority }
  const cands = prune(
    [...pools.own, ...pools.borrow].filter((it) => !it.scenarioCard),
    priority,
  )
  const scenOwn = pools.own.filter((it) => it.scenarioCard)
  const scenBorrow = pools.borrow.filter((it) => it.scenarioCard)
  const required = (scenario?.cards.length ?? 0) > 0
  const options: DeckItem[][] = []
  if (required) {
    const best = (l: DeckItem[]) => [...l].sort((a, b) => b.train - a.train)[0]
    if (scenOwn.length) options.push(fill([best(scenOwn)], cands, s))
    if (scenBorrow.length) options.push(fill([best(scenBorrow)], cands, s))
  }
  const missing = required && !options.length
  if (!options.length) options.push(fill([], cands, s))
  let bestItems = options[0]
  let bestEval = evalDeck(bestItems, priority)
  for (const o of options.slice(1)) {
    const e = evalDeck(o, priority)
    if (e.total > bestEval.total) {
      bestItems = o
      bestEval = e
    }
  }
  const order = (it: DeckItem) => (it.scenarioCard ? 0 : it.source === 'borrow' ? 2 : 1)
  bestItems = [...bestItems].sort((a, b) => order(a) - order(b) || SUPPORT_TYPES.indexOf(a.sup.type as SupportType) - SUPPORT_TYPES.indexOf(b.sup.type as SupportType))
  return { items: bestItems, eval: bestEval, mix, scenarioCardMissing: missing, mixMet: bestItems.length === DECK_SIZE && feasible(bestItems, mix, 0) }
}

// ---- replacements for one slot ----
export interface Replacement {
  item: DeckItem
  total: number
  delta: number // vs. the current deck
  breaksMix: boolean // takes the deck outside its type bounds
}

export function replacementsFor(deck: DeckItem[], idx: number, cands: DeckItem[], mix: Mix, priority: DeckPriority): Replacement[] {
  const base = evalDeck(deck, priority).total
  const rest = deck.filter((_, k) => k !== idx)
  const out: Replacement[] = []
  for (const it of cands) {
    if (it.key === deck[idx]?.key || !compatible(rest, it)) continue
    const next = [...rest.slice(0, idx), it, ...rest.slice(idx)]
    const total = evalDeck(next, priority).total
    out.push({ item: it, total, delta: total - base, breaksMix: !feasible(next, mix, 0) })
  }
  return out.sort((a, b) => b.total - a.total)
}
