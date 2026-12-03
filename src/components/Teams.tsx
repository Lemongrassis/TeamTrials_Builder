import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Card, Category, Grade, OwnedState, Skill, Style, TtMeta } from '../types'
import { CATEGORIES, CATEGORY_LABEL, STYLE_LABEL, STYLES } from '../types'
import { useRoster, defaultOwnedState, type CustomSlot } from '../state/store'
import { buildAllTeams, effectiveApt } from '../scoring/optimizer'
import { evalCard, type CardEval, type MatchedSkill } from '../scoring/classify'
import { buildMetaIndex, popRank, type MetaIndex } from '../data/meta'
import { skillIcon } from '../data/load'
import { Avatar } from './Avatar'
import { GradeBadge, StyleBadge } from './ui'

const CATEGORY_METERS: Record<Category, string> = {
  sprint: '1200m',
  mile: '1600m',
  medium: '2000m',
  long: '3000m',
  dirt: '1800m',
}
const ORIGIN_LABEL: Record<string, string> = { inherit: 'Inherit', potential: 'Potential', event: 'Event' }
const GRADE_ORDER: Grade[] = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G']
const gradeRank = (g: Grade) => GRADE_ORDER.indexOf(g)

type EvalFor = (card: Card, style: Style) => CardEval
type AptOf = (card: Card, style: Style) => Grade

// Drag payload shared across all team panels (a horse dragged from one slot to another).
interface DragInfo {
  category: Category
  idx: number // slot index within the team
  cardId: number
}
// A slot's drop target identity + the handler the panel binds for it.
interface SlotDnD {
  onDragStart?: () => void
  onDrop: () => void
}

// A resolved slot: either a horse, or an intentionally empty slot.
interface DisplaySlot {
  style: Style
  card?: Card
  eval?: CardEval
  empty?: boolean
}

// Compact gold/normal counts, now including the bracketed ("low") tiers so they
// don't look ignored — they ARE scored (see classify.ts entryWeight).
function Counts({ ev }: { ev: CardEval }) {
  return (
    <span className="text-[11.5px]">
      <span className="text-gold">{ev.goldCount}g</span>
      {ev.goldBracketCount > 0 && <span className="text-gold/70"> {ev.goldBracketCount}gl</span>}{' '}
      <span className="text-faint">{ev.normalCount}n</span>
      {ev.normalBracketCount > 0 && <span className="text-faint"> {ev.normalBracketCount}nl</span>}
    </span>
  )
}

function SkillChip({ m }: { m: MatchedSkill }) {
  const gold = m.tier === 'gold'
  return (
    <span
      title={`${m.name} — ${m.reason}${m.bracket ? ' (lower priority)' : ''}`}
      className={`inline-flex items-center gap-1.5 rounded-md border py-0.5 pl-1 pr-2 text-[11.5px] ${
        gold ? 'border-gold/25 bg-gold/[0.12] text-gold' : 'border-border bg-surface-2 text-muted'
      }`}
    >
      <img src={skillIcon(m.iconid)} alt="" className="h-4 w-4 rounded" loading="lazy" draggable={false} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
      {m.name}
    </span>
  )
}

function SkillRow({ m }: { m: MatchedSkill }) {
  return (
    <div className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-white/[0.04]">
      <img src={skillIcon(m.iconid)} alt="" className="h-5 w-5 shrink-0 rounded" loading="lazy" draggable={false} />
      <span className="min-w-0 flex-1 truncate text-[13px] text-text" title={m.name}>
        {m.name}
      </span>
      <span className="text-[10px] text-faint">{ORIGIN_LABEL[m.origin]}</span>
      <span className="hidden text-[10px] text-faint sm:inline">· {m.reason}</span>
      <span className={`rounded border px-1 text-[10px] font-bold uppercase ${m.tier === 'gold' ? 'border-gold/40 bg-gold/10 text-gold' : 'border-border bg-surface-2 text-muted'}`}>
        {m.tier}
        {m.bracket ? ' ·low' : ''}
      </span>
    </div>
  )
}

function distGrade(card: Card, category: Category) {
  return category === 'sprint' ? card.apt.short : category === 'mile' ? card.apt.mile : category === 'medium' ? card.apt.medium : category === 'long' ? card.apt.long : card.apt.dirt
}

function WhyPanel({ slot, category, aptOf }: { slot: DisplaySlot; category: Category; aptOf: AptOf }) {
  const ev = slot.eval!
  const card = slot.card!
  return (
    <div className="mt-3 space-y-2.5 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-faint">Assigned aptitudes:</span>
        <GradeBadge grade={aptOf(card, slot.style)} label="Style" />
        <GradeBadge grade={distGrade(card, category)} label="Dist" />
        <GradeBadge grade={category === 'dirt' ? card.apt.dirt : card.apt.turf} label={category === 'dirt' ? 'Dirt' : 'Turf'} />
      </div>
      <div>
        <div className="mb-1 text-[11px] font-semibold text-muted">Matched guaranteed skills ({ev.matched.length})</div>
        {ev.matched.length === 0 ? (
          <div className="px-1.5 text-[11px] text-faint">No guaranteed-activation skills relevant to this style/race.</div>
        ) : (
          <div className="space-y-0.5">
            {ev.matched.map((m) => (
              <SkillRow key={m.skillId} m={m} />
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-faint">
        <span>
          <b className="text-gold">{ev.goldCount}</b> gold{ev.goldBracketCount > 0 && ` (+${ev.goldBracketCount} low)`}
        </span>
        <span>
          <b className="text-text">{ev.normalCount}</b> normal{ev.normalBracketCount > 0 && ` (+${ev.normalBracketCount} low)`}
        </span>
        <span>
          score <b className="text-brand">{ev.score}</b>
        </span>
      </div>
    </div>
  )
}

// Why a horse would not be auto-picked for this slot (shown, but still selectable).
function aptIssues(card: Card, style: Style, category: Category, aptOf: AptOf, minRank: number, requireSurface: boolean): string[] {
  const out: string[] = []
  const sg = aptOf(card, style)
  if (gradeRank(sg) > minRank) out.push(`Style ${sg}`)
  if (category !== 'dirt') {
    const dg = distGrade(card, category)
    if (gradeRank(dg) > minRank) out.push(`Dist ${dg}`)
    if (requireSurface && gradeRank(card.apt.turf) > minRank) out.push(`Turf ${card.apt.turf}`)
  } else if (requireSurface && gradeRank(card.apt.dirt) > minRank) out.push(`Dirt ${card.apt.dirt}`)
  return out
}

interface PickerCtx {
  category: Category
  cards: Card[]
  owned: Record<number, OwnedState>
  evalFor: EvalFor
  aptOf: AptOf
  minRank: number
  requireSurface: boolean
  metaIndex: MetaIndex
  prioritizePopular: boolean
  teamIds: number[] // horses in THIS team
  elsewhere: Map<number, Category> // horses in OTHER teams → their category
  uniqueAcrossTeams: boolean
}

type PickRow = { card: Card; ev: CardEval; grade: Grade; pop?: number; tags: string[]; warn: boolean }

const PICKER_LIMIT = 60

// Pick ANY horse for a slot: searchable, every owned horse (optionally the whole
// dataset). Horses the optimizer would skip are listed below with the reason.
function HorsePicker({ ctx, style, currentId, onPick, onClose }: { ctx: PickerCtx; style: Style; currentId?: number; onPick: (cardId: number | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [showAll, setShowAll] = useState(false)

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const out: PickRow[] = []
    for (const card of ctx.cards) {
      if (card.cardId === currentId) continue
      const st = ctx.owned[card.cardId]
      const isOwned = !!st?.owned
      if (!isOwned && !showAll) continue
      if (needle && !`${card.name} ${card.title}`.toLowerCase().includes(needle)) continue
      const tags = aptIssues(card, style, ctx.category, ctx.aptOf, ctx.minRank, ctx.requireSurface)
      if (!isOwned) tags.push('Not owned')
      if (st && (st.lockedGlobal || st.lockedCategories.includes(ctx.category))) tags.push('Locked')
      const where = ctx.elsewhere.get(card.cardId)
      const inTeam = ctx.teamIds.includes(card.cardId)
      if (inTeam) tags.push('In this team · swap')
      else if (where) tags.push(ctx.uniqueAcrossTeams ? `In ${CATEGORY_LABEL[where]} · move` : `Also in ${CATEGORY_LABEL[where]}`)
      out.push({
        card,
        ev: ctx.evalFor(card, style),
        grade: ctx.aptOf(card, style),
        pop: popRank(ctx.metaIndex, ctx.category, style, card.cardId),
        tags,
        warn: tags.some((t) => !t.startsWith('Also in')),
      })
    }
    out.sort(
      (a, b) =>
        Number(a.warn) - Number(b.warn) ||
        (ctx.prioritizePopular ? (a.pop ?? 999) - (b.pop ?? 999) : 0) ||
        b.ev.score - a.ev.score,
    )
    return out
  }, [ctx, style, currentId, q, showAll])

  const shown = rows.slice(0, PICKER_LIMIT)
  return (
    <>
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div className="absolute right-0 top-full z-30 mt-1.5 flex max-h-[26rem] w-80 flex-col rounded-xl border border-border bg-surface-2 shadow-xl">
        <div className="space-y-1.5 border-b border-border p-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search any horse…"
            className="w-full rounded-lg border border-border bg-surface px-2 py-1 text-[12px] text-text outline-none focus:border-brand"
          />
          <div className="flex items-center justify-between text-[11px] text-faint">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Include not-owned
            </label>
            <button onClick={() => { onPick(null); onClose() }} className="hover:text-text">Leave empty</button>
          </div>
        </div>
        <div className="overflow-auto p-1">
          {shown.length === 0 && <div className="px-2 py-3 text-center text-[11px] text-faint">No horse matches.</div>}
          {shown.map(({ card, ev, grade, pop, tags, warn }) => (
            <button
              key={card.cardId}
              onClick={() => { onPick(card.cardId); onClose() }}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.05] ${warn ? 'opacity-70 hover:opacity-100' : ''}`}
            >
              <Avatar card={card} size={26} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12px] text-text">{card.name}</span>
                  {pop != null && (
                    <span title={`#${pop + 1} most-used here in the top-100`} className="shrink-0 rounded bg-brand/15 px-1 text-[9.5px] font-bold uppercase text-brand">
                      Meta #{pop + 1}
                    </span>
                  )}
                </div>
                <div className="truncate text-[10px] text-faint">
                  {tags.length > 0 ? <span className={warn ? 'text-bad' : ''}>{tags.join(' · ')}</span> : card.title}
                </div>
              </div>
              <span title={`${STYLE_LABEL[style]} aptitude`}>
                <GradeBadge grade={grade} />
              </span>
              <span className="shrink-0">
                <Counts ev={ev} />
              </span>
              <span className="w-9 shrink-0 text-right text-[13px] font-semibold text-text">{ev.score}</span>
            </button>
          ))}
          {rows.length > PICKER_LIMIT && (
            <div className="px-2 py-2 text-center text-[11px] text-faint">+{rows.length - PICKER_LIMIT} more — type to search</div>
          )}
        </div>
      </div>
    </>
  )
}

// Inline running-style switcher: pick a style for THIS horse; skills recompute for the new style.
function StyleSwitcher({ card, current, aptOf, minRank, onPick, onClose }: { card: Card; current: Style; aptOf: AptOf; minRank: number; onPick: (style: Style) => void; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div className="absolute left-0 top-full z-30 mt-1.5 w-44 rounded-xl border border-border bg-surface-2 p-1 shadow-xl">
        {STYLES.map((style) => {
          const grade = aptOf(card, style)
          const below = gradeRank(grade) > minRank
          return (
            <button
              key={style}
              onClick={() => { onPick(style); onClose() }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] hover:bg-white/[0.05] ${style === current ? 'bg-accent-soft' : ''}`}
            >
              <span className="flex items-center gap-1.5" style={{ color: `var(--st-${style})` }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: `var(--st-${style})` }} />
                {STYLE_LABEL[style]}
              </span>
              <span className={below ? 'text-bad' : 'text-faint'} title={below ? 'Below minimum aptitude' : undefined}>
                <GradeBadge grade={grade} />
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}

// Style picker for an EMPTY slot — no card, so no aptitude grades, just the 4 styles.
function StylePicker({ current, onPick, onClose }: { current: Style; onPick: (style: Style) => void; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div className="absolute left-1/2 top-full z-30 mt-1.5 w-44 -translate-x-1/2 rounded-xl border border-border bg-surface-2 p-1 shadow-xl">
        {STYLES.map((style) => (
          <button
            key={style}
            onClick={() => { onPick(style); onClose() }}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] hover:bg-white/[0.05] ${style === current ? 'bg-accent-soft' : ''}`}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: `var(--st-${style})` }} />
            <span style={{ color: `var(--st-${style})` }}>{STYLE_LABEL[style]}</span>
          </button>
        ))}
      </div>
    </>
  )
}

interface SlotActions {
  pick: (cardId: number | null) => void
  setStyle: (style: Style) => void
  dnd: SlotDnD
}

function SlotCard({ slot, category, idx, ctx, aptOf, minRank, act }: { slot: DisplaySlot; category: Category; idx: number; ctx: PickerCtx; aptOf: AptOf; minRank: number; act: SlotActions }) {
  const [whyOpen, setWhyOpen] = useState(false)
  const [swapOpen, setSwapOpen] = useState(false)
  const [styleOpen, setStyleOpen] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const card = slot.card!
  const ev = slot.eval!
  const miniBtn = 'rounded-md border border-border px-2 py-0.5 text-[11px] text-faint hover:text-text'
  const issues = aptIssues(card, slot.style, category, aptOf, minRank, ctx.requireSurface)

  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(card.cardId)); act.dnd.onDragStart?.() }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); act.dnd.onDrop() }}
      className={`group relative cursor-grab rounded-[13px] border bg-surface p-3.5 active:cursor-grabbing ${dragOver ? 'border-brand ring-1 ring-brand/40' : 'border-border'}`}
    >
      <button onClick={() => act.pick(null)} title="Leave this slot empty" className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded text-faint hover:bg-white/10 hover:text-text">
        ✕
      </button>
      <div className="flex items-start gap-3">
        <Avatar card={card} size={46} className="rounded-[10px]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 pr-6">
            {idx === 0 && <span className="shrink-0 rounded border border-brand/50 px-1 text-[10px] font-bold uppercase text-brand">Ace</span>}
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-text" title={card.name}>
              {card.name}
            </span>
            <span className="shrink-0 text-[19px] font-semibold leading-none text-text">{ev.score}</span>
          </div>
          {card.title && <div className="truncate text-[11.5px] text-faint">{card.title}</div>}
          {issues.length > 0 && <div className="truncate text-[10.5px] text-bad" title="Below your minimum aptitude">⚠ {issues.join(' · ')}</div>}
          <div className="mt-2 flex items-center gap-2.5">
            <div className="relative">
              <button onClick={() => setStyleOpen((v) => !v)} title="Change running style" className="-ml-0.5">
                <StyleBadge style={slot.style} full />
              </button>
              {styleOpen && <StyleSwitcher card={card} current={slot.style} aptOf={aptOf} minRank={minRank} onPick={act.setStyle} onClose={() => setStyleOpen(false)} />}
            </div>
            <Counts ev={ev} />
            <div className="ml-auto flex items-center gap-1.5">
              <button onClick={() => setWhyOpen((v) => !v)} className={miniBtn}>Why</button>
              <div className="relative">
                <button onClick={() => setSwapOpen((v) => !v)} className={miniBtn}>Swap</button>
                {swapOpen && <HorsePicker ctx={ctx} style={slot.style} currentId={card.cardId} onPick={act.pick} onClose={() => setSwapOpen(false)} />}
              </div>
            </div>
          </div>
        </div>
      </div>

      {ev.matched.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {ev.matched.map((m) => (
            <SkillChip key={m.skillId} m={m} />
          ))}
        </div>
      )}

      {whyOpen && <WhyPanel slot={slot} category={category} aptOf={aptOf} />}
    </div>
  )
}

function EmptySlot({ style, ctx, act }: { style: Style; ctx: PickerCtx; act: SlotActions }) {
  const [swapOpen, setSwapOpen] = useState(false)
  const [styleOpen, setStyleOpen] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); act.dnd.onDrop() }}
      className={`flex flex-col items-center justify-center gap-2 rounded-[13px] border border-dashed bg-surface/40 p-6 ${dragOver ? 'border-brand ring-1 ring-brand/40' : 'border-border'}`}
    >
      <div className="relative">
        <button onClick={() => setStyleOpen((v) => !v)} title="Change running style for this slot">
          <StyleBadge style={style} full />
        </button>
        {styleOpen && <StylePicker current={style} onPick={act.setStyle} onClose={() => setStyleOpen(false)} />}
      </div>
      <div className="text-[12px] text-faint">Empty slot</div>
      <div className="relative">
        <button onClick={() => setSwapOpen((v) => !v)} className="rounded-md border border-border px-2 py-0.5 text-[11px] text-muted hover:text-text">Add horse</button>
        {swapOpen && <HorsePicker ctx={ctx} style={style} onPick={(id) => id != null && act.pick(id)} onClose={() => setSwapOpen(false)} />}
      </div>
    </div>
  )
}

function TeamPanel({ category, slots, custom, ctx, aptOf, minRank, slotActions, onReset }: {
  category: Category
  slots: DisplaySlot[]
  custom: boolean
  ctx: PickerCtx
  aptOf: AptOf
  minRank: number
  slotActions: (i: number) => SlotActions
  onReset: () => void
}) {
  const filled = slots.filter((s) => !s.empty)
  const total = filled.reduce((s, x) => s + (x.eval?.score ?? 0), 0)
  const dupStyle = new Set(filled.map((s) => s.style)).size < filled.length

  return (
    <section className="rounded-2xl border border-border bg-surface/40 p-4">
      <div className="mb-3 flex items-center justify-between px-1">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-[15px] font-semibold text-text">{CATEGORY_LABEL[category]}</h2>
          <span className="text-[11px] text-faint">{CATEGORY_METERS[category]}</span>
          {custom && (
            <span className="rounded bg-white/10 px-1 text-[10px] font-bold uppercase text-muted" title="Set by hand — the optimizer won't change it">
              Custom
            </span>
          )}
          {dupStyle && <span className="text-[11px] text-bad">· duplicate running styles</span>}
        </div>
        <div className="flex items-center gap-3">
          {custom && (
            <button onClick={onReset} className="rounded-md border border-border px-2 py-0.5 text-[11px] text-brand hover:text-text" title="Let the optimizer pick this team again">
              ↺ Auto
            </button>
          )}
          <div className="flex items-baseline gap-1">
            <span className="text-[18px] font-semibold text-text">{total}</span>
            <span className="text-[10px] uppercase tracking-wide text-faint">pts</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {slots.map((slot, i) =>
          slot.empty ? (
            <EmptySlot key={`${i}-empty`} style={slot.style} ctx={ctx} act={slotActions(i)} />
          ) : (
            <SlotCard key={`${i}-${slot.card!.cardId}`} slot={slot} category={category} idx={i} ctx={ctx} aptOf={aptOf} minRank={minRank} act={slotActions(i)} />
          ),
        )}
      </div>
    </section>
  )
}

// Auto team → 3 explicit slots (missing ones become empty slots on unused styles).
function padAuto(slots: { card: Card; style: Style }[]): CustomSlot[] {
  const out: CustomSlot[] = slots.map((s) => ({ card: s.card.cardId, style: s.style }))
  const free = STYLES.filter((s) => !out.some((o) => o.style === s))
  while (out.length < 3) out.push({ card: null, style: free.shift() ?? 'front' })
  return out
}

export function Teams({ cards, skills, ttMeta }: { cards: Card[]; skills: Record<string, Skill>; ttMeta: TtMeta | null }) {
  const owned = useRoster((s) => s.owned)
  const settings = useRoster((s) => s.settings)
  const overrides = useRoster((s) => s.overrides)
  const custom = useRoster((s) => s.custom)
  const setCustomTeams = useRoster((s) => s.setCustomTeams)
  const metaIndex = useMemo(() => buildMetaIndex(ttMeta), [ttMeta])

  const fixed = useMemo(() => {
    const f: Partial<Record<Category, number[]>> = {}
    for (const cat of CATEGORIES) {
      const t = custom[cat]
      if (t) f[cat] = t.map((s) => s.card).filter((id): id is number => id != null)
    }
    return f
  }, [custom])

  const built = useMemo(
    () =>
      buildAllTeams(cards, skills, owned, {
        potentialLevel: 5,
        includeEvent: settings.includeEvent,
        minAptitude: settings.minAptitude,
        requireSurface: settings.requireSurface,
        uniqueAcrossTeams: settings.uniqueAcrossTeams,
        fixed,
      }),
    [cards, skills, owned, settings, fixed],
  )

  const aptOf = useCallback<AptOf>((card, style) => effectiveApt(card, style, owned[card.cardId]), [owned])
  const minRank = gradeRank(settings.minAptitude)

  const cardById = useMemo(() => {
    const m = new Map<number, Card>()
    for (const c of cards) m.set(c.cardId, c)
    return m
  }, [cards])

  // Effective 3 slots per category: the player's custom team, else the auto pick.
  const teams = useMemo(() => {
    const m = {} as Record<Category, CustomSlot[]>
    for (const cat of CATEGORIES) m[cat] = custom[cat] ?? padAuto(built[cat].team.slots)
    return m
  }, [custom, built])

  // One-time migration of legacy per-slot overrides into custom teams.
  useEffect(() => {
    const patch: Partial<Record<Category, CustomSlot[]>> = {}
    for (const cat of CATEGORIES) {
      const ov = overrides[cat]
      if (!ov || custom[cat] || Object.keys(ov).length === 0) continue
      patch[cat] = padAuto(built[cat].team.slots).map((s) => {
        const o = ov[s.style]
        return { style: o?.style ?? s.style, card: o?.card === 'empty' ? null : typeof o?.card === 'number' ? o.card : s.card }
      })
    }
    if (Object.keys(patch).length) setCustomTeams(patch)
  }, [overrides, custom, built, setCustomTeams])

  const evalForCat = useCallback(
    (category: Category): EvalFor =>
      (card, style) => {
        const st = owned[card.cardId] ?? defaultOwnedState()
        return evalCard(card, style, category, skills, { potentialLevel: st.potential, includeEvent: settings.includeEvent }, STYLE_LABEL[style], CATEGORY_LABEL[category])
      },
    [owned, skills, settings.includeEvent],
  )

  // Put `cardId` into slot i of `cat`. A horse already in this team swaps places;
  // in unique mode a horse from another custom team is taken out of it (an auto
  // team simply re-picks without it).
  const pick = useCallback(
    (cat: Category, i: number, cardId: number | null) => {
      const next = teams[cat].map((s) => ({ ...s }))
      const patch: Partial<Record<Category, CustomSlot[]>> = {}
      const j = cardId == null ? -1 : next.findIndex((s) => s.card === cardId)
      if (j !== -1) next[j].card = next[i].card
      next[i].card = cardId
      patch[cat] = next
      if (cardId != null && settings.uniqueAcrossTeams) {
        for (const other of CATEGORIES) {
          const t = custom[other]
          if (other === cat || !t?.some((s) => s.card === cardId)) continue
          patch[other] = t.map((s) => (s.card === cardId ? { ...s, card: null } : s))
        }
      }
      setCustomTeams(patch)
    },
    [teams, custom, settings.uniqueAcrossTeams, setCustomTeams],
  )

  const setStyle = useCallback(
    (cat: Category, i: number, style: Style) => setCustomTeams({ [cat]: teams[cat].map((s, k) => (k === i ? { ...s, style } : s)) }),
    [teams, setCustomTeams],
  )

  const drag = useRef<DragInfo | null>(null)

  // Drag a horse onto another slot: same team → swap; other team → move it in.
  const handleDrop = useCallback(
    (dstCat: Category, dstIdx: number) => {
      const src = drag.current
      drag.current = null
      if (!src || (src.category === dstCat && src.idx === dstIdx)) return
      if (src.category === dstCat) return pick(dstCat, dstIdx, src.cardId)
      const patch: Partial<Record<Category, CustomSlot[]>> = {}
      const dst = teams[dstCat].map((s) => ({ ...s }))
      const j = dst.findIndex((s) => s.card === src.cardId)
      if (j !== -1) dst[j].card = dst[dstIdx].card
      dst[dstIdx].card = src.cardId
      patch[dstCat] = dst
      patch[src.category] = teams[src.category].map((s, k) => (k === src.idx ? { ...s, card: null } : s))
      setCustomTeams(patch)
    },
    [pick, teams, setCustomTeams],
  )

  const ownedCount = useMemo(() => Object.values(owned).filter((o) => o.owned).length, [owned])
  if (ownedCount === 0) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-10 text-center text-muted">
        Mark the horses you own in the <b className="text-text">Roster</b> tab, then come back to see suggested teams.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {CATEGORIES.map((category) => {
        const evalFor = evalForCat(category)
        const team = teams[category]
        const elsewhere = new Map<number, Category>()
        for (const c of CATEGORIES) if (c !== category) for (const s of teams[c]) if (s.card != null) elsewhere.set(s.card, c)
        const slots: DisplaySlot[] = team.map((s) => {
          const card = s.card != null ? cardById.get(s.card) : undefined
          return card ? { style: s.style, card, eval: evalFor(card, s.style) } : { style: s.style, empty: true }
        })
        const ctx: PickerCtx = {
          category,
          cards,
          owned,
          evalFor,
          aptOf,
          minRank,
          requireSurface: settings.requireSurface,
          metaIndex,
          prioritizePopular: settings.prioritizePopular,
          teamIds: team.map((s) => s.card).filter((id): id is number => id != null),
          elsewhere,
          uniqueAcrossTeams: settings.uniqueAcrossTeams,
        }
        return (
          <TeamPanel
            key={category}
            category={category}
            slots={slots}
            custom={!!custom[category]}
            ctx={ctx}
            aptOf={aptOf}
            minRank={minRank}
            onReset={() => setCustomTeams({ [category]: null })}
            slotActions={(i) => ({
              pick: (id) => pick(category, i, id),
              setStyle: (style) => setStyle(category, i, style),
              dnd: {
                onDragStart: () => {
                  const id = team[i].card
                  if (id != null) drag.current = { category, idx: i, cardId: id }
                },
                onDrop: () => handleDrop(category, i),
              },
            })}
          />
        )
      })}
    </div>
  )
}
