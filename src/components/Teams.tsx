import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Card, Category, OwnedState, ScenarioInfo, Skill, Style, SupportCard, TtMeta } from '../types'
import { CATEGORIES, CATEGORY_LABEL, STYLE_LABEL, STYLES } from '../types'
import { useRoster, defaultOwnedState, type CustomSlot, type Settings } from '../state/store'
import { aptIssues, buildAllTeams, effectiveApt, gradeRank, scoreOptsFor } from '../scoring/optimizer'
import { evalCard, TAG_LABEL, type CardEval, type ScoredSkill } from '../scoring/value'
import { buildMetaIndex, popRank, type MetaIndex } from '../data/meta'
import { Avatar } from './Avatar'
import { DeckBuilder } from './DeckBuilder'
import { GradeBadge, Icon, KindTag, Popover, ScenarioTag, SkillIcon, StyleBadge } from './ui'
import { ICON, KIND_TEXT, KIND_VAR, btnGhost, fmt, input, pct } from './tokens'

const CATEGORY_METERS: Record<Category, string> = {
  sprint: '1000–1400m',
  mile: '1600m',
  medium: '1800–2400m',
  long: '2500m+',
  dirt: 'Dirt',
}

type EvalFor = (card: Card, style: Style) => CardEval

interface DragInfo {
  category: Category
  idx: number
  cardId: number
}
interface SlotDnD {
  onDragStart?: () => void
  onDrop: () => void
}
interface DisplaySlot {
  style: Style
  card?: Card
  eval?: CardEval
  empty?: boolean
}

function originText(s: ScoredSkill, skills: Record<string, Skill>): string {
  switch (s.origin) {
    case 'unique':
      return 'Unique'
    case 'innate':
      return 'Innate'
    case 'potential':
      return `Potential ${s.potentialRank ?? ''}`.trim()
    case 'event':
      return 'Event'
    case 'evolved':
      return `Evolves from ${skills[String(s.evolvedFrom)]?.name ?? 'a skill'}`
  }
}

// One thin segment per counted skill, width ∝ its expected points.
function ValueStrip({ ev, scale }: { ev: CardEval; scale: number }) {
  const counted = ev.skills.filter((s) => s.counted && s.value > 0)
  const width = scale > 0 ? Math.max(4, (100 * ev.score) / scale) : 0
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
      <div className="flex h-full gap-px" style={{ width: `${width}%` }}>
        {counted.map((s) => (
          <div
            key={s.skillId}
            title={`${s.name} · ${fmt(s.value)}`}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ flexGrow: s.value, background: KIND_VAR[s.kind] }}
          />
        ))}
      </div>
    </div>
  )
}

function SkillLine({ s }: { s: ScoredSkill }) {
  return (
    <div className={`flex h-6 items-center gap-2 ${s.counted ? '' : 'opacity-55'}`}>
      <SkillIcon iconid={s.iconid} size={16} />
      <span className={`min-w-0 flex-1 truncate text-[12.5px] ${KIND_TEXT[s.kind]}`} title={s.name}>
        {s.name}
      </span>
      {s.scenario && s.currentScenario && !s.counted && <ScenarioTag name={s.scenario} short />}
      <span className="num shrink-0 text-[12px] text-muted" title={`${pct(s.chance)} chance × ${pct(s.wit)} wit check × ${fmt(s.points)} pts`}>
        {s.counted ? fmt(s.value) : '—'}
      </span>
    </div>
  )
}

function Breakdown({ ev, skills }: { ev: CardEval; skills: Record<string, Skill> }) {
  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="mb-1.5 grid grid-cols-[1fr_44px_52px] gap-2 text-[11px] text-faint">
        <span>Skill</span>
        <span className="text-right" title="Chance the condition is met in this race and style">Fires</span>
        <span className="text-right" title="Points × chance × wit check">Pts</span>
      </div>
      <div className="space-y-2">
        {ev.skills.map((s) => (
          <div key={s.skillId} className={`grid grid-cols-[1fr_44px_52px] items-start gap-2 ${s.counted ? '' : 'opacity-60'}`}>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <SkillIcon iconid={s.iconid} size={16} />
                <span className={`truncate text-[12.5px] ${KIND_TEXT[s.kind]}`}>{s.name}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1 pl-[22px] text-[11px] text-faint">
                <KindTag kind={s.kind} />
                <span>{originText(s, skills)}</span>
                {s.tags.length > 0 && <span>· {s.tags.map((t) => TAG_LABEL[t] ?? t).join(', ')}</span>}
                {s.scenario && <ScenarioTag name={s.scenario} current={s.currentScenario} />}
              </div>
              {s.evoCond && s.evoCond.length > 0 && (
                <div className="mt-1 pl-[22px] text-[11px] leading-snug text-pink/80">
                  Needs: {s.evoCond.map((g) => g.join(' or ')).join('; ')}
                </div>
              )}
            </div>
            <span className="num text-right text-[12px] text-muted">{pct(s.chance)}</span>
            <span className="num text-right text-[12.5px] text-text">{s.counted ? fmt(s.value) : '—'}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-snug text-faint">
        Expected Team Trials points per race from this horse&apos;s own skills: points per activation × chance the condition
        happens × wit check. Placement and margin points are not modelled. Faded rows aren&apos;t counted.
      </p>
    </div>
  )
}

interface PickerCtx {
  category: Category
  cards: Card[]
  owned: Record<number, OwnedState>
  evalFor: EvalFor
  settings: Settings
  metaIndex: MetaIndex
  teamChars: number[] // characters (any costume) already in this team
  elsewhere: Map<number, Category> // charId → the other team that runs this character
  supports: Record<string, SupportCard>
  scenarios: ScenarioInfo[]
  skills: Record<string, Skill>
}

type PickRow = { card: Card; ev: CardEval; pop?: number; tags: string[]; warn: boolean }
const PICKER_LIMIT = 60

function HorsePicker({ ctx, style, currentId, onPick, onClose }: { ctx: PickerCtx; style: Style; currentId?: number; onPick: (cardId: number | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [showAll, setShowAll] = useState(false)

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const out: PickRow[] = []
    const currentChar = currentId == null ? undefined : ctx.cards.find((c) => c.cardId === currentId)?.charId
    for (const card of ctx.cards) {
      if (card.cardId === currentId) continue
      const st = ctx.owned[card.cardId]
      const isOwned = !!st?.owned
      if (!isOwned && !showAll) continue
      if (needle && !`${card.name} ${card.title}`.toLowerCase().includes(needle)) continue
      const tags = aptIssues(card, style, ctx.category, ctx.settings, st)
      if (!isOwned) tags.push('not owned')
      if (st && (st.lockedGlobal || st.lockedCategories.includes(ctx.category))) tags.push('locked')
      const where = ctx.elsewhere.get(card.charId)
      if (card.charId === currentChar) tags.push('other outfit')
      else if (ctx.teamChars.includes(card.charId)) tags.push('in this team · swap')
      else if (where) tags.push(ctx.settings.uniqueAcrossTeams ? `in ${CATEGORY_LABEL[where]} · move` : `also in ${CATEGORY_LABEL[where]}`)
      out.push({
        card,
        ev: ctx.evalFor(card, style),
        pop: popRank(ctx.metaIndex, ctx.category, style, card.cardId),
        tags,
        warn: tags.some((t) => !t.startsWith('also in') && t !== 'other outfit'),
      })
    }
    out.sort(
      (a, b) =>
        Number(a.warn) - Number(b.warn) ||
        (ctx.settings.prioritizePopular ? (a.pop ?? 999) - (b.pop ?? 999) : 0) ||
        b.ev.score - a.ev.score,
    )
    return out
  }, [ctx, style, currentId, q, showAll])

  return (
    <Popover onClose={onClose} className="right-0 top-full flex max-h-[28rem] w-[22rem] flex-col">
      <div className="space-y-2 border-b border-border p-2.5">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`${STYLE_LABEL[style]} — search a horse`} className={`${input} h-8 w-full`} />
        <div className="flex items-center justify-between text-[12px] text-faint">
          <label className="flex cursor-pointer items-center gap-1.5 hover:text-muted">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="accent-current" />
            Include horses I don&apos;t own
          </label>
          <button onClick={() => { onPick(null); onClose() }} className="hover:text-text">Leave empty</button>
        </div>
      </div>
      <div className="overflow-auto p-1">
        {rows.length === 0 && <div className="px-2 py-4 text-center text-[12px] text-faint">No horse matches.</div>}
        {rows.slice(0, PICKER_LIMIT).map(({ card, ev, pop, tags, warn }) => (
          <button
            key={card.cardId}
            onClick={() => { onPick(card.cardId); onClose() }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-hover ${warn ? 'opacity-60 hover:opacity-100' : ''}`}
          >
            <Avatar card={card} size={30} className="rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] text-text">{card.name}</span>
                {pop != null && (
                  <span title={`#${pop + 1} most used here in the top-100`} className="shrink-0 rounded-[5px] bg-hover px-1 text-[10.5px] text-muted">
                    top-100 #{pop + 1}
                  </span>
                )}
              </div>
              <div className={`truncate text-[11.5px] ${warn ? 'text-bad' : 'text-faint'}`}>{tags.length ? tags.join(' · ') : card.title}</div>
            </div>
            <span className="num shrink-0 text-[13px] font-medium text-text">{fmt(ev.score)}</span>
          </button>
        ))}
        {rows.length > PICKER_LIMIT && <div className="px-2 py-2 text-center text-[11.5px] text-faint">+{rows.length - PICKER_LIMIT} more — type to search</div>}
      </div>
    </Popover>
  )
}

function StyleMenu({ card, ctx, current, onPick, onClose }: { card?: Card; ctx: PickerCtx; current: Style; onPick: (style: Style) => void; onClose: () => void }) {
  const floor = gradeRank(ctx.settings.minAptitude)
  return (
    <Popover onClose={onClose} className="left-0 top-full w-52 p-1">
      {STYLES.map((style) => {
        const grade = card ? effectiveApt(card, style, ctx.owned[card.cardId]) : null
        return (
          <button
            key={style}
            onClick={() => { onPick(style); onClose() }}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-hover ${style === current ? 'bg-hover' : ''}`}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: `var(--st-${style})` }} />
            <span className="flex-1 text-text">{STYLE_LABEL[style]}</span>
            {grade && (
              <span title={gradeRank(grade) > floor ? 'Below your aptitude floor' : 'Style aptitude'}>
                <GradeBadge grade={grade} />
              </span>
            )}
            {card && <span className="num w-11 text-right text-[12px] text-muted">{fmt(ctx.evalFor(card, style).score)}</span>}
          </button>
        )
      })}
    </Popover>
  )
}

interface SlotActions {
  pick: (cardId: number | null) => void
  setStyle: (style: Style) => void
  dnd: SlotDnD
}

const TOP_SKILLS = 5

function SlotCard({ slot, idx, ctx, act, skills, scale }: { slot: DisplaySlot; idx: number; ctx: PickerCtx; act: SlotActions; skills: Record<string, Skill>; scale: number }) {
  const [details, setDetails] = useState(false)
  const [swapOpen, setSwapOpen] = useState(false)
  const [styleOpen, setStyleOpen] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [deckOpen, setDeckOpen] = useState(false)
  const card = slot.card!
  const ev = slot.eval!
  const st = ctx.owned[card.cardId]
  const issues = aptIssues(card, slot.style, ctx.category, ctx.settings, st)
  const counted = ev.skills.filter((s) => s.counted)
  const hidden = ev.skills.length - Math.min(TOP_SKILLS, counted.length)

  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(card.cardId)); act.dnd.onDragStart?.() }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); act.dnd.onDrop() }}
      className={`group relative flex flex-col rounded-2xl border bg-surface p-4 transition-colors ${dragOver ? 'border-border-strong ring-2 ring-border-strong' : 'border-border'}`}
    >
      <div className="flex items-start gap-3">
        <Avatar card={card} size={48} className="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-text" title={card.name}>{card.name}</span>
            {idx === 0 && <span className="shrink-0 rounded-[5px] bg-hover px-1.5 text-[10.5px] font-medium text-muted" title="Highest-scoring horse: run it as the ace">Ace</span>}
          </div>
          <div className="truncate text-[12px] text-faint">{card.title || ' '}</div>
        </div>
        <div className="text-right">
          <div className="num text-[22px] font-semibold leading-none text-text">{fmt(ev.score)}</div>
          <div className="mt-1 text-[11px] text-faint">pts / race</div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <div className="relative">
          <button onClick={() => setStyleOpen((v) => !v)} title="Running style">
            <StyleBadge style={slot.style} full caret />
          </button>
          {styleOpen && <StyleMenu card={card} ctx={ctx} current={slot.style} onPick={act.setStyle} onClose={() => setStyleOpen(false)} />}
        </div>
        <span className="text-[12px] text-faint">
          {'★'.repeat(st?.stars ?? 3)} · Pot {st?.potential ?? 5}
        </span>
        <div className="ml-auto flex items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
          <button
            onClick={() => setDeckOpen(true)}
            className={`${btnGhost} opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100 max-lg:opacity-100`}
            title="Pick a support-card deck for this horse"
          >
            <Icon d={ICON.cards} className="h-3.5 w-3.5" /> Deck
          </button>
          <div className="relative">
            <button onClick={() => setSwapOpen((v) => !v)} className={btnGhost} title="Swap horse">
              <Icon d={ICON.swap} className="h-3.5 w-3.5" /> Swap
            </button>
            {swapOpen && <HorsePicker ctx={ctx} style={slot.style} currentId={card.cardId} onPick={act.pick} onClose={() => setSwapOpen(false)} />}
          </div>
          <button onClick={() => act.pick(null)} title="Remove from this slot" className={`${btnGhost} w-7 px-0`}>
            <Icon d={ICON.close} className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {issues.length > 0 && <div className="mt-1.5 text-[11.5px] text-bad">Below your aptitude floor: {issues.join(', ')}</div>}
      {deckOpen && (
        <DeckBuilder
          horse={card}
          style={slot.style}
          category={ctx.category}
          horseEval={ev}
          skills={ctx.skills}
          supports={ctx.supports}
          scenarios={ctx.scenarios}
          onClose={() => setDeckOpen(false)}
        />
      )}

      <div className="mt-3">
        <ValueStrip ev={ev} scale={scale} />
      </div>

      {details ? (
        <Breakdown ev={ev} skills={skills} />
      ) : (
        <div className="mt-2.5 space-y-0.5">
          {counted.slice(0, TOP_SKILLS).map((s) => (
            <SkillLine key={s.skillId} s={s} />
          ))}
          {counted.length === 0 && <div className="py-1 text-[12px] text-faint">No skill of this horse fires in this race and style.</div>}
        </div>
      )}
      <button onClick={() => setDetails((v) => !v)} className="mt-2 self-start text-[12px] text-faint hover:text-text">
        {details ? 'Hide breakdown' : hidden > 0 ? `Breakdown · ${hidden} more` : 'Breakdown'}
      </button>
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
      className={`flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-6 ${dragOver ? 'border-border-strong bg-hover' : 'border-border'}`}
    >
      <div className="relative">
        <button onClick={() => setStyleOpen((v) => !v)} title="Running style for this slot">
          <StyleBadge style={style} full caret />
        </button>
        {styleOpen && <StyleMenu ctx={ctx} current={style} onPick={act.setStyle} onClose={() => setStyleOpen(false)} />}
      </div>
      <div className="relative">
        <button onClick={() => setSwapOpen((v) => !v)} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-text">
          <Icon d={ICON.plus} className="h-4 w-4" /> Add a horse
        </button>
        {swapOpen && <HorsePicker ctx={ctx} style={style} onPick={(id) => id != null && act.pick(id)} onClose={() => setSwapOpen(false)} />}
      </div>
    </div>
  )
}

function TeamPanel({ category, slots, custom, ctx, slotActions, onReset, skills, scale }: {
  category: Category
  slots: DisplaySlot[]
  custom: boolean
  ctx: PickerCtx
  slotActions: (i: number) => SlotActions
  onReset: () => void
  skills: Record<string, Skill>
  scale: number
}) {
  const filled = slots.filter((s) => !s.empty)
  const total = filled.reduce((s, x) => s + (x.eval?.score ?? 0), 0)
  const dupStyle = new Set(filled.map((s) => s.style)).size < filled.length

  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 className="text-[18px] font-semibold tracking-tight text-text">{CATEGORY_LABEL[category]}</h2>
          <span className="text-[12.5px] text-faint">{CATEGORY_METERS[category]}</span>
          {custom && (
            <span className="inline-flex items-center gap-1 text-[12px] text-muted" title="Set by hand — the optimizer won't change it">
              · edited
              <button onClick={onReset} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-faint hover:bg-hover hover:text-text" title="Let the optimizer pick this team again">
                <Icon d={ICON.reset} className="h-3.5 w-3.5" /> auto
              </button>
            </span>
          )}
          {dupStyle && <span className="text-[12px] text-bad" title="A shared running style loses the Good Positioning bonus">· two horses share a style</span>}
        </div>
        <div className="text-right">
          <span className="num text-[20px] font-semibold text-text">{fmt(total)}</span>
          <span className="ml-1.5 text-[12px] text-faint">pts / race</span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {slots.map((slot, i) =>
          slot.empty ? (
            <EmptySlot key={`${i}-empty`} style={slot.style} ctx={ctx} act={slotActions(i)} />
          ) : (
            <SlotCard key={`${i}-${slot.card!.cardId}`} slot={slot} idx={i} ctx={ctx} act={slotActions(i)} skills={skills} scale={scale} />
          ),
        )}
      </div>
    </section>
  )
}

function padAuto(slots: { card: Card; style: Style }[]): CustomSlot[] {
  const out: CustomSlot[] = slots.map((s) => ({ card: s.card.cardId, style: s.style }))
  const free = STYLES.filter((s) => !out.some((o) => o.style === s))
  while (out.length < 3) out.push({ card: null, style: free.shift() ?? 'front' })
  return out
}

export function Teams({ cards, skills, ttMeta, supports, scenarios }: { cards: Card[]; skills: Record<string, Skill>; ttMeta: TtMeta | null; supports: Record<string, SupportCard>; scenarios: ScenarioInfo[] }) {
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

  const built = useMemo(() => buildAllTeams(cards, skills, owned, { ...settings, fixed }), [cards, skills, owned, settings, fixed])

  const cardById = useMemo(() => new Map(cards.map((c) => [c.cardId, c])), [cards])
  const charOf = useCallback((id: number | null | undefined) => (id == null ? undefined : cardById.get(id)?.charId), [cardById])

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
      (card, style) =>
        evalCard(card, style, category, skills, scoreOptsFor(owned[card.cardId] ?? defaultOwnedState(), settings)),
    [owned, skills, settings],
  )

  const pick = useCallback(
    (cat: Category, i: number, cardId: number | null) => {
      // One character per team (per roster with unique-across-teams), whatever the outfit.
      const next = teams[cat].map((s) => ({ ...s }))
      const patch: Partial<Record<Category, CustomSlot[]>> = {}
      const ch = charOf(cardId)
      const j = ch == null ? -1 : next.findIndex((s, k) => k !== i && charOf(s.card) === ch)
      if (j !== -1) next[j].card = charOf(next[i].card) === ch ? null : next[i].card
      next[i].card = cardId
      patch[cat] = next
      if (ch != null && settings.uniqueAcrossTeams) {
        for (const other of CATEGORIES) {
          const t = custom[other]
          if (other === cat || !t?.some((s) => charOf(s.card) === ch)) continue
          patch[other] = t.map((s) => (charOf(s.card) === ch ? { ...s, card: null } : s))
        }
      }
      setCustomTeams(patch)
    },
    [teams, custom, settings.uniqueAcrossTeams, setCustomTeams, charOf],
  )

  const setStyle = useCallback(
    (cat: Category, i: number, style: Style) => setCustomTeams({ [cat]: teams[cat].map((s, k) => (k === i ? { ...s, style } : s)) }),
    [teams, setCustomTeams],
  )

  const drag = useRef<DragInfo | null>(null)
  const handleDrop = useCallback(
    (dstCat: Category, dstIdx: number) => {
      const src = drag.current
      drag.current = null
      if (!src || (src.category === dstCat && src.idx === dstIdx)) return
      if (src.category === dstCat) return pick(dstCat, dstIdx, src.cardId)
      const patch: Partial<Record<Category, CustomSlot[]>> = {}
      const dst = teams[dstCat].map((s) => ({ ...s }))
      const ch = charOf(src.cardId)
      const j = dst.findIndex((s, k) => k !== dstIdx && charOf(s.card) === ch)
      if (j !== -1) dst[j].card = charOf(dst[dstIdx].card) === ch ? null : dst[dstIdx].card
      dst[dstIdx].card = src.cardId
      patch[dstCat] = dst
      patch[src.category] = teams[src.category].map((s, k) => (k === src.idx ? { ...s, card: null } : s))
      setCustomTeams(patch)
    },
    [pick, teams, setCustomTeams, charOf],
  )

  // Resolve every team's slots once (scores also set the shared bar scale).
  const resolved = useMemo(() => {
    const out = {} as Record<Category, DisplaySlot[]>
    for (const category of CATEGORIES) {
      const evalFor = evalForCat(category)
      out[category] = teams[category].map((s) => {
        const card = s.card != null ? cardById.get(s.card) : undefined
        return card ? { style: s.style, card, eval: evalFor(card, s.style) } : { style: s.style, empty: true }
      })
    }
    return out
  }, [teams, cardById, evalForCat])
  const scale = useMemo(() => Math.max(1, ...CATEGORIES.flatMap((c) => resolved[c].map((s) => s.eval?.score ?? 0))), [resolved])
  const grand = CATEGORIES.reduce((n, c) => n + resolved[c].reduce((m, s) => m + (s.eval?.score ?? 0), 0), 0)

  const anyCustom = CATEGORIES.some((c) => !!custom[c])
  const ownedCount = useMemo(() => Object.values(owned).filter((o) => o.owned).length, [owned])
  if (ownedCount === 0) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface p-10 text-center">
        <div className="text-[15px] font-medium text-text">No horses yet</div>
        <p className="mt-1.5 text-[13px] text-muted">
          Mark the horses you own in <b className="text-text">Roster</b> (or import a umadump file from Settings) and the best teams appear here.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-muted">
        <span>
          All five teams: <b className="num font-semibold text-text">{fmt(grand)}</b> expected skill points per race round
        </span>
        <span className="text-faint">· wit {settings.wit} · drag horses between slots to rearrange</span>
        {anyCustom && (
          <button
            onClick={() => setCustomTeams(Object.fromEntries(CATEGORIES.map((c) => [c, null])))}
            className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] text-muted hover:bg-hover hover:text-text"
            title="Drop every manual edit and let the optimizer pick all five teams again"
          >
            <Icon d={ICON.reset} className="h-3.5 w-3.5" /> Auto all teams
          </button>
        )}
      </div>
      {CATEGORIES.map((category) => {
        const team = teams[category]
        const elsewhere = new Map<number, Category>()
        for (const c of CATEGORIES) if (c !== category) for (const s of teams[c]) { const ch = charOf(s.card); if (ch != null) elsewhere.set(ch, c) }
        const ctx: PickerCtx = {
          category,
          cards,
          owned,
          evalFor: evalForCat(category),
          settings,
          metaIndex,
          teamChars: team.map((s) => charOf(s.card)).filter((id): id is number => id != null),
          elsewhere,
          supports,
          scenarios,
          skills,
        }
        return (
          <TeamPanel
            key={category}
            category={category}
            slots={resolved[category]}
            custom={!!custom[category]}
            ctx={ctx}
            skills={skills}
            scale={scale}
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
