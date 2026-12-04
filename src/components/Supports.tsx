import { useMemo, useRef, useState } from 'react'
import type { SupportCard, SupportType } from '../types'
import { useRoster } from '../state/store'
import { supportIcon } from '../data/load'
import { parseSupportDump } from '../data/umadump'
import { applySupportDump } from '../data/importSupports'
import { SUPPORT_TYPES, TYPE_COLOR, TYPE_LABEL, maxLevel, rarityLabel } from '../scoring/deck'
import { Checkbox, Chips, Icon } from './ui'
import { ICON, btn, btnGhost, input } from './tokens'

export function SupportThumb({ id, sup, size = 44, className = '' }: { id: number; sup?: SupportCard; size?: number; className?: string }) {
  return (
    <img
      src={supportIcon(id)}
      alt={sup?.name ?? String(id)}
      title={sup ? `${rarityLabel(sup.rarity)} ${sup.name} ${sup.title}` : `#${id}`}
      width={size}
      height={size}
      className={`shrink-0 rounded-lg bg-surface-2 object-cover ${className}`}
      style={{ width: size, height: size }}
      loading="lazy"
      draggable={false}
      onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
    />
  )
}

export function TypeBadge({ type, rarity }: { type: SupportType | string | null | undefined; rarity?: number | null }) {
  const t = (type ?? 'friend') as SupportType
  const c = TYPE_COLOR[t] ?? 'var(--faint)'
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-[10.5px] font-medium" style={{ color: c, background: `color-mix(in srgb, ${c} 15%, transparent)` }}>
      {rarity != null && <span className="opacity-80">{rarityLabel(rarity)}</span>}
      {TYPE_LABEL[t] ?? t}
    </span>
  )
}

// ◆◆◆◇ limit-break pips.
export function LbPips({ lb }: { lb: number }) {
  return (
    <span className="inline-flex gap-[2px]" title={lb >= 4 ? 'Max limit break' : `Limit break ${lb}/4`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`h-1.5 w-1.5 rotate-45 rounded-[1px] ${i < lb ? 'bg-gold' : 'bg-border-strong'}`} />
      ))}
    </span>
  )
}

function SupportTile({ id, sup }: { id: number; sup: SupportCard }) {
  const st = useRoster((s) => s.supports[id])
  const setSupport = useRoster((s) => s.setSupport)
  const owned = !!st
  return (
    <div className={`flex gap-3 rounded-2xl border p-2.5 transition-colors ${owned ? 'border-border bg-surface' : 'border-transparent bg-surface/50 hover:bg-surface'}`}>
      <SupportThumb id={id} sup={sup} size={52} className={owned ? '' : 'opacity-50'} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className={`truncate text-[13px] font-medium ${owned ? 'text-text' : 'text-muted'}`} title={sup.name}>
            {sup.name}
          </span>
        </div>
        <div className="truncate text-[11.5px] text-faint" title={sup.title}>
          {sup.title}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <TypeBadge type={sup.type} rarity={sup.rarity} />
          <div className="ml-auto flex items-center gap-0.5" title="Limit break (click again to remove)">
            {[0, 1, 2, 3, 4].map((lb) => (
              <button
                key={lb}
                onClick={() => setSupport(id, st?.lb === lb ? null : { lb, level: st?.level })}
                className={`num h-5 min-w-5 rounded-[5px] px-1 text-[10.5px] transition-colors ${
                  owned && st.lb === lb ? 'bg-primary text-primary-fg' : owned && lb < st.lb ? 'bg-hover text-muted' : 'text-faint hover:bg-hover hover:text-text'
                }`}
              >
                {lb === 4 ? 'MLB' : lb}
              </button>
            ))}
          </div>
        </div>
        {owned && st.level != null && (
          <div className="mt-1 text-[10.5px] text-faint">
            Lv {st.level} / {maxLevel(sup.rarity, st.lb)}
          </div>
        )}
      </div>
    </div>
  )
}

const LIMIT = 240

export function Supports({ supports }: { supports: Record<string, SupportCard> }) {
  const inventory = useRoster((s) => s.supports)
  const friends = useRoster((s) => s.friendSupports)
  const setFriendSupports = useRoster((s) => s.setFriendSupports)
  const importSupports = useRoster((s) => s.importSupports)
  const [q, setQ] = useState('')
  const [types, setTypes] = useState<Set<SupportType>>(new Set())
  const [mine, setMine] = useState(false)
  const [globalOnly, setGlobalOnly] = useState(true)
  const [rarities, setRarities] = useState<Set<string>>(new Set(['3']))
  const fileInput = useRef<HTMLInputElement>(null)

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return Object.entries(supports)
      .filter(([id, s]) => {
        const own = !!inventory[Number(id)]
        if (mine && !own) return false
        if (!own && globalOnly && !s.releaseEn) return false
        if (types.size && !types.has(s.type as SupportType)) return false
        if (!own && rarities.size && !rarities.has(String(s.rarity))) return false
        if (needle && !`${s.name} ${s.title}`.toLowerCase().includes(needle)) return false
        return true
      })
      .sort(([a, x], [b, y]) => Number(!!inventory[Number(b)]) - Number(!!inventory[Number(a)]) || (y.rarity ?? 0) - (x.rarity ?? 0) || (y.releaseEn ?? '').localeCompare(x.releaseEn ?? '') || Number(b) - Number(a))
  }, [supports, inventory, q, types, mine, globalOnly, rarities])

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    file
      .text()
      .then((txt) => {
        const dump = parseSupportDump(JSON.parse(txt))
        if (!dump) throw new Error('not a support dump')
        const msg = applySupportDump(dump, supports)
        if (msg) alert(msg)
      })
      .catch(() => alert('Could not import: expected a umadump support_card_data.json or friend_data.json.'))
  }

  const ownedCount = Object.keys(inventory).length
  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set)
    if (n.has(v)) n.delete(v)
    else n.add(v)
    return n
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Icon d={ICON.search} className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a card" className={`${input} w-56 pl-8`} />
        </div>
        <Chips options={SUPPORT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} selected={types} onToggle={(t) => setTypes((s) => toggle(s, t))} />
        <Chips options={[{ value: '3', label: 'SSR' }, { value: '2', label: 'SR' }, { value: '1', label: 'R' }]} selected={rarities} onToggle={(r) => setRarities((s) => toggle(s, r))} />
        <Checkbox checked={mine} onChange={setMine} label={`Mine only (${ownedCount})`} />
        <Checkbox checked={globalOnly} onChange={setGlobalOnly} label="Global (EN) only" />
        <div className="ml-auto flex gap-2">
          <button onClick={() => fileInput.current?.click()} className={btn} title="umadump support_card_data.json or friend_data.json">
            <Icon d={ICON.upload} /> Import umadump
          </button>
          {ownedCount > 0 && (
            <button onClick={() => confirm('Remove every support card from your inventory?') && importSupports([], true)} className={btnGhost}>
              Clear
            </button>
          )}
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={handleImport} />
        </div>
      </div>

      {friends.length > 0 && (
        <section>
          <div className="mb-2 flex items-baseline gap-3">
            <h2 className="text-[15px] font-semibold text-text">Friends&apos; cards</h2>
            <span className="text-[12px] text-faint">{friends.length} lendable · from friend_data.json</span>
            <button onClick={() => setFriendSupports([])} className="ml-auto text-[12px] text-faint hover:text-bad">
              Remove
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {friends.map((f) => {
              const sup = supports[String(f.supportId)]
              return (
                <div key={`${f.owner}:${f.supportId}`} className="flex items-center gap-2 rounded-xl border border-border bg-surface py-1.5 pl-1.5 pr-3">
                  <SupportThumb id={f.supportId} sup={sup} size={32} />
                  <div className="min-w-0">
                    <div className="max-w-[10rem] truncate text-[12.5px] text-text">{sup?.name ?? f.supportId}</div>
                    <div className="flex items-center gap-1.5 text-[11px] text-faint">
                      <LbPips lb={f.lb} /> <span className="max-w-[7rem] truncate">{f.owner}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {ownedCount === 0 && (
        <div className="rounded-2xl border border-dashed border-border p-5 text-[13px] leading-relaxed text-muted">
          Import your umadump <code>support_card_data.json</code> to load every support card with its limit break — or set them by hand below (click a limit break
          to own a card, click it again to remove). <code>friend_data.json</code> adds the cards your friends lend.
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {list.slice(0, LIMIT).map(([id, sup]) => (
          <SupportTile key={id} id={Number(id)} sup={sup} />
        ))}
      </div>
      {list.length > LIMIT && <div className="text-center text-[12px] text-faint">+{list.length - LIMIT} more — search or filter</div>}
      {list.length === 0 && <div className="py-10 text-center text-[13px] text-faint">No card matches.</div>}
    </div>
  )
}
