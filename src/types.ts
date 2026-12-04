// ---- Running styles & race categories ----
export type Style = 'front' | 'pace' | 'late' | 'end'
export type Category = 'sprint' | 'mile' | 'medium' | 'long' | 'dirt'
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'

export const STYLES: Style[] = ['front', 'pace', 'late', 'end']
export const CATEGORIES: Category[] = ['sprint', 'mile', 'medium', 'long', 'dirt']

export const STYLE_LABEL: Record<Style, string> = {
  front: 'Front Runner',
  pace: 'Pace Chaser',
  late: 'Late Surger',
  end: 'End Closer',
}
export const CATEGORY_LABEL: Record<Category, string> = {
  sprint: 'Sprint',
  mile: 'Mile',
  medium: 'Medium',
  long: 'Long',
  dirt: 'Dirt',
}

// The distance aptitude each category checks (dirt also requires dirt surface).
export const CATEGORY_DISTANCE: Record<Category, 'short' | 'mile' | 'medium' | 'long' | null> = {
  sprint: 'short',
  mile: 'mile',
  medium: 'medium',
  long: 'long',
  dirt: null, // dirt races span distances; we only require the dirt surface aptitude
}

// ---- Raw dataset (public/data) ----
export interface Skill {
  id: number
  name: string
  rarity: number // 1 normal, 2 gold, 3/4/5 unique, 6 evolution
  iconid: number
  desc: string
}

export interface PotentialSkill {
  id: number
  rank: number // 0 innate (never here), 1-5 talent/awakening level
}

export interface Card {
  cardId: number
  charId: number
  name: string
  title: string
  rarity: number // base ★
  img: string // for thumb url: chara_stand_{img}.png
  urlName: string
  apt: Record<'turf' | 'dirt' | 'short' | 'mile' | 'medium' | 'long' | Style, Grade>
  defaultStyle: Style | null
  unique: number[]
  innate: number[]
  potential: PotentialSkill[]
  event: number[]
  obtained: string | null
  releaseEn: string | null
}

export interface Dataset {
  version: string
  cardCount: number
  cards: Card[]
}

// ---- Team Trials skill values (public/data/tt_values.json, scripts/build_tt_values.py) ----
export interface SkillValue {
  // activation chance in %, flat [style][category]: index = styleIdx * 5 + categoryIdx
  p: number[]
  pas?: 1 // stat passive: fires at the start, no wit check
  t?: string[] // what the chance depends on: field / track / weather / ground / season / rush / ...
}
export interface Evolution {
  old: number
  new: number
  cond: string[][] // AND of groups, OR inside a group
}
export interface TtValues {
  skills: Record<string, SkillValue>
  uniqueUp: Record<string, number> // 1-2★ card → its upgraded unique at ★3+
  evolutions: Record<string, Evolution[]> // cardId → global evolutions
  scenario: Record<string, number[]> // scenario name → skills any horse can get there
  currentScenario: string // the Global scenario everyone trains in now: its skills aren't counted
  versions?: Record<string, number[]> // skill → its linked versions (◎/○ upgrade, gold ↔ white base)
  model: { courses: Record<Category, number> }
}

// ---- Top-100 Team Trials meta (public/data/tt_meta.json) ----
export interface TtSkillEntry {
  skillId: number
  count: number
}
export interface TtSupportEntry {
  supportId: number
  count: number
}
export interface TtBuildEntry {
  supports: number[] // the full support-card deck used to train the horse
  count: number
  bestRank: number | null // best (lowest) top-100 rank that ran this deck
}
export interface TtStats {
  speed: number
  stamina: number
  power: number
  guts: number
  wiz: number
  n: number
}
// A specific CARD (costume) within a (race × style) cell, with its own breakdown.
export interface TtCharEntry {
  cardId: number
  charId: number
  count: number
  stats: TtStats | null
  skills: TtSkillEntry[]
  supports: TtSupportEntry[]
  builds: TtBuildEntry[]
}
export interface TtCell {
  stats: TtStats | null
  chars: TtCharEntry[]
  skills: TtSkillEntry[]
  supports: TtSupportEntry[]
  builds: TtBuildEntry[]
}

// Support-card lookup (public/data/supports.json)
export type SupportType = 'speed' | 'stamina' | 'power' | 'guts' | 'intelligence' | 'friend' | 'group'
export interface SupportCard {
  charId?: number
  name: string
  title: string
  rarity: number | null // 1 R, 2 SR, 3 SSR
  type: string | null // speed/stamina/power/guts/intelligence/friend/group
  urlName: string | null
  hintSkills?: number[] // skills taught via training hints ("random")
  eventSkills?: number[] // skills from the support's story events ("event")
  releaseEn?: string | null // EN/global release date (falsy = not on global)
  // [effect id, Lv1, Lv5, Lv10, …, Lv50]; -1 = unchanged from the previous milestone
  effects?: number[][]
  unique?: { level: number; effects: [number, number][] } | null
}

// Global scenarios, oldest first (public/data/scenarios.json)
export interface ScenarioInfo {
  id: number
  name: string
  linkedChars: number[]
  cards: number[] // the scenario's own friend / group support cards
}

// ---- Support-card inventory (persisted) ----
export interface OwnedSupport {
  lb: number // limit breaks 0-4
  level?: number // current level, when known from a dump
}
export interface FriendSupport {
  supportId: number
  lb: number
  owner: string
}
export interface TtMeta {
  teams: number
  rankedTeams?: number
  generated: string
  byCatStyle: Partial<Record<Category, Partial<Record<Style, TtCell>>>>
}

// ---- Per-card account state (persisted) ----
export interface OwnedState {
  owned: boolean
  stars: number // 1-5 (rarity the user actually has)
  potential: number // 1-5 awakening level reached
  lockedGlobal: boolean
  lockedCategories: Category[]
  // Manual style-aptitude overrides (e.g. raised in-game). Only set styles override the base.
  aptStyle?: Partial<Record<Style, Grade>>
}
