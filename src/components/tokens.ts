import type { Style } from '../types'
import type { Kind } from '../scoring/value'

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
export const pct = (x: number) => `${Math.round(x * 100)}%`

export const btn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 h-8 text-[13px] text-muted transition-colors hover:border-border-strong hover:text-text disabled:opacity-40'
export const btnGhost =
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 h-7 text-[12.5px] text-muted transition-colors hover:bg-hover hover:text-text'
export const btnPrimary =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3 h-8 text-[13px] font-medium text-primary-fg transition-opacity hover:opacity-90'
export const input =
  'h-9 rounded-lg border border-border bg-surface px-3 text-[13.5px] text-text outline-none transition-colors placeholder:text-faint focus:border-border-strong'

export const ICON = {
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
  swap: 'M7 16V4m0 0L3 8m4-4 4 4M17 8v12m0 0 4-4m-4 4-4-4',
  close: 'M18 6 6 18M6 6l12 12',
  chevron: 'm6 9 6 6 6-6',
  info: 'M12 16v-4m0-4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
  reset: 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5',
  plus: 'M12 5v14M5 12h14',
  lock: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z',
  sliders: 'M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6',
  sun: 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z',
  download: 'M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  upload: 'M12 21V9m0 0 4 4m-4-4-4 4M4 7V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2',
  menu: 'M4 6h16M4 12h16M4 18h16',
  cards: 'M8 4h11a1 1 0 0 1 1 1v13M5 7h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z',
}
export const KIND_LABEL: Record<Kind, string> = { unique: 'Unique', gold: 'Gold', evolved: 'Pink', white: 'White' }
export const KIND_TEXT: Record<Kind, string> = {
  unique: 'text-unique',
  gold: 'text-gold',
  evolved: 'text-pink',
  white: 'text-text',
}
export const KIND_VAR: Record<Kind, string> = {
  unique: 'var(--k-unique)',
  gold: 'var(--k-gold)',
  evolved: 'var(--k-pink)',
  white: 'var(--k-white)',
}
export const STYLE_VAR: Record<Style, string> = {
  front: 'var(--st-front)',
  pace: 'var(--st-pace)',
  late: 'var(--st-late)',
  end: 'var(--st-end)',
}
