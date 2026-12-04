// Parsers for account dumps produced by umadump (https://github.com/jalbarrang/umadump
// and its forks) and the older API-capture tools it replaced.
//
// Supported shapes (support cards and friends: see parseSupportDump below):
//  - card_data.json            → [{ card_id, rarity, talent_level, ... }]  (owned characters)
//  - API capture               → { data: { card_list: [...] } } / { card_list: [...] }
//  - trained_chara_data.json / legacy umadump data.json (veteran list)
//                              → [{ trained_chara_id, card_id, ... }]  (only proves ownership)

export interface DumpCard {
  cardId: number
  stars?: number // 1-5 (in-game rarity the card has been raised to)
  potential?: number // 1-5 (talent_level / awakening)
}

export interface ParsedDump {
  kind: 'cards' | 'veterans'
  cards: DumpCard[]
}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

function clampLevel(v: unknown): number | undefined {
  const n = Number(v)
  return Number.isFinite(n) && n >= 1 ? Math.min(5, Math.round(n)) : undefined
}

function findArray(root: unknown, keys: string[]): unknown[] | null {
  if (Array.isArray(root)) return root
  if (!isObj(root)) return null
  for (const k of keys) if (Array.isArray(root[k])) return root[k] as unknown[]
  if (isObj(root.data)) return findArray(root.data, keys)
  return null
}

// Returns null when the JSON isn't a recognised umadump file.
export function parseUmadump(json: unknown): ParsedDump | null {
  // Owned character cards: card_data.json or a captured card_list.
  const cardRows = findArray(json, ['card_data', 'card_list'])
  if (cardRows) {
    const rows = cardRows.filter(isObj)
    if (rows.length && rows.every((r) => typeof r.card_id === 'number')) {
      const veteran = rows.some((r) => 'trained_chara_id' in r)
      if (veteran) return { kind: 'veterans', cards: dedupe(rows.map((r) => ({ cardId: r.card_id as number }))) }
      return {
        kind: 'cards',
        cards: dedupe(
          rows.map((r) => ({
            cardId: r.card_id as number,
            stars: clampLevel(r.rarity),
            potential: clampLevel(r.talent_level),
          })),
        ),
      }
    }
  }

  // Veteran list: trained_chara_data.json, or wrapped as { trained_chara_data | trained_chara }.
  const vetRows = findArray(json, ['trained_chara_data', 'trained_chara'])
  if (vetRows) {
    const rows = vetRows.filter(isObj)
    if (rows.length && rows.every((r) => typeof r.card_id === 'number')) {
      return { kind: 'veterans', cards: dedupe(rows.map((r) => ({ cardId: r.card_id as number }))) }
    }
  }
  return null
}

// ---- Support cards ----
//  - support_card_data.json → [{ support_card_id, limit_break_count, extra_data: { level } }]
//    (also wrapped as { support_card_data | support_card_list } / { data: { … } })
//  - friend_data.json       → { user_info_summary_list: [{ name, user_support_card: { support_card_id, limit_break_count } }] }

export interface DumpSupport {
  supportId: number
  lb: number
  level?: number
}
export interface DumpFriendSupport {
  supportId: number
  lb: number
  owner: string
}
export type ParsedSupportDump = { kind: 'supports'; supports: DumpSupport[] } | { kind: 'friends'; friends: DumpFriendSupport[] }

const lbOf = (v: unknown) => Math.max(0, Math.min(4, Math.round(Number(v) || 0)))

export function parseSupportDump(json: unknown): ParsedSupportDump | null {
  const rows = findArray(json, ['support_card_data', 'support_card_list'])
  if (rows) {
    const objs = rows.filter(isObj)
    if (objs.length && objs.every((r) => typeof r.support_card_id === 'number')) {
      const by = new Map<number, DumpSupport>()
      for (const r of objs) {
        const extra = isObj(r.extra_data) ? r.extra_data : {}
        const lvl = Number(extra.level ?? r.level)
        const s: DumpSupport = { supportId: r.support_card_id as number, lb: lbOf(r.limit_break_count), level: Number.isFinite(lvl) && lvl > 0 ? lvl : undefined }
        const prev = by.get(s.supportId)
        if (!prev || s.lb > prev.lb || (s.lb === prev.lb && (s.level ?? 0) > (prev.level ?? 0))) by.set(s.supportId, s)
      }
      return { kind: 'supports', supports: [...by.values()] }
    }
  }
  const root = isObj(json) && isObj(json.data) ? json.data : json
  if (isObj(root) && Array.isArray(root.user_info_summary_list)) {
    const friends: DumpFriendSupport[] = []
    const seen = new Set<string>()
    for (const u of root.user_info_summary_list.filter(isObj)) {
      const sc = isObj(u.user_support_card) ? u.user_support_card : null
      if (!sc || typeof sc.support_card_id !== 'number') continue
      const owner = typeof u.name === 'string' && u.name ? u.name : String(u.viewer_id ?? 'friend')
      const key = `${owner}:${sc.support_card_id}`
      if (seen.has(key)) continue
      seen.add(key)
      friends.push({ supportId: sc.support_card_id, lb: lbOf(sc.limit_break_count), owner })
    }
    if (friends.length) return { kind: 'friends', friends }
  }
  return null
}

// Keep one entry per card, preferring the highest stars / potential seen.
function dedupe(cards: DumpCard[]): DumpCard[] {
  const by = new Map<number, DumpCard>()
  for (const c of cards) {
    const prev = by.get(c.cardId)
    if (!prev) by.set(c.cardId, c)
    else
      by.set(c.cardId, {
        cardId: c.cardId,
        stars: Math.max(prev.stars ?? 0, c.stars ?? 0) || undefined,
        potential: Math.max(prev.potential ?? 0, c.potential ?? 0) || undefined,
      })
  }
  return [...by.values()]
}
