import { useMemo, useState } from 'react'
import type { Card, Category, ScenarioInfo, Skill, Style, SupportCard, SupportType } from '../types'
import { CATEGORY_LABEL, STYLE_LABEL } from '../types'
import { useRoster } from '../state/store'
import { chanceOf, currentScenario, kindOf, type CardEval } from '../scoring/value'
import {
  SUPPORT_TYPES,
  TYPE_COLOR,
  TYPE_LABEL,
  MIX_KEYS,
  MIX_LABEL,
  bestDeck,
  buildPools,
  defaultMix,
  evalDeck,
  replacementsFor,
  type DeckCtx,
  type DeckItem,
  type Mix,
  type MixKey,
  type Replacement,
  type SkipReason,
} from '../scoring/deck'
import { Avatar } from './Avatar'
import { LbPips, SupportThumb, TypeBadge } from './Supports'
import { Icon, Modal, Segmented, SkillIcon, Toggle } from './ui'
import { ICON, KIND_TEXT, btn, btnGhost, fmt, pct } from './tokens'

interface Props {
  horse: Card
  style: Style
  category: Category
  horseEval: CardEval
  skills: Record<string, Skill>
  supports: Record<string, SupportCard>
  scenarios: ScenarioInfo[]
  onClose: () => void
}

const itemPts = (it: DeckItem) => it.gains.reduce((n, g) => n + g.gain.value * g.p, 0)

function SourceTag({ it }: { it: DeckItem }) {
  if (it.scenarioCard)
    return <span className="rounded-[5px] border border-dashed border-scenario/50 px-1.5 text-[10.5px] font-medium text-scenario">Scenario{it.source === 'borrow' ? ' · borrowed' : ''}</span>
  if (it.source === 'borrow')
    return (
      <span className="max-w-[9rem] truncate rounded-[5px] bg-gold/15 px-1.5 text-[10.5px] font-medium text-gold" title={it.owner ? `Borrowed from ${it.owner}` : 'Borrowed from a friend'}>
        Friend{it.owner ? ` · ${it.owner}` : ''}
      </span>
    )
  return <span className="rounded-[5px] bg-hover px-1.5 text-[10.5px] text-muted">Mine</span>
}

const SKIP_TEXT: Record<SkipReason, string> = {
  'no-fire': "doesn't fire in this race / style",
  owned: 'the horse already has it',
  scenario: 'current scenario skill (not counted)',
}

// Every skill a card can teach this horse: counted ones with their fire chance (from the
// display threshold up), then — on demand — the ones that don't count here and why.
function SkillChips({ it, skills, limit }: { it: DeckItem; skills: Record<string, Skill>; limit?: number }) {
  const minChance = useRoster((s) => s.settings.deckMinChance ?? 0) / 100
  const [more, setMore] = useState(false)
  const all = [...it.gains].sort((a, b) => b.gain.value * b.p - a.gain.value * a.p)
  const shown = all.filter((g) => g.gain.chance >= minChance)
  const below = all.length - shown.length
  const visible = limit && !more ? shown.slice(0, limit) : shown
  const hidden = shown.length - visible.length
  const chip = (id: number, title: string, right: string | null, faded = false) => {
    const sk = skills[String(id)]
    const kind = sk ? kindOf(sk) : null
    return (
      <span key={id} className={`inline-flex min-w-0 items-center gap-1 text-[11.5px] ${faded ? 'opacity-55' : ''}`} title={title}>
        {sk && <SkillIcon iconid={sk.iconid} size={14} />}
        <span className={`max-w-[9.5rem] truncate ${kind && !faded ? KIND_TEXT[kind] : 'text-muted'}`}>{sk?.name ?? id}</span>
        {right && <span className="num text-[10.5px] text-faint">{right}</span>}
      </span>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
      {!all.length && !more && <span className="text-[11.5px] text-faint">No new skill that fires for this horse here.</span>}
      {visible.map(({ gain, p }) =>
        chip(gain.skillId, `${skills[String(gain.skillId)]?.name} · fires ${pct(gain.chance)} · ${fmt(gain.value)} pts if learned · ${pct(p)} chance this card teaches it`, pct(gain.chance)),
      )}
      {more && all.filter((g) => g.gain.chance < minChance).map(({ gain }) => chip(gain.skillId, `Below your ${pct(minChance)} display threshold · fires ${pct(gain.chance)}`, pct(gain.chance), true))}
      {more && it.skipped.map((x) => chip(x.skillId, `${skills[String(x.skillId)]?.name} · not counted: ${SKIP_TEXT[x.reason]}`, x.reason === 'no-fire' ? '0%' : x.reason === 'owned' ? 'has' : 'scen.', true))}
      {(hidden > 0 || below > 0 || it.skipped.length > 0) && (
        <button onClick={() => setMore((v) => !v)} className="text-[11px] text-faint hover:text-text">
          {more ? 'less' : [hidden > 0 && `+${hidden}`, below > 0 && `${below} below ${pct(minChance)}`, it.skipped.length > 0 && `${it.skipped.length} not counted`].filter(Boolean).join(' · ')}
        </button>
      )}
    </div>
  )
}

function MixBar({ deck, mix }: { deck: DeckItem[]; mix: Mix }) {
  const c = new Map<SupportType, number>()
  for (const it of deck) c.set(it.sup.type as SupportType, (c.get(it.sup.type as SupportType) ?? 0) + 1)
  const label = (k: keyof Mix) => `${mix[k][0]}–${mix[k][1]}`
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-faint">
      {SUPPORT_TYPES.filter((t) => c.get(t)).map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={{ color: TYPE_COLOR[t], background: `color-mix(in srgb, ${TYPE_COLOR[t]} 13%, transparent)` }}>
          {c.get(t)} {TYPE_LABEL[t]}
        </span>
      ))}
      <span className="ml-1" title="Type bounds the auto-pick keeps to for this scenario and race (the scenario card isn't counted)">
        bounds: Spd {label('speed')} · Sta {label('stamina')} · Pow {label('power')} · Guts {label('guts')} · Wit {label('intelligence')} · other friend {label('other')}
      </span>
    </div>
  )
}

function Picker({
  deck,
  idx,
  pools,
  mix,
  priority,
  skills,
  onPick,
  onClose,
}: {
  deck: DeckItem[]
  idx: number
  pools: { own: DeckItem[]; borrow: DeckItem[] }
  mix: Mix
  priority: 'balanced' | 'stats' | 'skills'
  skills: Record<string, Skill>
  onPick: (it: DeckItem) => void
  onClose: () => void
}) {
  const cur = deck[idx]
  const [type, setType] = useState<SupportType | 'any'>((cur?.sup.type as SupportType) ?? 'any')
  const otherBorrowItem = deck.find((d, k) => k !== idx && d.source === 'borrow')
  const otherBorrow = !!otherBorrowItem
  // the borrow is spent on the scenario card: no second borrowed card
  const borrowLocked = !!otherBorrowItem?.scenarioCard
  const [source, setSource] = useState<'own' | 'borrow'>(cur?.source === 'borrow' ? 'borrow' : 'own')
  const rows: Replacement[] = useMemo(() => {
    if (source === 'borrow' && borrowLocked) return []
    const pool = source === 'own' ? pools.own : pools.borrow
    const cands = pool.filter((it) => (type === 'any' || it.sup.type === type) && it.scenarioCard === !!cur?.scenarioCard)
    // borrowing here drops the deck's other borrowed card: rate it without that one
    let base = deck
    let at = idx
    if (source === 'borrow') {
      const j = deck.findIndex((d, k) => k !== idx && d.source === 'borrow')
      if (j !== -1) {
        base = deck.filter((_, k) => k !== j)
        if (j < idx) at--
      }
    }
    return replacementsFor(base, at, cands, mix, priority).slice(0, 40)
  }, [deck, idx, pools, mix, priority, source, type, cur, borrowLocked])

  return (
    <div className="mt-3 rounded-xl border border-border-strong bg-surface-2 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12.5px] font-medium text-text">{cur ? `Replace ${cur.sup.name}` : 'Pick a card'}</span>
        <Segmented
          value={source}
          onChange={setSource}
          options={[
            { value: 'own', label: 'My cards' },
            { value: 'borrow', label: 'From a friend', title: otherBorrow ? 'The deck already borrows a card: picking one here swaps that out' : undefined },
          ]}
        />
        <select value={type} onChange={(e) => setType(e.target.value as SupportType | 'any')} className="h-7 rounded-md border border-border bg-surface px-2 text-[12px] text-text">
          <option value="any">Any type</option>
          {SUPPORT_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <button onClick={onClose} className={`${btnGhost} ml-auto w-7 px-0`} title="Close">
          <Icon d={ICON.close} className="h-3.5 w-3.5" />
        </button>
      </div>
      {source === 'borrow' && borrowLocked && (
        <div className="mt-1.5 text-[11.5px] text-faint">The deck&apos;s one borrowed card is the scenario card ({otherBorrowItem!.sup.name}). Own it to borrow something else.</div>
      )}
      {source === 'borrow' && otherBorrow && !borrowLocked && <div className="mt-1.5 text-[11.5px] text-faint">Only one borrowed card per deck — this replaces the friend card already in it.</div>}
      <div className="mt-2 max-h-72 space-y-0.5 overflow-auto">
        {rows.length === 0 && <div className="py-4 text-center text-[12px] text-faint">No card fits here.</div>}
        {rows.map((r) => (
          <button key={r.item.key} onClick={() => onPick(r.item)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-hover">
            <SupportThumb id={r.item.supportId} sup={r.item.sup} size={34} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] text-text">{r.item.sup.name}</span>
                <TypeBadge type={r.item.sup.type} rarity={r.item.sup.rarity} />
                <LbPips lb={r.item.lb} />
                {r.item.owner && <span className="max-w-[6rem] truncate text-[11px] text-faint">{r.item.owner}</span>}
              </div>
              <div className="mt-0.5 overflow-hidden">
                <SkillChips it={r.item} skills={skills} limit={3} />
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className={`num text-[12.5px] font-medium ${r.delta > 0.5 ? 'text-good' : r.delta < -0.5 ? 'text-muted' : 'text-text'}`}>
                {r.delta > 0 ? '+' : ''}
                {fmt(r.delta)}
              </div>
              {r.breaksMix && <div className="text-[10.5px] text-bad" title="Takes the deck outside its type bounds">off-mix</div>}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

const LB_OPTIONS = [0, 1, 2, 3, 4].map((lb) => ({ value: lb, label: lb === 4 ? 'MLB' : String(lb) }))
const COUNT = [0, 1, 2, 3, 4, 5, 6]

// How many cards of each type (min–max, per race) and the lowest limit break to use.
function DeckRules({ category, scenario }: { category: Category; scenario: string | null }) {
  const settings = useRoster((s) => s.settings)
  const update = useRoster((s) => s.updateSettings)
  const override = settings.deckMix?.[category] ?? {}
  const defaults = defaultMix(category, scenario)
  const [open, setOpen] = useState(Object.keys(override).length > 0)
  const setBounds = (k: MixKey, b: [number, number] | null) => {
    const next = { ...override }
    if (!b || (b[0] === defaults[k][0] && b[1] === defaults[k][1])) delete next[k]
    else next[k] = b
    update({ deckMix: { ...settings.deckMix, [category]: next } })
  }
  const edited = Object.keys(override).length > 0
  const minSum = MIX_KEYS.reduce((n, k) => n + (override[k] ?? defaults[k])[0], 0)
  const sel = 'num h-7 rounded-md border border-border bg-surface px-1.5 text-[12.5px] text-text'
  return (
    <div className="border-b border-border px-4 py-3 md:px-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-text">
          <Icon d={ICON.chevron} className={`h-3.5 w-3.5 transition-transform ${open ? '' : '-rotate-90'}`} />
          Cards per type{edited ? ' · custom' : ''}
        </button>
        <div className="flex items-center gap-2 text-[12.5px] text-muted" title="My cards below this limit break are left out">
          Min limit break
          <Segmented value={settings.deckMinLb ?? 0} onChange={(v) => update({ deckMinLb: v })} options={LB_OPTIONS} />
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-muted" title="Show a card's skills only if they fire at least this often in this race and style (display only — the deck value still counts every skill by its chance)">
          Show skills from
          <Segmented
            value={settings.deckMinChance ?? 0}
            onChange={(v) => update({ deckMinChance: v })}
            options={[0, 50, 75, 90].map((v) => ({ value: v, label: v ? `${v}%` : 'All' }))}
          />
        </div>
        {edited && (
          <button onClick={() => update({ deckMix: { ...settings.deckMix, [category]: {} } })} className={`${btnGhost} ml-auto`}>
            <Icon d={ICON.reset} className="h-3.5 w-3.5" /> Default counts
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-6">
            {MIX_KEYS.map((k) => {
              const [lo, hi] = override[k] ?? defaults[k]
              const custom = !!override[k]
              return (
                <div key={k} className="space-y-1">
                  <div className={`text-[12px] ${custom ? 'text-text' : 'text-muted'}`}>
                    {MIX_LABEL[k]}
                    {custom && <span className="ml-1 text-[10.5px] text-faint">(default {defaults[k][0]}–{defaults[k][1]})</span>}
                  </div>
                  <div className="flex items-center gap-1 text-[12px] text-faint">
                    <select value={lo} onChange={(e) => { const v = +e.target.value; setBounds(k, [v, Math.max(v, hi)]) }} className={sel} title="At least">
                      {COUNT.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    –
                    <select value={hi} onChange={(e) => { const v = +e.target.value; setBounds(k, [Math.min(lo, v), v]) }} className={sel} title="At most">
                      {COUNT.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-faint">
            Min–max cards of each type for {CATEGORY_LABEL[category]} (set both equal for an exact count). The scenario card isn&apos;t counted; Friend / Group means other friend
            and group cards. Saved per race.
            {minSum > 6 && <span className="text-bad"> The minimums add up to {minSum} — more than 6 cards, so they&apos;ll be relaxed.</span>}
          </p>
        </div>
      )}
    </div>
  )
}

export function DeckBuilder({ horse, style, category, horseEval, skills, supports, scenarios, onClose }: Props) {
  const settings = useRoster((s) => s.settings)
  const update = useRoster((s) => s.updateSettings)
  const inventory = useRoster((s) => s.supports)
  const friends = useRoster((s) => s.friendSupports)
  const [manual, setManual] = useState<DeckItem[] | null>(null)
  const [pickIdx, setPickIdx] = useState<number | null>(null)

  const scenarioName = settings.deckScenario ?? currentScenario() ?? scenarios.at(-1)?.name ?? null
  const scenario = scenarios.find((s) => s.name === scenarioName) ?? null
  const priority = settings.deckPriority

  const ctx: DeckCtx = useMemo(
    () => ({ horse, style, category, skills, wit: settings.wit, countScenario: settings.countScenario, scenario: scenario?.name ?? null, priority, horseEval }),
    [horse, style, category, skills, settings.wit, settings.countScenario, scenario, priority, horseEval],
  )
  const pools = useMemo(
    () => buildPools({ supports, inventory, friends, friendPool: settings.friendPool, useLevel: settings.deckUseLevel, minLb: settings.deckMinLb ?? 0, scenario }, ctx),
    [supports, inventory, friends, settings.friendPool, settings.deckUseLevel, settings.deckMinLb, scenario, ctx],
  )
  const override = settings.deckMix?.[category]
  const auto = useMemo(() => bestDeck(pools, scenario, category, priority, override), [pools, scenario, category, priority, override])
  // a manual deck only survives while its cards are still in the pools
  const keys = useMemo(() => new Set([...pools.own, ...pools.borrow].map((i) => i.key)), [pools])
  const deck = manual && manual.every((i) => keys.has(i.key)) ? manual : auto.items
  const edited = deck !== auto.items
  const ev = useMemo(() => evalDeck(deck, priority), [deck, priority])

  // Best single swap per slot from the same source — usually a card of another type the
  // auto-pick skipped to keep the mix sane.
  const better = useMemo(
    () =>
      deck.map((it, i) => {
        if (it.scenarioCard) return null
        const pool = it.source === 'own' ? pools.own : pools.borrow
        const r = replacementsFor(deck, i, pool.filter((c) => !c.scenarioCard), auto.mix, priority)[0]
        return r && r.delta >= 25 ? r : null
      }),
    [deck, pools, auto.mix, priority],
  )

  const replace = (i: number, it: DeckItem) => {
    const next: DeckItem[] = [...deck]
    next[Math.min(i, next.length)] = it
    // only one borrowed card per deck: a new one drops the old one (its slot turns empty)
    setManual(it.source === 'borrow' ? next.filter((d, k) => d.source !== 'borrow' || d.key === it.key || k === i) : next)
    setPickIdx(null)
  }

  const ownCount = Object.keys(inventory).length
  const slots: (DeckItem | null)[] = [...deck, ...Array(Math.max(0, 6 - deck.length)).fill(null)]

  return (
    <Modal onClose={onClose} className="max-w-[1040px]">
      <div className="flex items-start gap-3 border-b border-border p-4 md:p-5">
        <Avatar card={horse} size={44} className="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold text-text">Support deck · {horse.name}</div>
          <div className="text-[12.5px] text-faint">
            {CATEGORY_LABEL[category]} · {STYLE_LABEL[style]} · {horse.title}
          </div>
        </div>
        <button onClick={onClose} className={`${btnGhost} w-8 px-0`} title="Close">
          <Icon d={ICON.close} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-border px-4 py-3 md:px-5">
        <label className="flex items-center gap-2 text-[12.5px] text-muted">
          Scenario
          <select
            value={scenario?.name ?? ''}
            onChange={(e) => update({ deckScenario: e.target.value === currentScenario() ? null : e.target.value })}
            className="h-7 rounded-md border border-border bg-surface px-2 text-[12.5px] text-text"
          >
            {[...scenarios].reverse().map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
                {s.name === currentScenario() ? ' (current)' : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          Value
          <Segmented
            value={priority}
            onChange={(v) => update({ deckPriority: v })}
            options={[
              { value: 'balanced', label: 'Balanced' },
              { value: 'stats', label: 'Stats', title: 'Weigh training power higher' },
              { value: 'skills', label: 'Skills', title: 'Weigh the skills the cards teach higher' },
            ]}
          />
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-muted" title="A deck may hold one card you don't own, borrowed from a friend">
          Card I don&apos;t own
          <Segmented
            value={settings.friendPool}
            onChange={(v) => update({ friendPool: v })}
            options={[
              { value: 'any', label: 'Any card (MLB)', title: 'Any Global card at max limit break' },
              { value: 'friends', label: `Friends' only (${friends.length})`, title: 'Only cards from your imported friend_data.json' },
            ]}
          />
        </div>
        <div className="w-56">
          <Toggle checked={settings.deckUseLevel} onChange={(v) => update({ deckUseLevel: v })} label="Use current card levels" hint="Off: max level for the limit break" />
        </div>
        {edited && (
          <button onClick={() => setManual(null)} className={`${btn} ml-auto`} title="Drop manual changes and auto-pick again">
            <Icon d={ICON.reset} className="h-3.5 w-3.5" /> Auto-pick
          </button>
        )}
      </div>

      <DeckRules category={category} scenario={scenario?.name ?? null} />

      <div className="p-4 md:p-5">
        {ownCount === 0 && (
          <div className="mb-4 rounded-xl border border-dashed border-border p-3 text-[12.5px] text-muted">
            No support cards in your inventory yet — add them in the <b className="text-text">Supports</b> tab (or import umadump <code>support_card_data.json</code>). Until then only the
            borrowed slot can be filled.
          </div>
        )}
        {auto.scenarioCardMissing && (
          <div className="mb-4 rounded-xl border border-bad/40 bg-bad/10 p-3 text-[12.5px] text-bad">
            {scenario?.name} needs its scenario card ({scenario?.cards.map((id) => supports[String(id)]?.name).filter(Boolean).join(' / ')}), but neither your inventory nor your friends&apos;
            list has it.
          </div>
        )}

        {!auto.mixMet && !edited && (
          <div className="mb-4 rounded-xl border border-gold/40 bg-gold/10 p-3 text-[12.5px] text-gold">
            Your cards can&apos;t fill the cards-per-type counts{(settings.deckMinLb ?? 0) > 0 ? ' at this minimum limit break' : ''} — showing the closest deck.
          </div>
        )}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <MixBar deck={deck} mix={auto.mix} />
          <div className="text-right">
            <span className="num text-[22px] font-semibold text-text">{fmt(ev.total)}</span>
            <span className="ml-1.5 text-[12px] text-faint">deck value</span>
            <div className="text-[11.5px] text-faint">
              training {fmt(ev.trainPts)} · skills {fmt(ev.skillPts)} pts/race{edited ? ` · auto ${fmt(auto.eval.total)}` : ''}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 items-start gap-2.5 md:grid-cols-2">
          {slots.map((it, i) => (
            <div key={it?.key ?? `empty-${i}`} className="rounded-2xl border border-border bg-surface p-3">
              {it ? (
                <>
                  <div className="flex items-start gap-3">
                    <SupportThumb id={it.supportId} sup={it.sup} size={48} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-text" title={`${it.sup.name} ${it.sup.title}`}>
                          {it.sup.name}
                        </span>
                        <LbPips lb={it.lb} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <TypeBadge type={it.sup.type} rarity={it.sup.rarity} />
                        <SourceTag it={it} />
                        <span className="text-[11px] text-faint">Lv {it.level}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="num text-[13px] font-medium text-text" title="Training power of the card at this level for this race">
                        {Math.round(it.train)}
                      </div>
                      <div className="text-[10.5px] text-faint">train</div>
                    </div>
                  </div>
                  <div className="mt-2">
                    <SkillChips it={it} skills={skills} limit={6} />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="num text-[11.5px] text-faint" title="Expected points from the skills this card can teach, on its own">
                      skills ≈ {fmt(itemPts(it))}
                    </span>
                    {better[i] && (
                      <button
                        onClick={() => replace(i, better[i]!.item)}
                        className="min-w-0 truncate rounded-md bg-good/10 px-1.5 py-0.5 text-[11.5px] text-good hover:bg-good/20"
                        title={better[i]!.breaksMix ? 'Higher value, but outside the type bounds for this race / scenario' : 'Higher value'}
                      >
                        Better: {better[i]!.item.sup.name} ({TYPE_LABEL[better[i]!.item.sup.type as SupportType]}
                        {better[i]!.item.sup.type !== it.sup.type ? ', other type' : ''}) +{fmt(better[i]!.delta)}
                      </button>
                    )}
                    <button onClick={() => setPickIdx(pickIdx === i ? null : i)} className={`${btnGhost} ml-auto shrink-0`}>
                      <Icon d={ICON.swap} className="h-3.5 w-3.5" /> Change
                    </button>
                  </div>
                </>
              ) : (
                <button onClick={() => setPickIdx(pickIdx === i ? null : i)} className="flex h-full min-h-[90px] w-full items-center justify-center gap-1.5 text-[13px] text-muted hover:text-text">
                  <Icon d={ICON.plus} className="h-4 w-4" /> Pick a card
                </button>
              )}
              {pickIdx === i && (
                <Picker
                  deck={deck}
                  idx={i}
                  pools={pools}
                  mix={auto.mix}
                  priority={priority}
                  skills={skills}
                  onPick={(c) => replace(i, c)}
                  onClose={() => setPickIdx(null)}
                />
              )}
            </div>
          ))}
        </div>

        <div className="mt-6">
          <div className="mb-2 text-[11.5px] font-medium uppercase tracking-wider text-faint">Skills this deck can teach {horse.name}</div>
          {ev.skills.length === 0 ? (
            <div className="text-[12.5px] text-faint">None that fire for this horse in this race and style.</div>
          ) : (
            <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
              {ev.skills.filter((s) => chanceOf(s.skillId, style, category) * 100 >= (settings.deckMinChance ?? 0)).map((s) => {
                const sk = skills[String(s.skillId)]
                const kind = sk ? kindOf(sk) : null
                const fires = chanceOf(s.skillId, style, category)
                return (
                  <div key={s.skillId} className="flex h-6 items-center gap-2">
                    {sk && <SkillIcon iconid={sk.iconid} size={16} />}
                    <span className={`min-w-0 flex-1 truncate text-[12.5px] ${kind ? KIND_TEXT[kind] : ''}`} title={sk?.name}>
                      {sk?.name ?? s.skillId}
                    </span>
                    <span className="num text-[11.5px] text-faint" title="Chance it fires in this race and style">
                      {pct(fires)}
                    </span>
                    <span className="num text-[11.5px] text-faint" title="Chance the deck teaches it">
                      learn {pct(s.p)}
                    </span>
                    <span className="num w-10 text-right text-[12px] text-muted" title="Expected points per race if learned">
                      {fmt(s.value)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
          <p className="mt-4 text-[11px] leading-snug text-faint">
            Training power comes from each card&apos;s effects at its level (friendship, training effectiveness, specialty, stat bonuses…), weighted by what{' '}
            {CATEGORY_LABEL[category].toLowerCase()} races need. Skills count only if they fire for this style and race, aren&apos;t already the horse&apos;s own, and are
            weighted by the chance the card teaches them. A deck holds one card per character and never {horse.name}&apos;s own.
          </p>
        </div>
      </div>
    </Modal>
  )
}
