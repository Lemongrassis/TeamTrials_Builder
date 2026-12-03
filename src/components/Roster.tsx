import { useMemo, useState } from 'react'
import type { Card, Category, Grade, Skill, Style } from '../types'
import { CATEGORIES, CATEGORY_LABEL, STYLE_LABEL, STYLES } from '../types'
import { useRoster, defaultOwnedState } from '../state/store'
import { scoreOptsFor } from '../scoring/optimizer'
import { evalCard } from '../scoring/value'
import { Avatar } from './Avatar'
import { AptitudeGrid, Checkbox, GradeBadge, Icon, Segmented } from './ui'
import { ICON, fmt, input } from './tokens'

const GRADE_CYCLE: Grade[] = ['G', 'F', 'E', 'D', 'C', 'B', 'A', 'S']

function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex" title="Stars (talent level)">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} onClick={() => onChange(n)} className={`px-[1px] text-[15px] leading-none transition-colors ${n <= value ? 'text-gold' : 'text-border-strong hover:text-faint'}`}>
          ★
        </button>
      ))}
    </div>
  )
}

function CardTile({ card, skills }: { card: Card; skills: Record<string, Skill> }) {
  const st = useRoster((s) => s.owned[card.cardId]) ?? defaultOwnedState()
  const settings = useRoster((s) => s.settings)
  const setOwned = useRoster((s) => s.setOwned)
  const setStars = useRoster((s) => s.setStars)
  const setPotential = useRoster((s) => s.setPotential)
  const toggleLockGlobal = useRoster((s) => s.toggleLockGlobal)
  const toggleLockCategory = useRoster((s) => s.toggleLockCategory)
  const setAptStyle = useRoster((s) => s.setAptStyle)
  const [more, setMore] = useState(false)

  // Where this horse is worth the most (expected points per race).
  const peak = useMemo(() => {
    if (!st.owned) return null
    const so = scoreOptsFor(st, settings)
    let best = { score: 0, cat: 'medium' as Category, style: 'pace' as Style }
    for (const cat of CATEGORIES)
      for (const style of STYLES) {
        const score = evalCard(card, style, cat, skills, so).score
        if (score > best.score) best = { score, cat, style }
      }
    return best
  }, [card, skills, st, settings])

  const cycleApt = (style: Style) => {
    const base = card.apt[style]
    const cur = st.aptStyle?.[style] ?? base
    const next = GRADE_CYCLE[(GRADE_CYCLE.indexOf(cur) + 1) % GRADE_CYCLE.length]
    setAptStyle(card.cardId, style, next === base ? null : next)
  }
  const excluded = st.lockedGlobal ? 'all races' : st.lockedCategories.length ? st.lockedCategories.map((c) => CATEGORY_LABEL[c]).join(', ') : ''

  return (
    <div className={`rounded-2xl border p-3 transition-colors ${st.owned ? 'border-border bg-surface' : 'border-transparent bg-surface/50 hover:bg-surface'}`}>
      <div className="flex items-center gap-3">
        <div className="group/apt relative">
          <Avatar card={card} size={44} className={`rounded-xl ${st.owned ? '' : 'opacity-60'}`} />
          <div className="pointer-events-none absolute left-0 top-full z-30 mt-1.5 hidden w-64 rounded-xl border border-border-strong bg-surface-2 p-3 shadow-2xl group-hover/apt:block">
            <AptitudeGrid card={card} aptStyle={st.aptStyle} />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className={`truncate text-[13.5px] font-medium ${st.owned ? 'text-text' : 'text-muted'}`} title={card.name}>{card.name}</div>
          <div className="truncate text-[12px] text-faint" title={card.title}>{card.title}</div>
        </div>
        <button
          onClick={() => setOwned(card.cardId, !st.owned)}
          className={`h-7 shrink-0 rounded-full px-3 text-[12px] font-medium transition-colors ${
            st.owned ? 'bg-primary text-primary-fg' : 'border border-border text-muted hover:border-border-strong hover:text-text'
          }`}
        >
          {st.owned ? 'Owned' : 'Add'}
        </button>
      </div>

      {st.owned && (
        <>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Stars value={st.stars} onChange={(v) => setStars(card.cardId, v)} />
            <Segmented
              value={st.potential}
              onChange={(v) => setPotential(card.cardId, v)}
              options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n), title: `Potential level ${n}` }))}
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2 text-[12px]">
            {peak && peak.score > 0 ? (
              <span className="text-faint">
                Best <b className="num font-medium text-text">{fmt(peak.score)}</b> · {CATEGORY_LABEL[peak.cat]} {STYLE_LABEL[peak.style].split(' ')[0]}
              </span>
            ) : (
              <span className="text-faint">No scoring skills</span>
            )}
            {excluded && <span className="truncate text-bad" title={`Excluded from ${excluded}`}>· excluded</span>}
            <button onClick={() => setMore((v) => !v)} className="ml-auto inline-flex items-center gap-0.5 text-faint hover:text-text">
              More <Icon d={ICON.chevron} className={`h-3.5 w-3.5 transition-transform ${more ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {more && (
            <div className="mt-3 space-y-3 border-t border-border pt-3">
              <div>
                <div className="mb-1.5 text-[11.5px] text-faint">Style aptitude raised in game? Click to change.</div>
                <div className="flex flex-wrap items-center gap-1">
                  {STYLES.map((style) => (
                    <button key={style} onClick={() => cycleApt(style)} className={`rounded-[6px] ${st.aptStyle?.[style] != null ? 'ring-1 ring-border-strong' : ''}`}>
                      <GradeBadge grade={st.aptStyle?.[style] ?? card.apt[style]} label={STYLE_LABEL[style].split(' ')[0]} />
                    </button>
                  ))}
                  {st.aptStyle && Object.keys(st.aptStyle).length > 0 && (
                    <button onClick={() => STYLES.forEach((s) => setAptStyle(card.cardId, s, null))} title="Reset" className="ml-1 text-faint hover:text-text">
                      <Icon d={ICON.reset} className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div>
                <div className="mb-1.5 text-[11.5px] text-faint">Keep out of teams</div>
                <div className="flex flex-wrap gap-1">
                  <button
                    onClick={() => toggleLockGlobal(card.cardId)}
                    className={`h-6 rounded-full px-2.5 text-[12px] ${st.lockedGlobal ? 'bg-bad/15 text-bad' : 'bg-hover text-muted hover:text-text'}`}
                  >
                    All
                  </button>
                  {CATEGORIES.map((c) => {
                    const locked = st.lockedCategories.includes(c)
                    return (
                      <button
                        key={c}
                        onClick={() => toggleLockCategory(card.cardId, c)}
                        className={`h-6 rounded-full px-2.5 text-[12px] ${locked ? 'bg-bad/15 text-bad' : 'bg-hover text-muted hover:text-text'}`}
                      >
                        {CATEGORY_LABEL[c]}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function Roster({ cards, skills }: { cards: Card[]; skills: Record<string, Skill> }) {
  const owned = useRoster((s) => s.owned)
  const bulkOwn = useRoster((s) => s.bulkOwn)
  const [q, setQ] = useState('')
  const [ownedOnly, setOwnedOnly] = useState(false)
  const [enOnly, setEnOnly] = useState(true)

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return cards.filter((c) => {
      if (enOnly && !c.releaseEn) return false
      if (ownedOnly && !owned[c.cardId]?.owned) return false
      if (query && !`${c.name} ${c.title}`.toLowerCase().includes(query)) return false
      return true
    })
  }, [cards, q, ownedOnly, enOnly, owned])

  const ownedCount = useMemo(() => Object.values(owned).filter((o) => o.owned).length, [owned])

  return (
    <div className="space-y-4">
      <div className="sticky top-[57px] z-20 -mx-1 flex flex-wrap items-center gap-x-5 gap-y-2 bg-bg/90 px-1 py-3 backdrop-blur">
        <div className="relative min-w-[220px] flex-1">
          <Icon d={ICON.search} className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search horses" className={`${input} w-full pl-9`} />
        </div>
        <Checkbox checked={ownedOnly} onChange={setOwnedOnly} label="Owned only" />
        <Checkbox checked={enOnly} onChange={setEnOnly} label="Global only" />
        <span className="text-[12.5px] text-faint">
          <b className="font-medium text-text">{ownedCount}</b> owned · {filtered.length} shown
        </span>
        <button onClick={() => bulkOwn(filtered.map((c) => c.cardId), true)} className="text-[12.5px] text-muted hover:text-text">
          Own all shown
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filtered.map((c) => (
          <CardTile key={c.cardId} card={c} skills={skills} />
        ))}
      </div>
      {filtered.length === 0 && <div className="py-16 text-center text-faint">No horses match.</div>}
    </div>
  )
}
