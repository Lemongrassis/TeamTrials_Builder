import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Card, Grade, Style } from '../types'
import { STYLE_LABEL } from '../types'
import type { Kind } from '../scoring/value'
import { skillIcon } from '../data/load'
import { ICON, KIND_LABEL, KIND_VAR, STYLE_VAR } from './tokens'

export function Icon({ d, className = 'h-4 w-4' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}

// ---- skill kinds ----

export function KindTag({ kind }: { kind: Kind }) {
  return (
    <span
      className="inline-flex h-[18px] items-center rounded-[5px] px-1.5 text-[10.5px] font-medium"
      style={{ color: KIND_VAR[kind], background: `color-mix(in srgb, ${KIND_VAR[kind]} 14%, transparent)` }}
    >
      {KIND_LABEL[kind]}
    </span>
  )
}

export function ScenarioTag({ name, short, current = true }: { name: string; short?: boolean; current?: boolean }) {
  if (!current)
    return (
      <span title={`Any horse could learn this in ${name} (an older scenario) — counted like any other skill`} className="inline-flex h-[18px] shrink-0 items-center rounded-[5px] bg-hover px-1.5 text-[10.5px] text-faint">
        {name}
      </span>
    )
  return (
    <span
      title={`Every horse trained in ${name}, the current scenario, can learn this — not counted by default`}
      className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[5px] border border-dashed border-scenario/50 px-1.5 text-[10.5px] font-medium text-scenario"
    >
      {short ? name.split(' ').map((w) => w[0]).join('') : name}
    </span>
  )
}

export function SkillIcon({ iconid, size = 18 }: { iconid: number; size?: number }) {
  const [err, setErr] = useState(false)
  if (err) return <span className="inline-block shrink-0 rounded bg-surface-2" style={{ width: size, height: size }} />
  return (
    <img
      src={skillIcon(iconid)}
      alt=""
      width={size}
      height={size}
      className="shrink-0"
      loading="lazy"
      draggable={false}
      onError={() => setErr(true)}
    />
  )
}

// ---- aptitude grades ----
const GRADE_VAR: Record<string, string> = {
  S: '#f5c542',
  A: '#f08a5d',
  B: '#e66fb0',
  C: '#4fc38a',
  D: '#5f9ee8',
}
export function GradeBadge({ grade, label }: { grade: Grade; label?: string }) {
  const c = GRADE_VAR[grade]
  return (
    <span
      className="inline-flex h-[20px] items-center gap-1 rounded-[5px] px-1.5 text-[11px] font-semibold"
      style={c ? { color: c, background: `color-mix(in srgb, ${c} 14%, transparent)` } : { color: 'var(--faint)', background: 'var(--hover)' }}
      title={label ? `${label} ${grade}` : undefined}
    >
      {label && <span className="font-normal text-muted">{label}</span>}
      {grade}
    </span>
  )
}

export function AptitudeGrid({ card, aptStyle }: { card: Card; aptStyle?: Partial<Record<Style, Grade>> }) {
  const sg = (s: Style): Grade => aptStyle?.[s] ?? card.apt[s]
  const rows: [string, [string, Grade][]][] = [
    ['Surface', [['Turf', card.apt.turf], ['Dirt', card.apt.dirt]]],
    ['Distance', [['Sprint', card.apt.short], ['Mile', card.apt.mile], ['Medium', card.apt.medium], ['Long', card.apt.long]]],
    ['Style', [['Front', sg('front')], ['Pace', sg('pace')], ['Late', sg('late')], ['End', sg('end')]]],
  ]
  return (
    <div className="space-y-1.5">
      {rows.map(([title, items]) => (
        <div key={title} className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[11px] text-faint">{title}</span>
          <div className="flex flex-wrap gap-1">
            {items.map(([l, g]) => (
              <GradeBadge key={l} grade={g} label={l} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

// ---- running styles ----
export function StyleBadge({ style, full, caret }: { style: Style; full?: boolean; caret?: boolean }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-hover pl-2 pr-2.5 text-[12px] font-medium text-text">
      <span className="h-2 w-2 rounded-full" style={{ background: STYLE_VAR[style] }} />
      {full ? STYLE_LABEL[style] : STYLE_LABEL[style].split(' ')[0]}
      {caret && <Icon d={ICON.chevron} className="-mr-1 h-3.5 w-3.5 text-faint" />}
    </span>
  )
}

// ---- inputs ----
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  size = 'sm',
}: {
  options: { value: T; label: ReactNode; title?: string }[]
  value: T
  onChange: (v: T) => void
  size?: 'sm' | 'md'
}) {
  return (
    <div className="inline-flex rounded-lg bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`rounded-md font-medium transition-colors ${size === 'md' ? 'h-7 px-3 text-[13px]' : 'h-6 px-2 text-[12px]'} ${
            value === o.value ? 'bg-surface text-text shadow-sm ring-1 ring-border' : 'text-muted hover:text-text'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  hint?: string
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 text-left">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-text">{label}</span>
        {hint && <span className="block text-[11.5px] leading-snug text-faint">{hint}</span>}
      </span>
      <span className={`relative mt-0.5 inline-block h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-border-strong'}`}>
        <span
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full shadow-sm transition-transform ${checked ? 'translate-x-4 bg-primary-fg' : 'bg-white'}`}
        />
      </span>
    </button>
  )
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-[13px] text-muted hover:text-text">
      <span className={`grid h-4 w-4 place-items-center rounded-[5px] border transition-colors ${checked ? 'border-primary bg-primary' : 'border-border-strong'}`}>
        <svg viewBox="0 0 12 12" className={`h-3 w-3 ${checked ? 'opacity-100' : 'opacity-0'}`} fill="none">
          <path d="M2.5 6.2l2.2 2.2 4.8-4.8" stroke="var(--primary-fg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span>{label}</span>
    </button>
  )
}

// Multi-select filter chips.
export function Chips<T extends string>({
  options,
  selected,
  onToggle,
}: {
  options: { value: T; label: ReactNode }[]
  selected: Set<T>
  onToggle: (v: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = selected.has(o.value)
        return (
          <button
            key={o.value}
            onClick={() => onToggle(o.value)}
            className={`h-7 rounded-full border px-3 text-[12.5px] transition-colors ${
              on ? 'border-primary bg-primary text-primary-fg' : 'border-border text-muted hover:border-border-strong hover:text-text'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// A click-outside layer + floating panel. The layer is portalled to <body>: a
// backdrop-filter ancestor (the sticky header) would otherwise clip `fixed`.
export function Popover({
  onClose,
  children,
  className = '',
}: {
  onClose: () => void
  children: ReactNode
  className?: string
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <>
      {createPortal(<div className="fixed inset-0 z-[25]" onClick={onClose} />, document.body)}
      <div className={`animate-fade-in absolute z-40 mt-1.5 rounded-xl border border-border-strong bg-surface-2 shadow-2xl shadow-black/30 ${className}`}>
        {children}
      </div>
    </>
  )
}

// Centered dialog over a dimmed page (portalled to <body>).
export function Modal({ onClose, children, className = '' }: { onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 backdrop-blur-[2px] md:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`animate-fade-in relative w-full rounded-2xl border border-border-strong bg-bg shadow-2xl shadow-black/40 ${className}`}>{children}</div>
    </div>,
    document.body,
  )
}
