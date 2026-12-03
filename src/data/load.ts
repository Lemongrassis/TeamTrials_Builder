import type { Card, Dataset, Skill, SupportCard, TtMeta, TtValues } from '../types'
import { setValues } from '../scoring/value'

const base = import.meta.env.BASE_URL

export interface GameData {
  cards: Card[]
  skills: Record<string, Skill>
  version: string
  ttMeta: TtMeta | null
  supports: Record<string, SupportCard>
  values: TtValues | null
}

let cache: Promise<GameData> | null = null

async function optional<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${base}data/${path}`)
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

export function loadGameData(): Promise<GameData> {
  if (cache) return cache
  cache = (async () => {
    const [dsRes, skRes] = await Promise.all([fetch(`${base}data/dataset.json`), fetch(`${base}data/skills.json`)])
    if (!dsRes.ok) throw new Error(`dataset.json ${dsRes.status}`)
    if (!skRes.ok) throw new Error(`skills.json ${skRes.status}`)
    const ds: Dataset = await dsRes.json()
    const skills: Record<string, Skill> = await skRes.json()
    // Optional files: the app still works without them (scores are 0 without tt_values).
    const [ttMeta, supports, values] = await Promise.all([
      optional<TtMeta>('tt_meta.json'),
      optional<Record<string, SupportCard>>('supports.json'),
      optional<TtValues>('tt_values.json'),
    ])
    setValues(values)
    return { cards: ds.cards, skills, version: ds.version, ttMeta, supports: supports ?? {}, values }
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
