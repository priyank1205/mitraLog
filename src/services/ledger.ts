import { formatMinutes } from './format'
import type { Meetup } from '../types'

export type Balance = {
  // What this person has actually spent getting to meetups.
  travelledSec: number
  // Positive means they have carried more than their share of the group's
  // travel, so the next venue should favour them.
  balanceSec: number
  meetups: number
}

// Share is measured per meetup, against the people who actually went.
//
// The previous version summed every friend's minutes and compared each against
// the mean over the whole friend list, which meant somebody who had never come
// out read as the person owed the least, and adding a friend silently moved
// everybody else's balance. Comparing a meetup only against its own attendees
// keeps a non-attendee at exactly zero, which is what "did not participate"
// should mean, and makes the balances across the group sum to zero.
export function computeBalances(history: Meetup[]): Record<string, Balance> {
  const balances: Record<string, Balance> = {}
  for (const meetup of history) {
    const attended = Object.entries(meetup.durationsSec ?? {})
      .filter(([, seconds]) => typeof seconds === 'number' && Number.isFinite(seconds))
    if (!attended.length) continue
    const share = attended.reduce((sum, [, seconds]) => sum + seconds, 0) / attended.length
    for (const [friendId, seconds] of attended) {
      const running = balances[friendId] ?? { travelledSec: 0, balanceSec: 0, meetups: 0 }
      balances[friendId] = {
        travelledSec: running.travelledSec + seconds,
        balanceSec: running.balanceSec + (seconds - share),
        meetups: running.meetups + 1,
      }
    }
  }
  return balances
}

// rankCandidates weights by seconds owed, so it takes the flat form.
export const owedSeconds = (balances: Record<string, Balance>): Record<string, number> =>
  Object.fromEntries(Object.entries(balances).map(([friendId, balance]) => [friendId, balance.balanceSec]))

// Under five minutes is noise, not a debt. One shared constant so that the
// ranking and the sentence explaining the ranking can never disagree about
// whether anybody is owed anything.
export const OWED_THRESHOLD_SEC = 300

// Where somebody stands relative to an even share, in the three states the
// interface can act on. `absent` is not a zero: it is a person who has not been
// to a logged meetup, and reading that as "level" is exactly the mistake the old
// ledger maths made.
export type Standing = 'due' | 'level' | 'short' | 'absent'

export function standingOf(balance: Balance | undefined, thresholdSec = OWED_THRESHOLD_SEC): Standing {
  if (!balance || !balance.meetups) return 'absent'
  if (balance.balanceSec >= thresholdSec) return 'due'
  if (balance.balanceSec <= -thresholdSec) return 'short'
  return 'level'
}

// The words. Debt language went with the objective dropdown: nobody owes anybody
// anything here, some people have simply been driving further than the rest, and
// the only decision it feeds is where to meet next. So the ledger describes an
// even share and whose turn it is, and never a balance somebody is carrying.
//
// One function for it, because these sentences are read out on the chips and
// printed in the group sheet, and two copies of a sentence drift.
export function describeStanding(balance: Balance | undefined, thresholdSec = OWED_THRESHOLD_SEC): string {
  const standing = standingOf(balance, thresholdSec)
  if (standing === 'absent') return 'not been to a logged meetup yet'
  if (standing === 'level') return 'level with the group'
  const gap = formatMinutes(Math.abs(balance!.balanceSec))
  return standing === 'due' ? `${gap} above an even share, so the next one is theirs` : `${gap} below an even share`
}

// The same figure at chip width, where there is room for a sign and a number and
// nothing else. Level and absent have no figure on purpose: rendering "0 min"
// for both would print the one distinction this ledger exists to keep.
export function offsetFigure(balance: Balance | undefined, thresholdSec = OWED_THRESHOLD_SEC): string | null {
  const standing = standingOf(balance, thresholdSec)
  if (standing === 'absent' || standing === 'level') return null
  const minutes = Math.round(Math.abs(balance!.balanceSec) / 60)
  return `${balance!.balanceSec > 0 ? '+' : '-'}${minutes}`
}

// Whoever has carried the most travel, so a ranking can explain itself in words
// instead of asking somebody to choose a scoring function. Returns null when
// nothing has been logged, or when nobody is meaningfully behind.
export function mostOwed(balances: Record<string, Balance>, thresholdSec = OWED_THRESHOLD_SEC): { friendId: string; balanceSec: number } | null {
  let leader: { friendId: string; balanceSec: number } | null = null
  for (const [friendId, balance] of Object.entries(balances)) {
    if (balance.balanceSec < thresholdSec) continue
    if (!leader || balance.balanceSec > leader.balanceSec) leader = { friendId, balanceSec: balance.balanceSec }
  }
  return leader
}
