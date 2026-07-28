import { formatMinutes } from './format'
import { formatWhen } from './when'

// What actually gets pasted into the group chat.
//
// It used to be a coordinate pair followed by one raw Google Maps URL per
// person, about six lines of machinery, which is a thing you send to a colleague
// to debug and not a thing you send to four friends on a Thursday. Nobody was
// ever going to send it, which meant the app's only multiplayer surface was one
// nobody used.
//
// Three lines: where and when, what it costs, and one link. The per person
// directions have not gone anywhere, they are on the panel next to each name,
// which is where somebody taps them from anyway.

export type Plan = {
  venueName: string
  /** Local wall clock, as `src/services/when.ts` defines it. */
  when: string
  attendees: number
  /** The worst trip, when every route has come back. */
  longestSec?: number
  link: string
}

export function shareMessage({ venueName, when, attendees, longestSec, link }: Plan): string {
  const name = venueName.trim() || 'the pin on the map'
  const time = formatWhen(when)
  const cost = longestSec === undefined ? '' : formatMinutes(longestSec)

  const lines = [time ? `${name}, ${time}.` : `${name}.`]
  // A plan whose routes have not landed still has a venue and a time worth
  // sending. It just does not get to make a claim about the driving.
  if (attendees > 0) {
    const who = attendees > 1 ? `${attendees} of us` : 'Just me'
    const trip = !cost ? '' : attendees > 1 ? `, longest trip ${cost}` : `, ${cost}`
    lines.push(`${who}${trip}.`)
  }
  lines.push(link)
  return lines.join('\n')
}
