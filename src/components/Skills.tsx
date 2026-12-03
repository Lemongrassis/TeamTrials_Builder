import { useMemo, useState, type ReactNode } from 'react'
import type { Card, Category, Skill, Style, SupportCard, TtValues } from '../types'
import { CATEGORIES, CATEGORY_LABEL, STYLES, STYLE_LABEL } from '../types'
import { charThumb, skillIcon, supportIcon } from '../data/load'
import { useRoster } from '../state/store'
import { POINTS, TAG_LABEL, chanceOf, currentScenario, evolutionsOf, isCurrentScenario, kindOf, scenarioOf, skillValue, uniquePoints, witCheck, type Kind } from '../scoring/value'
import { Chips, Icon, KindTag, ScenarioTag, Segmented, SkillIcon } from './ui'
import { ICON, KIND_TEXT, fmt, input, pct } from './tokens'

type SupportEntry = SupportCard & { id: number }
interface Evo {
  card: Card
  from: number
  cond: string[][]
}
interface Sources {
  unique: Card[]
  charRandom: Card[] // innate + potential
  charEvent: Card[]
  evolve: Evo[]
  supRandom: SupportEntry[]
  supEvent: SupportEntry[]
  linked: number[] // obtainable skills this one is a version of (◎ upgrade of a ○, gold of a white)
}
const emptySources = (): Sources => ({ unique: [], charRandom: [], charEvent: [], evolve: [], supRandom: [], supEvent: [], linked: [] })
const sourceCount = (s: Sources) =>
  s.unique.length + s.charRandom.length + s.charEvent.length + s.evolve.length + s.supRandom.length + s.supEvent.length + s.linked.length

interface Row {
  skill: Skill
  kind: Kind
  scenario?: string
  current: boolean
  src: Sources
  chance: number
  points: number
  value: number
  tags: string[]
}

const isSelfDebuff = (s: Skill) => /×\s*$/.test(s.name) || s.iconid % 10 === 4
const byCard = (a: Card, b: Card) => b.rarity - a.rarity || a.name.localeCompare(b.name)
const bySupport = (a: SupportEntry, b: SupportEntry) => (b.rarity ?? 0) - (a.rarity ?? 0) || a.name.localeCompare(b.name)

function Thumb({ src, round, label }: { src: string; round?: boolean; label: string }) {
  const [err, setErr] = useState(false)
  return err ? (
    <span className={`grid h-6 w-6 shrink-0 place-items-center bg-surface text-[10px] text-faint ${round ? 'rounded-full' : 'rounded-md'}`}>{label.charAt(0)}</span>
  ) : (
    <img src={src} alt="" className={`h-6 w-6 shrink-0 object-cover object-top ${round ? 'rounded-full' : 'rounded-md'}`} loading="lazy" draggable={false} onError={() => setErr(true)} />
  )
}

function Entry({ img, round, name, sub }: { img: string; round?: boolean; name: string; sub?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-lg px-1.5 py-1">
      <Thumb src={img} round={round} label={name} />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[12px] text-text">{name}</div>
        {sub && <div className="truncate text-[11px] text-faint">{sub}</div>}
      </div>
    </div>
  )
}

function Group({ title, n, children }: { title: string; n: number; children: ReactNode }) {
  if (!n) return null
  return (
    <div>
      <div className="mb-0.5 px-1.5 text-[11px] text-faint">
        {title} <span className="text-faint/70">· {n}</span>
      </div>
      {children}
    </div>
  )
}

function SourcesPopover({ src, skills }: { src: Sources; skills: Record<string, Skill> }) {
  return (
    <div className="animate-fade-in absolute right-0 top-full z-40 mt-1 max-h-80 w-80 space-y-2 overflow-y-auto rounded-xl border border-border-strong bg-surface-2 p-2 shadow-2xl shadow-black/30">
      <Group title="Unique of" n={src.unique.length}>
        {src.unique.map((c) => <Entry key={c.cardId} img={charThumb(c)} round name={c.name} sub={c.title} />)}
      </Group>
      <Group title="Evolves (pink) on" n={src.evolve.length}>
        {src.evolve.map((e) => (
          <Entry
            key={e.card.cardId}
            img={charThumb(e.card)}
            round
            name={e.card.name}
            sub={<span title={e.cond.map((g) => g.join(' or ')).join('; ')}>from {skills[String(e.from)]?.name ?? 'a skill'} · {e.cond.map((g) => g.join(' or ')).join('; ')}</span>}
          />
        ))}
      </Group>
      <Group title="Horse skill (innate / potential)" n={src.charRandom.length}>
        {src.charRandom.map((c) => <Entry key={c.cardId} img={charThumb(c)} round name={c.name} sub={c.title} />)}
      </Group>
      <Group title="Horse event" n={src.charEvent.length}>
        {src.charEvent.map((c) => <Entry key={c.cardId} img={charThumb(c)} round name={c.name} sub={c.title} />)}
      </Group>
      <Group title="Support hint" n={src.supRandom.length}>
        {src.supRandom.map((s) => <Entry key={s.id} img={supportIcon(s.id)} name={s.name} sub={s.title} />)}
      </Group>
      <Group title="Support event" n={src.supEvent.length}>
        {src.supEvent.map((s) => <Entry key={s.id} img={supportIcon(s.id)} name={s.name} sub={s.title} />)}
      </Group>
      <Group title="Version of (upgrade / gold ↔ white)" n={src.linked.length}>
        {src.linked.map((id) => {
          const sk = skills[String(id)]
          return <Entry key={id} img={sk ? skillIcon(sk.iconid) : ''} name={sk?.name ?? `Skill #${id}`} />
        })}
      </Group>
    </div>
  )
}

function SkillRow({ row, skills }: { row: Row; skills: Record<string, Skill> }) {
  const [open, setOpen] = useState(false)
  const n = sourceCount(row.src)
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-border px-1 py-2.5 last:border-0 sm:grid-cols-[minmax(0,1fr)_130px_56px_64px]">
      <div className="flex min-w-0 items-start gap-2.5">
        <SkillIcon iconid={row.skill.iconid} size={22} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`text-[13.5px] font-medium ${KIND_TEXT[row.kind]}`}>{row.skill.name}</span>
            <KindTag kind={row.kind} />
            {row.scenario && <ScenarioTag name={row.scenario} current={row.current} />}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-faint" title={row.skill.desc}>
            {row.skill.desc}
          </p>
        </div>
      </div>
      <div className="relative hidden sm:block" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
        {n > 0 ? (
          <span className="cursor-help text-[12px] text-muted underline decoration-border-strong decoration-dotted underline-offset-4">
            {n} {n === 1 ? 'source' : 'sources'}
          </span>
        ) : (
          <span className="text-[12px] text-faint">{row.scenario ? 'scenario' : '—'}</span>
        )}
        {open && n > 0 && <SourcesPopover src={row.src} skills={skills} />}
      </div>
      <span
        className="num hidden text-right text-[12.5px] text-muted sm:block"
        title={row.tags.length ? `Depends on: ${row.tags.map((t) => TAG_LABEL[t] ?? t).join(', ')}` : 'Chance the condition is met'}
      >
        {pct(row.chance)}
      </span>
      <span className="num text-right text-[13.5px] font-medium text-text" title={`${fmt(row.points)} per activation`}>
        {fmt(row.value)}
      </span>
    </div>
  )
}

const KINDS: { value: Kind; label: string }[] = [
  { value: 'unique', label: 'Unique' },
  { value: 'gold', label: 'Gold' },
  { value: 'evolved', label: 'Pink' },
  { value: 'white', label: 'White' },
]
const PAGE = 120

export function Skills({
  skills,
  cards,
  supports,
  values,
}: {
  skills: Record<string, Skill>
  cards: Card[]
  supports: Record<string, SupportCard>
  values: TtValues | null
}) {
  const wit = useRoster((s) => s.settings.wit)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<Category>('medium')
  const [style, setStyle] = useState<Style>('pace')
  const [kinds, setKinds] = useState<Set<Kind>>(new Set())
  const [scenarioOnly, setScenarioOnly] = useState(false)
  const [limit, setLimit] = useState(PAGE)

  // Every skill a Global player can get, with where it comes from.
  const sources = useMemo(() => {
    const map = new Map<number, Sources>()
    const at = (id: number) => {
      let e = map.get(id)
      if (!e) map.set(id, (e = emptySources()))
      return e
    }
    for (const card of cards) {
      if (!card.releaseEn) continue
      for (const id of new Set(card.unique.slice(0, 1).concat(values?.uniqueUp[String(card.cardId)] ?? []))) at(id).unique.push(card)
      for (const id of new Set([...card.innate, ...card.potential.map((p) => p.id)])) at(id).charRandom.push(card)
      for (const id of new Set(card.event)) at(id).charEvent.push(card)
      for (const ev of evolutionsOf(card)) at(ev.new).evolve.push({ card, from: ev.old, cond: ev.cond })
    }
    for (const [idStr, sc] of Object.entries(supports)) {
      if (!sc.releaseEn) continue
      const sup: SupportEntry = { ...sc, id: Number(idStr) }
      for (const id of new Set(sc.hintSkills ?? [])) at(id).supRandom.push(sup)
      for (const id of new Set(sc.eventSkills ?? [])) at(id).supEvent.push(sup)
    }
    for (const ids of Object.values(values?.scenario ?? {})) for (const id of ids) at(id)
    // A ◎ upgrade or the gold/white pair of an obtainable skill is obtainable too.
    for (const id of [...map.keys()]) {
      for (const v of values?.versions?.[String(id)] ?? []) if (!map.get(v)?.linked.includes(id)) at(v).linked.push(id)
    }
    for (const e of map.values()) {
      e.unique.sort(byCard)
      e.charRandom.sort(byCard)
      e.charEvent.sort(byCard)
      e.evolve.sort((a, b) => byCard(a.card, b.card))
      e.supRandom.sort(bySupport)
      e.supEvent.sort(bySupport)
    }
    return map
  }, [cards, supports, values])

  const allRows = useMemo(() => {
    const wc = witCheck(wit)
    const out: Row[] = []
    for (const [id, src] of sources) {
      const skill = skills[String(id)]
      if (!skill || isSelfDebuff(skill) || (id >= 900000 && id < 1000000)) continue
      const kind = src.unique.length ? 'unique' : kindOf(skill)
      if (!kind) continue
      const v = skillValue(id)
      const chance = chanceOf(id, style, cat)
      const points = kind === 'unique' ? uniquePoints(3) : POINTS[kind]
      const w = kind === 'unique' || v?.pas ? 1 : wc
      out.push({ skill, kind, scenario: scenarioOf(id), current: isCurrentScenario(id), src, chance, points, value: points * chance * w, tags: v?.t ?? [] })
    }
    return out.sort((a, b) => b.value - a.value || a.skill.name.localeCompare(b.skill.name))
  }, [sources, skills, cat, style, wit])

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return allRows.filter(
      (r) =>
        (!needle || r.skill.name.toLowerCase().includes(needle)) &&
        (!kinds.size || kinds.has(r.kind)) &&
        (!scenarioOnly || r.current),
    )
  }, [allRows, q, kinds, scenarioOnly])

  const cur = currentScenario()
  const currentRows = useMemo(() => allRows.filter((r) => r.current), [allRows])
  const olderScenarios = useMemo(() => Object.keys(values?.scenario ?? {}).filter((n) => n !== cur), [values, cur])

  const toggleKind = (k: Kind) =>
    setKinds((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })

  return (
    <div className="space-y-8">
      <div className="grid gap-3 md:grid-cols-[1.1fr_1fr]">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-[13px] font-medium text-text">How a horse is scored</div>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
            Every skill that fires in a Team Trials race pays points. A horse is worth the points its <i>own</i> skills are expected to earn:
            points per activation × chance the condition happens in that race and style × wit check ({pct(witCheck(wit))} at {wit} wit).
            Aptitudes don&apos;t count — parents fix them.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px]">
            <span><span className="text-white-skill">White</span> <b className="num font-medium text-text">500</b></span>
            <span><span className="text-gold">Gold</span> <b className="num font-medium text-text">1,200</b></span>
            <span><span className="text-pink">Pink</span> <b className="num font-medium text-text">1,200</b></span>
            <span><span className="text-unique">Unique</span> <b className="num font-medium text-text">1,500–2,600</b> <span className="text-faint">by ★</span></span>
          </div>
        </div>
        <div className="rounded-2xl border border-dashed border-scenario/40 bg-scenario/[0.04] p-5">
          <div className="text-[13px] font-medium text-scenario">{cur ?? 'Current scenario'} skills</div>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
            Everyone trains in {cur ?? 'the current scenario'} now, so every horse can pick these up — they don&apos;t make one horse
            better than another and aren&apos;t counted by default (Settings). Skills from older scenarios
            {olderScenarios.length ? ` (${olderScenarios.join(', ')})` : ''} count like any other skill.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {currentRows.map((r) => (
              <span key={r.skill.id} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[12px]" title={r.skill.desc}>
                <SkillIcon iconid={r.skill.iconid} size={14} />
                <span className={KIND_TEXT[r.kind]}>{r.skill.name}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div>
        <div className="sticky top-[57px] z-20 -mx-1 mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 bg-bg/90 px-1 py-3 backdrop-blur">
          <div className="relative min-w-[200px] flex-1">
            <Icon d={ICON.search} className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} placeholder="Search skills" className={`${input} w-full pl-9`} />
          </div>
          <Segmented value={cat} onChange={setCat} options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
          <Segmented value={style} onChange={setStyle} options={STYLES.map((s) => ({ value: s, label: STYLE_LABEL[s].split(' ')[0] }))} />
          <Chips options={KINDS} selected={kinds} onToggle={toggleKind} />
          <Chips
            options={[{ value: 'scenario', label: cur ?? 'Scenario' }]}
            selected={new Set(scenarioOnly ? ['scenario'] : [])}
            onToggle={() => setScenarioOnly((v) => !v)}
          />
        </div>

        <div className="hidden grid-cols-[minmax(0,1fr)_130px_56px_64px] gap-x-4 px-1 pb-1 text-[11.5px] text-faint sm:grid">
          <span>
            {rows.length} skills · values for {CATEGORY_LABEL[cat]} · {STYLE_LABEL[style]}
          </span>
          <span>Where to get</span>
          <span className="text-right">Fires</span>
          <span className="text-right">Pts</span>
        </div>
        <div className="rounded-2xl border border-border bg-surface px-3">
          {rows.slice(0, limit).map((r) => (
            <SkillRow key={r.skill.id} row={r} skills={skills} />
          ))}
          {rows.length === 0 && <div className="py-16 text-center text-[13px] text-faint">No skills match.</div>}
        </div>
        {rows.length > limit && (
          <button onClick={() => setLimit((l) => l + PAGE * 4)} className="mx-auto mt-3 block text-[13px] text-muted hover:text-text">
            Show more ({rows.length - limit} left)
          </button>
        )}
      </div>
    </div>
  )
}
