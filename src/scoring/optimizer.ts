import type { Card, Category, Grade, OwnedState, Skill, Style } from '../types'
import { CATEGORY_DISTANCE, STYLES, CATEGORIES } from '../types'
import { evalCard, type CardEval, type ScoreOptions } from './value'

const GRADE_ORDER: Grade[] = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G']
export function gradeRank(g: Grade): number {
  const i = GRADE_ORDER.indexOf(g)
  return i === -1 ? 99 : i
}

// Effective style aptitude = the per-card manual override, falling back to the base grade.
export function effectiveApt(card: Card, style: Style, st?: OwnedState): Grade {
  return st?.aptStyle?.[style] ?? card.apt[style]
}

export interface BuildOptions extends Omit<ScoreOptions, 'stars' | 'potential'> {
  // Aptitudes are not scored (parents raise them), only used as a floor:
  // below this grade a horse is not suggested for that style / race.
  minAptitude: Grade
  requireSurface: boolean
}

export interface Slot {
  card: Card
  style: Style
  eval: CardEval
}
export interface Team {
  category: Category
  slots: Slot[]
  total: number
  complete: boolean // 3 distinct styles filled
}
export interface Candidate {
  card: Card
  style: Style
  eval: CardEval
}

// Why a horse is below the aptitude floor for a slot (empty = eligible).
export function aptIssues(
  card: Card,
  style: Style,
  category: Category,
  opts: { minAptitude: Grade; requireSurface: boolean },
  st?: OwnedState,
): string[] {
  const { minAptitude, requireSurface } = opts
  const floor = gradeRank(minAptitude)
  const out: string[] = []
  const sg = effectiveApt(card, style, st)
  if (gradeRank(sg) > floor) out.push(`style ${sg}`)
  const dist = CATEGORY_DISTANCE[category]
  if (dist) {
    if (gradeRank(card.apt[dist]) > floor) out.push(`distance ${card.apt[dist]}`)
    if (requireSurface && gradeRank(card.apt.turf) > floor) out.push(`turf ${card.apt.turf}`)
  } else if (requireSurface && gradeRank(card.apt.dirt) > floor) out.push(`dirt ${card.apt.dirt}`)
  return out
}

const isLocked = (state: OwnedState, category: Category) => state.lockedGlobal || state.lockedCategories.includes(category)

export function scoreOptsFor(
  st: OwnedState | undefined,
  o: Pick<ScoreOptions, 'includeEvent' | 'includeEvolutions' | 'countScenario' | 'wit'>,
): ScoreOptions {
  return {
    includeEvent: o.includeEvent,
    includeEvolutions: o.includeEvolutions,
    countScenario: o.countScenario,
    wit: o.wit,
    stars: st?.stars ?? 3,
    potential: st?.potential ?? 5,
  }
}

export function candidatesFor(
  category: Category,
  cards: Card[],
  skills: Record<string, Skill>,
  owned: Record<number, OwnedState>,
  opts: BuildOptions,
): Candidate[] {
  const out: Candidate[] = []
  for (const card of cards) {
    const st = owned[card.cardId]
    if (!st || !st.owned || isLocked(st, category)) continue
    const so = scoreOptsFor(st, opts)
    for (const style of STYLES) {
      if (aptIssues(card, style, category, opts, st).length) continue
      out.push({ card, style, eval: evalCard(card, style, category, skills, so) })
    }
  }
  return out
}

const STYLE_TRIPLES: Style[][] = (() => {
  const t: Style[][] = []
  for (let i = 0; i < STYLES.length; i++)
    for (let j = i + 1; j < STYLES.length; j++)
      for (let k = j + 1; k < STYLES.length; k++) t.push([STYLES[i], STYLES[j], STYLES[k]])
  return t
})()

const TOP_K = 20

// Best 3 horses on 3 distinct styles (a shared style loses the position bonus). A character
// can run once: two costumes (cards) of the same horse never share a team.
export function buildTeam(category: Category, cands: Candidate[], opts?: { excludeCharIds?: Set<number> }): Team {
  const exclude = opts?.excludeCharIds
  const byStyle = new Map<Style, Candidate[]>()
  for (const s of STYLES) byStyle.set(s, [])
  for (const c of cands) if (!exclude?.has(c.card.charId)) byStyle.get(c.style)!.push(c)
  for (const s of STYLES) byStyle.set(s, byStyle.get(s)!.sort((a, b) => b.eval.score - a.eval.score).slice(0, TOP_K))

  let best: Slot[] = []
  let bestTotal = -1
  for (const [s1, s2, s3] of STYLE_TRIPLES) {
    for (const c1 of byStyle.get(s1)!)
      for (const c2 of byStyle.get(s2)!) {
        if (c2.card.charId === c1.card.charId) continue
        for (const c3 of byStyle.get(s3)!) {
          if (c3.card.charId === c1.card.charId || c3.card.charId === c2.card.charId) continue
          const total = c1.eval.score + c2.eval.score + c3.eval.score
          if (total > bestTotal) {
            bestTotal = total
            best = [c1, c2, c3].map((c) => ({ card: c.card, style: c.style, eval: c.eval }))
          }
        }
      }
  }

  if (best.length < 3) {
    const used = new Set<number>()
    const usedStyles = new Set<Style>()
    const slots: Slot[] = []
    for (const c of [...cands].filter((c) => !exclude?.has(c.card.charId)).sort((a, b) => b.eval.score - a.eval.score)) {
      if (slots.length >= 3) break
      if (used.has(c.card.charId) || usedStyles.has(c.style)) continue
      used.add(c.card.charId)
      usedStyles.add(c.style)
      slots.push({ card: c.card, style: c.style, eval: c.eval })
    }
    return { category, slots, total: slots.reduce((s, x) => s + x.eval.score, 0), complete: slots.length === 3 }
  }
  best.sort((a, b) => b.eval.score - a.eval.score) // ace first
  return { category, slots: best, total: bestTotal, complete: true }
}

export function buildAllTeams(
  cards: Card[],
  skills: Record<string, Skill>,
  owned: Record<number, OwnedState>,
  opts: BuildOptions & { uniqueAcrossTeams?: boolean; fixed?: Partial<Record<Category, number[]>> },
): Record<Category, { team: Team; candidates: Candidate[] }> {
  const result = {} as Record<Category, { team: Team; candidates: Candidate[] }>
  const byCat = {} as Record<Category, Candidate[]>
  for (const category of CATEGORIES) byCat[category] = candidatesFor(category, cards, skills, owned, opts)

  if (!opts.uniqueAcrossTeams) {
    for (const category of CATEGORIES) result[category] = { team: buildTeam(category, byCat[category]), candidates: byCat[category] }
    return result
  }
  // A horse (character, in any costume) can run in one team only: most-constrained category first.
  const distinct = (c: Candidate[]) => new Set(c.map((x) => x.card.charId)).size
  const order = [...CATEGORIES].sort((a, b) => distinct(byCat[a]) - distinct(byCat[b]))
  const used = new Set<number>()
  const fixed = opts.fixed ?? {}
  const charOf = new Map(cards.map((c) => [c.cardId, c.charId]))
  for (const ids of Object.values(fixed)) for (const id of ids ?? []) used.add(charOf.get(id) ?? -id)
  for (const category of order) {
    if (fixed[category]) {
      result[category] = { team: { category, slots: [], total: 0, complete: false }, candidates: byCat[category] }
      continue
    }
    const team = buildTeam(category, byCat[category], { excludeCharIds: used })
    for (const slot of team.slots) used.add(slot.card.charId)
    result[category] = { team, candidates: byCat[category] }
  }
  return result
}
