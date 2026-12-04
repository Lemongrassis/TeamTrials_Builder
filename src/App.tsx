import { useEffect, useMemo, useRef, useState } from 'react'
import type { Card, Grade, SupportCard } from './types'
import { useGameData } from './data/useGameData'
import { parseSupportDump, parseUmadump } from './data/umadump'
import { applySupportDump } from './data/importSupports'
import { exportRoster, useRoster, type RosterExport } from './state/store'
import { currentScenario, witCheck } from './scoring/value'
import { Roster } from './components/Roster'
import { Teams } from './components/Teams'
import { Rankings } from './components/Rankings'
import { Skills } from './components/Skills'
import { Supports } from './components/Supports'
import { Icon, Popover, Segmented, Toggle } from './components/ui'
import { ICON, btn, pct } from './components/tokens'

type Tab = 'teams' | 'roster' | 'supports' | 'skills' | 'rankings'

const REPO_URL = 'https://github.com/DualChimerra/TeamTrials_Builder'
const KOFI_URL = 'https://ko-fi.com/dualchimerra'

const GITHUB =
  'M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49l-.01-1.86c-2.78.62-3.37-1.37-3.37-1.37-.46-1.18-1.11-1.5-1.11-1.5-.91-.63.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05a9.3 9.3 0 0 1 5 0c1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9l-.01 2.81c0 .27.18.6.69.49A10.26 10.26 0 0 0 22 12.25C22 6.58 17.52 2 12 2Z'

const PAGES: Record<Tab, { label: string; title: string; sub: string }> = {
  teams: {
    label: 'Teams',
    title: 'Your best teams',
    sub: 'Three horses on three different running styles for each race, ranked by the Team Trials points their own skills are expected to earn.',
  },
  roster: {
    label: 'Roster',
    title: 'Roster',
    sub: 'Mark the horses on your account with their stars and potential level — both change which skills they bring.',
  },
  supports: {
    label: 'Supports',
    title: 'Support cards',
    sub: 'Your support cards with their limit breaks, and the cards your friends lend. The deck builder (Deck button on a horse in Teams) picks from these.',
  },
  skills: {
    label: 'Skills',
    title: 'Skills',
    sub: 'Every skill on Global with its expected points for a race and style, and where to get it.',
  },
  rankings: {
    label: 'Top-100',
    title: 'Top-100 meta',
    sub: 'What the top Team Trials players run, per race and running style.',
  },
}

function SettingsPanel({ cards, supports, onClose }: { cards: Card[]; supports: Record<string, SupportCard>; onClose: () => void }) {
  const settings = useRoster((s) => s.settings)
  const update = useRoster((s) => s.updateSettings)
  const importData = useRoster((s) => s.importData)
  const importOwnedCards = useRoster((s) => s.importOwnedCards)
  const reset = useRoster((s) => s.reset)
  const fileInput = useRef<HTMLInputElement>(null)

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(exportRoster(), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `tt-roster-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const importUmadump = (dump: NonNullable<ReturnType<typeof parseUmadump>>) => {
    const known = new Set(cards.map((c) => c.cardId))
    const matched = dump.cards.filter((c) => known.has(c.cardId))
    const unknown = dump.cards.length - matched.length
    if (!matched.length) {
      alert('No horses from this umadump file match the dataset.')
      return
    }
    const what = dump.kind === 'cards' ? 'owned horses (with ★ and potential)' : 'horses from your veteran list'
    const replace =
      dump.kind === 'cards' &&
      confirm(
        `Found ${matched.length} ${what}.\n\nOK — replace your roster: mark only these horses as owned.\nCancel — merge: add them to the horses already marked.`,
      )
    importOwnedCards(matched, replace)
    onClose()
    alert(`Imported ${matched.length} ${what}.` + (unknown ? `\n${unknown} card(s) were skipped because they are not in the dataset yet.` : ''))
  }

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    file
      .text()
      .then((txt) => {
        const json: unknown = JSON.parse(txt)
        const dump = parseUmadump(json)
        if (dump) return importUmadump(dump)
        const sdump = parseSupportDump(json)
        if (sdump) {
          const msg = applySupportDump(sdump, supports)
          onClose()
          if (msg) alert(msg)
          return
        }
        const data = json as RosterExport
        if (!data || typeof data !== 'object' || (!data.owned && !data.overrides && !data.custom && !data.settings && !data.supports)) throw new Error('Not a roster file')
        importData(data)
        onClose()
      })
      .catch(() => alert('Could not import: the file is neither a roster backup nor a umadump card_data.json / trained_chara_data.json / support_card_data.json / friend_data.json.'))
  }

  const section = 'space-y-3 border-t border-border px-4 py-4 first:border-0'
  const head = 'text-[11.5px] font-medium uppercase tracking-wider text-faint'

  return (
    <Popover onClose={onClose} className="right-0 top-full max-h-[calc(100vh-80px)] w-[340px] overflow-y-auto">
      <div className={section}>
        <div className={head}>Scoring</div>
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-text">Race wit</span>
            <span className="num text-[12.5px] text-muted">
              {settings.wit} · skills pass the wit check {pct(witCheck(settings.wit))}
            </span>
          </div>
          <input
            type="range"
            min={400}
            max={1800}
            step={50}
            value={settings.wit}
            onChange={(e) => update({ wit: Number(e.target.value) })}
            className="mt-2 w-full accent-[var(--primary)]"
          />
          <div className="text-[11.5px] leading-snug text-faint">Typical wit of your trained horses. Uniques and stat passives skip the check.</div>
        </div>
        <Toggle checked={settings.includeEvolutions} onChange={(v) => update({ includeEvolutions: v })} label="Count pink (evolved) skills" hint="Assumes you meet the evolution conditions in training." />
        <Toggle checked={settings.includeEvent} onChange={(v) => update({ includeEvent: v })} label="Count event skills" hint="Skills from the horse's own story events (not guaranteed)." />
        <Toggle checked={settings.countScenario} onChange={(v) => update({ countScenario: v })} label={`Count ${currentScenario() ?? 'current scenario'} skills`} hint="Every horse trained in the current scenario gets them, so they're off by default. Older scenarios' skills always count." />
      </div>
      <div className={section}>
        <div className={head}>Teams</div>
        <Toggle checked={settings.uniqueAcrossTeams} onChange={(v) => update({ uniqueAcrossTeams: v })} label="Each horse in one team only" />
        <Toggle checked={settings.prioritizePopular} onChange={(v) => update({ prioritizePopular: v })} label="Top-100 picks first in the swap list" />
        <Toggle checked={settings.requireSurface} onChange={(v) => update({ requireSurface: v })} label="Check turf / dirt aptitude" />
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[13px] text-text">Aptitude floor</div>
            <div className="text-[11.5px] leading-snug text-faint">Not scored — only hides horses below it.</div>
          </div>
          <Segmented
            value={settings.minAptitude}
            onChange={(v: Grade) => update({ minAptitude: v })}
            options={(['B', 'C', 'D', 'E', 'G'] as Grade[]).map((g) => ({ value: g, label: g === 'G' ? 'Any' : g }))}
          />
        </div>
      </div>
      <div className={section}>
        <div className={head}>Roster file</div>
        <div className="flex gap-2">
          <button onClick={handleExport} className={`${btn} flex-1`}>
            <Icon d={ICON.download} /> Export
          </button>
          <button onClick={() => fileInput.current?.click()} className={`${btn} flex-1`}>
            <Icon d={ICON.upload} /> Import
          </button>
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={handleImport} />
        </div>
        <div className="text-[11.5px] leading-snug text-faint">
          Import also reads umadump <code>card_data.json</code> (owned horses, ★, potential), <code>trained_chara_data.json</code>,{' '}
          <code>support_card_data.json</code> (support cards, limit breaks) and <code>friend_data.json</code> (friends&apos; lendable cards).
        </div>
        <button onClick={() => confirm('Reset your whole roster?') && reset()} className="text-[12.5px] text-bad hover:underline">
          Reset roster
        </button>
      </div>
    </Popover>
  )
}

export default function App() {
  const { data, error, loading } = useGameData()
  const [tab, setTab] = useState<Tab>('teams')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const owned = useRoster((s) => s.owned)
  const theme = useRoster((s) => s.settings.theme)
  const updateSettings = useRoster((s) => s.updateSettings)
  const ownedCount = useMemo(() => Object.values(owned).filter((o) => o.owned).length, [owned])
  const supportCount = useRoster((s) => Object.keys(s.supports).length)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const page = PAGES[tab]
  const tabs: Tab[] = ['teams', 'roster', 'supports', 'skills', 'rankings']

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-30 h-[57px] border-b border-border bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1280px] items-center gap-3 px-3 md:gap-6 md:px-8">
          <div className="flex shrink-0 items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-[11px] font-bold tracking-tight text-primary-fg">TT</span>
            <span className="hidden text-[14px] font-semibold tracking-tight text-text sm:inline">Team Trials Builder</span>
          </div>
          <nav className="-mb-px flex h-full min-w-0 items-stretch gap-1 overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t}
                onClick={() => { setTab(t); setSettingsOpen(false) }}
                className={`relative flex shrink-0 items-center gap-1.5 px-2.5 text-[13.5px] transition-colors ${
                  tab === t ? 'text-text' : 'text-muted hover:text-text'
                }`}
              >
                {PAGES[t].label}
                {t === 'roster' && ownedCount > 0 && <span className="num rounded-full bg-hover px-1.5 text-[11px] text-muted">{ownedCount}</span>}
                {t === 'supports' && supportCount > 0 && <span className="num rounded-full bg-hover px-1.5 text-[11px] text-muted">{supportCount}</span>}
                {tab === t && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-primary" />}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hidden h-8 w-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-text sm:grid" title="Source on GitHub">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
                <path d={GITHUB} />
              </svg>
            </a>
            <button
              onClick={() => updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}
              className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-text"
              title="Toggle theme"
            >
              <Icon d={theme === 'dark' ? ICON.sun : ICON.moon} />
            </button>
            <div className="relative">
              <button onClick={() => setSettingsOpen((v) => !v)} className={btn}>
                <Icon d={ICON.sliders} /> <span className="hidden sm:inline">Settings</span>
              </button>
              {settingsOpen && <SettingsPanel cards={data?.cards ?? []} supports={data?.supports ?? {}} onClose={() => setSettingsOpen(false)} />}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-8 md:px-8">
        <div className="mb-8 max-w-3xl">
          <h1 className="text-[26px] font-semibold tracking-tight text-text">{page.title}</h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{page.sub}</p>
        </div>
        {loading && <div className="py-24 text-center text-muted">Loading game data…</div>}
        {error && <div className="rounded-2xl border border-bad/40 bg-bad/10 p-6 text-center text-bad">Failed to load data: {error}</div>}
        {data && (
          <div key={tab} className="animate-fade-in">
            {tab === 'teams' ? (
              <Teams cards={data.cards} skills={data.skills} ttMeta={data.ttMeta} supports={data.supports} scenarios={data.scenarios} />
            ) : tab === 'rankings' ? (
              <Rankings cards={data.cards} skills={data.skills} ttMeta={data.ttMeta} supports={data.supports} />
            ) : tab === 'supports' ? (
              <Supports supports={data.supports} />
            ) : tab === 'skills' ? (
              <Skills skills={data.skills} cards={data.cards} supports={data.supports} values={data.values} />
            ) : (
              <Roster cards={data.cards} skills={data.skills} />
            )}
          </div>
        )}
        <footer className="mt-16 flex flex-wrap gap-x-3 gap-y-1 border-t border-border pt-6 text-[12px] text-faint">
          <span>Data from gametora.com</span>
          <span>·</span>
          <span>Not affiliated with Cygames</span>
          <span>·</span>
          <span>Dataset v{data?.version ?? '…'}</span>
          <span className="ml-auto flex gap-3">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-muted">GitHub</a>
            <a href={KOFI_URL} target="_blank" rel="noreferrer" className="hover:text-muted">Ko-fi</a>
          </span>
        </footer>
      </main>
    </div>
  )
}
