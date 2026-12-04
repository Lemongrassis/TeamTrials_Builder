import type { SupportCard } from '../types'
import type { ParsedSupportDump } from './umadump'
import { useRoster } from '../state/store'

// Apply a parsed umadump support / friend dump to the store; returns a message for the user
// (or null when the user cancelled).
export function applySupportDump(dump: ParsedSupportDump, supports: Record<string, SupportCard>): string | null {
  const st = useRoster.getState()
  if (dump.kind === 'supports') {
    const known = dump.supports.filter((s) => supports[String(s.supportId)])
    if (!known.length) return 'No support cards from this file match the dataset.'
    const replace = confirm(
      `Found ${known.length} support cards.\n\nOK — replace your support inventory with these.\nCancel — merge them into it.`,
    )
    st.importSupports(known, replace)
    const skipped = dump.supports.length - known.length
    return `Imported ${known.length} support cards.` + (skipped ? `\n${skipped} unknown card(s) skipped.` : '')
  }
  const known = dump.friends.filter((f) => supports[String(f.supportId)])
  if (!known.length) return 'No friend support cards from this file match the dataset.'
  st.setFriendSupports(known)
  return `Imported ${known.length} friends' support cards.\nThe deck's one not-owned card is "any card" by default — switch to "Friends' only" in the deck window to use just these.`
}
