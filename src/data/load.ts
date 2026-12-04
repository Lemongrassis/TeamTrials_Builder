import type { Card, Dataset, ScenarioInfo, Skill, SupportCard, TtMeta, TtValues } from '../types'
import { setValues } from '../scoring/value'

const base = import.meta.env.BASE_URL

// Data files change without the page changing (e.g. a new top-100 capture), and a hard reload
// doesn't refresh fetch() requests. 'no-cache' revalidates with the server each load: an
// unchanged file costs a tiny 304, a changed one is downloaded fresh.
const getData = (path: string) => fetch(`${base}data/${path}`, { cache: 'no-cache' })

export interface GameData {
  cards: Card[]
  skills: Record<string, Skill>
  version: string
  ttMeta: TtMeta | null
  supports: Record<string, SupportCard>
  values: TtValues | null
  scenarios: ScenarioInfo[]
}

let cache: Promise<GameData> | null = null

async function optional<T>(path: string): Promise<T | null> {
  try {
    const r = await getData(path)
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

export function loadGameData(): Promise<GameData> {
  if (cache) return cache
  cache = (async () => {
    const [dsRes, skRes] = await Promise.all([getData('dataset.json'), getData('skills.json')])
    if (!dsRes.ok) throw new Error(`dataset.json ${dsRes.status}`)
    if (!skRes.ok) throw new Error(`skills.json ${skRes.status}`)
    const ds: Dataset = await dsRes.json()
    const skills: Record<string, Skill> = await skRes.json()
    // Optional files: the app still works without them (scores are 0 without tt_values).
    const [ttMeta, supports, values, scenarios, effects] = await Promise.all([
      optional<TtMeta>('tt_meta.json'),
      optional<Record<string, SupportCard>>('supports.json'),
      optional<TtValues>('tt_values.json'),
      optional<ScenarioInfo[]>('scenarios.json'),
      optional<Record<string, Pick<SupportCard, 'charId' | 'effects' | 'unique'>>>('support_effects.json'),
    ])
    setValues(values)
    // deck-builder data (character, effects by level) lives in its own file
    if (supports && effects) for (const [id, e] of Object.entries(effects)) if (supports[id]) Object.assign(supports[id], e)
    return { cards: ds.cards, skills, version: ds.version, ttMeta, supports: supports ?? {}, values, scenarios: scenarios ?? [] }
  })()
  return cache
}

// Image URL helpers (gametora hosting).
export const charThumb = (card: Card) =>
  `https://gametora.com/images/umamusume/characters/thumb/chara_stand_${card.img}.png`
export const charIcon = (card: Card) =>
  `https://gametora.com/images/umamusume/characters/icons/chr_icon_${card.cardId}.png`
export const skillIcon = (iconid: number) =>
  `https://media.gametora.com/umamusume/skills/icon/${iconid}.png`
export const supportIcon = (supportId: number) =>
  `https://gametora.com/images/umamusume/supports/support_card_s_${supportId}.png`
