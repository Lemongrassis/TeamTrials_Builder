import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Category, FriendSupport, Grade, OwnedState, OwnedSupport, Style } from '../types'
import type { DumpCard, DumpFriendSupport, DumpSupport } from '../data/umadump'
import type { Mix } from '../scoring/deck'

// Manual per-slot override keyed by the slot's auto-assigned running style.
//  - card:  a chosen cardId, or 'empty' to leave the slot blank (undefined = auto)
//  - style: run the slot's horse in a different style (undefined = the slot's style)
export interface SlotOverride {
  card?: number | 'empty'
  style?: Style
}
export type Overrides = Partial<Record<Category, Partial<Record<Style, SlotOverride>>>>

// A fully manual team for a category: exactly 3 slots, each an explicit horse
// (or null = empty) and running style. Once set, the optimizer no longer
// touches this category, so roster changes can't silently reshuffle it.
export interface CustomSlot {
  card: number | null
  style: Style
}
export type CustomTeams = Partial<Record<Category, CustomSlot[]>>

export interface Settings {
  includeEvent: boolean
  // Pink skills: count a card's evolved skills in place of the ones they grow from.
  includeEvolutions: boolean
  // Count the current scenario's skills (every horse trained there gets them).
  countScenario: boolean
  // Typical race Wit of your trained horses (drives the skill wit check).
  wit: number
  // Floor only, never scored: below it a horse is not suggested for that style / race.
  minAptitude: Grade
  requireSurface: boolean
  uniqueAcrossTeams: boolean
  // In the swap dropdown, sort top-100-popular horses to the top (vs. just
  // highlighting them in score order).
  prioritizePopular: boolean
  theme: 'dark' | 'light'
  // ---- deck builder ----
  // Scenario the deck is trained in (null = the current Global one).
  deckScenario: string | null
  // What a deck card is worth: training power vs. the skills it teaches this horse.
  deckPriority: 'balanced' | 'stats' | 'skills'
  // Borrowed card: any Global card at max limit break, or only my imported friends' cards.
  friendPool: 'any' | 'friends'
  // Rate my cards at the level they have now (from the dump) instead of the max level for their LB.
  deckUseLevel: boolean
  // My own type bounds per race (unset types keep the scenario / race defaults).
  deckMix: Partial<Record<Category, Partial<Mix>>>
  // Leave out my cards below this limit break.
  deckMinLb: number
  // Deck window: show a card's skills only from this fire chance (%) up. Display only.
  deckMinChance: number
}

interface RosterState {
  owned: Record<number, OwnedState>
  settings: Settings
  // Legacy per-slot overrides (migrated into `custom` on first view of Teams).
  overrides: Overrides
  custom: CustomTeams
  // Support-card inventory (supportId → limit break / level) and friends' lendable cards.
  supports: Record<number, OwnedSupport>
  friendSupports: FriendSupport[]
  // actions
  setOwned: (cardId: number, owned: boolean) => void
  setStars: (cardId: number, stars: number) => void
  setPotential: (cardId: number, potential: number) => void
  toggleLockGlobal: (cardId: number) => void
  toggleLockCategory: (cardId: number, category: Category) => void
  bulkOwn: (cardIds: number[], owned: boolean) => void
  updateSettings: (patch: Partial<Settings>) => void
  // Replace every listed category's custom team (null = back to auto) and drop
  // its legacy overrides. Several categories at once for cross-team moves.
  setCustomTeams: (patch: Partial<Record<Category, CustomSlot[] | null>>) => void
  setAptStyle: (cardId: number, style: Style, grade: Grade | null) => void
  importData: (data: RosterExport) => void
  // Mark the given cards owned (with stars/potential when known). With `replace`,
  // every other card is marked not owned (locks and aptitude overrides are kept).
  importOwnedCards: (cards: DumpCard[], replace: boolean) => void
  reset: () => void
  setSupport: (supportId: number, s: OwnedSupport | null) => void
  // With `replace`, every card not in the dump is dropped from the inventory.
  importSupports: (supports: DumpSupport[], replace: boolean) => void
  setFriendSupports: (friends: DumpFriendSupport[]) => void
}

// Shape of the JSON produced by exportRoster() / accepted by importData().
export interface RosterExport {
  app?: string
  version?: number
  owned?: Record<number, OwnedState>
  overrides?: Overrides
  custom?: CustomTeams
  settings?: Partial<Settings>
  supports?: Record<number, OwnedSupport>
  friendSupports?: FriendSupport[]
}

export const defaultOwnedState = (): OwnedState => ({
  owned: false,
  stars: 3,
  potential: 5,
  lockedGlobal: false,
  lockedCategories: [],
})

function ensure(owned: Record<number, OwnedState>, id: number): OwnedState {
  return owned[id] ?? defaultOwnedState()
}

export const useRoster = create<RosterState>()(
  persist(
    (set) => ({
      owned: {},
      overrides: {},
      custom: {},
      supports: {},
      friendSupports: [],
      settings: {
        includeEvent: false,
        includeEvolutions: true,
        countScenario: false,
        wit: 1200,
        minAptitude: 'E', requireSurface: true, uniqueAcrossTeams: true, prioritizePopular: false, theme: 'dark',
        deckScenario: null, deckPriority: 'balanced', friendPool: 'any', deckUseLevel: false, deckMix: {}, deckMinLb: 0, deckMinChance: 0 },

      setOwned: (cardId, owned) =>
        set((s) => ({ owned: { ...s.owned, [cardId]: { ...ensure(s.owned, cardId), owned } } })),

      setStars: (cardId, stars) =>
        set((s) => ({
          owned: { ...s.owned, [cardId]: { ...ensure(s.owned, cardId), stars } },
        })),

      setPotential: (cardId, potential) =>
        set((s) => ({
          owned: { ...s.owned, [cardId]: { ...ensure(s.owned, cardId), potential } },
        })),

      toggleLockGlobal: (cardId) =>
        set((s) => {
          const cur = ensure(s.owned, cardId)
          return { owned: { ...s.owned, [cardId]: { ...cur, lockedGlobal: !cur.lockedGlobal } } }
        }),

      toggleLockCategory: (cardId, category) =>
        set((s) => {
          const cur = ensure(s.owned, cardId)
          const has = cur.lockedCategories.includes(category)
          const lockedCategories = has
            ? cur.lockedCategories.filter((c) => c !== category)
            : [...cur.lockedCategories, category]
          return { owned: { ...s.owned, [cardId]: { ...cur, lockedCategories } } }
        }),

      bulkOwn: (cardIds, owned) =>
        set((s) => {
          const next = { ...s.owned }
          for (const id of cardIds) next[id] = { ...ensure(s.owned, id), owned }
          return { owned: next }
        }),

      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      setCustomTeams: (patch) =>
        set((s) => {
          const custom = { ...s.custom }
          const overrides = { ...s.overrides }
          for (const [cat, slots] of Object.entries(patch) as [Category, CustomSlot[] | null][]) {
            if (slots) custom[cat] = slots
            else delete custom[cat]
            delete overrides[cat]
          }
          return { custom, overrides }
        }),

      setAptStyle: (cardId, style, grade) =>
        set((s) => {
          const cur = ensure(s.owned, cardId)
          const aptStyle = { ...(cur.aptStyle ?? {}) }
          if (grade == null) delete aptStyle[style]
          else aptStyle[style] = grade
          return { owned: { ...s.owned, [cardId]: { ...cur, aptStyle } } }
        }),

      importData: (data) =>
        set((s) => ({
          owned: data.owned ?? s.owned,
          overrides: data.overrides ?? s.overrides,
          custom: data.custom ?? (data.overrides ? {} : s.custom),
          settings: data.settings ? { ...s.settings, ...data.settings } : s.settings,
          supports: data.supports ?? s.supports,
          friendSupports: data.friendSupports ?? s.friendSupports,
        })),

      importOwnedCards: (cards, replace) =>
        set((s) => {
          const next: Record<number, OwnedState> = {}
          for (const [id, st] of Object.entries(s.owned)) next[+id] = replace ? { ...st, owned: false } : st
          for (const c of cards) {
            const cur = ensure(s.owned, c.cardId)
            next[c.cardId] = {
              ...cur,
              owned: true,
              stars: c.stars ?? cur.stars,
              potential: c.potential ?? cur.potential,
            }
          }
          return { owned: next }
        }),

      reset: () => set({ owned: {}, overrides: {}, custom: {} }),

      setSupport: (supportId, sup) =>
        set((s) => {
          const supports = { ...s.supports }
          if (sup) supports[supportId] = sup
          else delete supports[supportId]
          return { supports }
        }),

      importSupports: (list, replace) =>
        set((s) => {
          const supports: Record<number, OwnedSupport> = replace ? {} : { ...s.supports }
          for (const c of list) supports[c.supportId] = { lb: c.lb, level: c.level }
          return { supports }
        }),

      setFriendSupports: (friends) => set({ friendSupports: friends }),
    }),
    {
      name: 'uma-tt-builder-v1',
      version: 2,
      // v2: aptitudes no longer scored; the old 'D' default floor becomes 'E' (parents fix up to E).
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<RosterState>
        if (version < 2 && p.settings?.minAptitude === 'D') p.settings = { ...p.settings, minAptitude: 'E' }
        return p as RosterState
      },
      // Deep-merge persisted state so new settings get their defaults for existing users.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<RosterState>
        return {
          ...current,
          ...p,
          custom: p.custom ?? {},
          supports: p.supports ?? {},
          friendSupports: p.friendSupports ?? [],
          settings: { ...current.settings, ...(p.settings ?? {}) },
        }
      },
    },
  ),
)

// Snapshot of the roster suitable for download as a JSON backup.
export function exportRoster(): RosterExport {
  const s = useRoster.getState()
  return { app: 'uma-tt-builder', version: 1, owned: s.owned, custom: s.custom, settings: s.settings, supports: s.supports, friendSupports: s.friendSupports }
}
