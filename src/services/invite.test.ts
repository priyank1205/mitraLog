import { describe, expect, it } from 'vitest'
import { FRIEND_COLOURS } from '../config/palette'
import { decodeInvite, encodeInvite, findPerson, inviteFairness, inviteUrl, readInviteParam, type Invite } from './invite'

const plan: Invite = {
  venueName: 'Chisel',
  venue: { lat: 12.9719, lng: 77.6412 },
  when: '2026-08-01T19:00',
  people: [
    { name: 'Karthik', durationSec: 1440, colourIndex: 2 },
    { name: 'Aditi', durationSec: 1080, colourIndex: 0 },
    { name: 'Rohan', durationSec: 1920, colourIndex: 5 },
  ],
}

// Hand built rather than round tripped, so a test for damaged input can damage
// one field of an otherwise valid payload.
const encodeRaw = (value: unknown) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

describe('encodeInvite and decodeInvite', () => {
  it('round trips a plan', () => {
    expect(decodeInvite(encodeInvite(plan))).toEqual(plan)
  })

  it('survives a group chat: url safe characters only', () => {
    expect(encodeInvite(plan)).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('stays short enough to paste, around 330 characters for five people', () => {
    const five: Invite = {
      ...plan,
      people: ['Karthik', 'Aditi', 'Rohan', 'Meera', 'Sanjay'].map((name, index) => ({ name, durationSec: 1000 + index * 120, colourIndex: index })),
    }
    expect(encodeInvite(five).length).toBeLessThan(400)
  })

  // btoa throws outright above code point 255, so without the UTF-8 step a group
  // with a name in any non-Latin script could not produce a link at all.
  it('carries names outside Latin-1', () => {
    const decoded = decodeInvite(encodeInvite({ ...plan, venueName: 'ಚಿಸೆಲ್', people: [{ name: 'ಕಾರ್ತಿಕ್', durationSec: 600, colourIndex: 1 }] }))
    expect(decoded?.venueName).toBe('ಚಿಸೆಲ್')
    expect(decoded?.people[0].name).toBe('ಕಾರ್ತಿಕ್')
  })

  it('rounds coordinates to five decimals, which is about a metre', () => {
    const decoded = decodeInvite(encodeInvite({ ...plan, venue: { lat: 12.97194321, lng: 77.64127777 } }))
    expect(decoded?.venue).toEqual({ lat: 12.97194, lng: 77.64128 })
  })

  it('carries a route that could not be measured rather than dropping the person', () => {
    const decoded = decodeInvite(encodeInvite({ ...plan, people: [{ name: 'Karthik', durationSec: null, colourIndex: 2 }] }))
    expect(decoded?.people).toEqual([{ name: 'Karthik', durationSec: null, colourIndex: 2 }])
  })
})

describe('decodeInvite, damaged input', () => {
  it.each([
    ['empty', ''],
    ['not base64url', 'not base64!!'],
    ['truncated in transit', encodeInvite(plan).slice(0, 40)],
    ['base64 of something that is not json', encodeRaw('').slice(0, 6)],
    ['json that is not an object', encodeRaw([1, 2, 3])],
    ['json that is a bare string', encodeRaw('Chisel')],
  ])('refuses %s', (_label, encoded) => {
    expect(decodeInvite(encoded)).toBeNull()
  })

  it('refuses a version it does not know, rather than guessing at the shape', () => {
    expect(decodeInvite(encodeRaw({ v: 2, n: 'Chisel', c: [12.97, 77.64], w: '2026-08-01T19:00', p: [['Karthik', 1440, 2]] }))).toBeNull()
  })

  it.each([
    ['a latitude off the planet', [900, 77.64]],
    ['a longitude that is a string of letters', [12.97, 'east']],
    ['one coordinate instead of two', [12.97]],
    ['no coordinates at all', null],
  ])('refuses %s', (_label, c) => {
    expect(decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c, w: '2026-08-01T19:00', p: [['Karthik', 1440, 2]] }))).toBeNull()
  })

  // A meetup that half the group turns up to at the wrong hour is worse than one
  // nobody could open.
  it.each([
    ['a time in the wrong format', '01/08/2026 7pm'],
    ['a date that does not exist', '2026-02-31T19:00'],
    ['no time at all', undefined],
  ])('refuses %s', (_label, w) => {
    expect(decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c: [12.97, 77.64], w, p: [['Karthik', 1440, 2]] }))).toBeNull()
  })

  it('refuses an invite with nowhere to be', () => {
    expect(decodeInvite(encodeRaw({ v: 1, n: '   ', c: [12.97, 77.64], w: '2026-08-01T19:00', p: [['Karthik', 1440, 2]] }))).toBeNull()
  })

  it('refuses an invite with nobody on it', () => {
    expect(decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c: [12.97, 77.64], w: '2026-08-01T19:00', p: [] }))).toBeNull()
  })

  // Dropping the unreadable one would hand somebody an invite that does not
  // list them, which reads as not being invited.
  it('fails the whole invite rather than quietly shortening the guest list', () => {
    expect(decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c: [12.97, 77.64], w: '2026-08-01T19:00', p: [['Karthik', 1440, 2], [null, 900, 1]] }))).toBeNull()
  })
})

describe('decodeInvite, bounds', () => {
  it('refuses an oversized payload without decoding it', () => {
    expect(decodeInvite('A'.repeat(5000))).toBeNull()
  })

  it('refuses a guest list longer than any group this app holds', () => {
    const crowd = Array.from({ length: 25 }, (_, index) => [`Friend ${index}`, 600, 0])
    expect(decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c: [12.97, 77.64], w: '2026-08-01T19:00', p: crowd }))).toBeNull()
  })

  it('keeps a long venue name inside its bound instead of failing', () => {
    const decoded = decodeInvite(encodeInvite({ ...plan, venueName: 'Bengaluru '.repeat(20) }))
    // Cut at 80 and trimmed, so a name never ends on the space the cut left.
    expect(decoded?.venueName).toBe('Bengaluru '.repeat(8).trim())
  })

  it.each([
    ['past the end of the palette', FRIEND_COLOURS.length],
    ['negative', -1],
    ['not a whole number', 1.5],
    ['a string', '2'],
  ])('reads a colour index that is %s as no colour, and keeps the invite', (_label, index) => {
    const decoded = decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c: [12.97, 77.64], w: '2026-08-01T19:00', p: [['Karthik', 1440, index]] }))
    expect(decoded?.people[0]).toEqual({ name: 'Karthik', durationSec: 1440, colourIndex: null })
  })

  it.each([
    ['longer than a day of driving', 90000],
    ['negative', -60],
    ['not a number', 'ages'],
  ])('reads a trip that is %s as not measured, and keeps the invite', (_label, seconds) => {
    const decoded = decodeInvite(encodeRaw({ v: 1, n: 'Chisel', c: [12.97, 77.64], w: '2026-08-01T19:00', p: [['Karthik', seconds, 2]] }))
    expect(decoded?.people[0]).toEqual({ name: 'Karthik', durationSec: null, colourIndex: 2 })
  })

  // A name is not markup here, because React renders it as text, but it is also
  // not allowed to be a kilobyte long.
  it('keeps a hostile venue name as text and inside its bound', () => {
    const decoded = decodeInvite(encodeInvite({ ...plan, venueName: '<img src=x onerror=alert(1)>' }))
    expect(decoded?.venueName).toBe('<img src=x onerror=alert(1)>')
  })
})

describe('inviteUrl and readInviteParam', () => {
  it('puts the invite in the hash and reads it back', () => {
    const url = inviteUrl(plan, { origin: 'https://example.com', pathname: '/meetup/' })
    expect(url.startsWith('https://example.com/meetup/#i=')).toBe(true)
    expect(decodeInvite(readInviteParam(new URL(url).hash) ?? '')).toEqual(plan)
  })

  it('reads nothing out of a planner url', () => {
    expect(readInviteParam('')).toBeNull()
    expect(readInviteParam('#')).toBeNull()
    expect(readInviteParam('#v=12.97,77.64,Chisel')).toBeNull()
  })
})

describe('findPerson', () => {
  it('finds the name that was tapped last time, however it was typed', () => {
    expect(findPerson(plan.people, '  aditi ')).toBe(1)
  })

  it('finds nobody when the group has changed', () => {
    expect(findPerson(plan.people, 'Priya')).toBe(-1)
    expect(findPerson(plan.people, '')).toBe(-1)
  })
})

describe('inviteFairness', () => {
  const people = plan.people

  it('describes the spread before anybody has said who they are', () => {
    expect(inviteFairness(people, -1)).toBe('Longest trip 32 min, shortest 18 min.')
  })

  it('names whoever is carrying the longest trip', () => {
    expect(inviteFairness(people, 1)).toBe('Rohan has the longest at 32 min.')
  })

  it('tells you when it is you', () => {
    expect(inviteFairness(people, 2)).toBe('That is the longest trip in the group.')
  })

  // Being told Rohan has the longest trip when yours is exactly as long reads as
  // a let-off, so a tie counts as the longest.
  it('counts a tie as the longest', () => {
    const tied = [{ name: 'Karthik', durationSec: 1920, colourIndex: 2 }, ...people.slice(2)]
    expect(inviteFairness(tied, 0)).toBe('That is the longest trip in the group.')
  })

  // 818 and 847 seconds are two different numbers and one identical figure. A
  // sentence naming Rohan as the longest, printed under two rows both reading
  // 14 min, is a card arguing with itself.
  it('counts a tie at the resolution the card is written at', () => {
    const close = [
      { name: 'Sahana', durationSec: 818, colourIndex: 3 },
      { name: 'Rohan', durationSec: 847, colourIndex: 1 },
      { name: 'Aditi', durationSec: 122, colourIndex: 0 },
    ]
    expect(inviteFairness(close, 0)).toBe('That is the longest trip in the group.')
    expect(inviteFairness(close, 2)).toBe('Rohan has the longest at 14 min.')
  })

  it('does not claim a spread that rounds away', () => {
    const close = [
      { name: 'Sahana', durationSec: 818, colourIndex: 3 },
      { name: 'Rohan', durationSec: 847, colourIndex: 1 },
    ]
    expect(inviteFairness(close, -1)).toBe('The same trip for everyone, 14 min.')
  })

  it('says so when your own trip is the one that failed', () => {
    const partial = [{ name: 'Karthik', durationSec: null, colourIndex: 2 }, ...people.slice(1)]
    expect(inviteFairness(partial, 0)).toBe('This one could not be measured. The longest of the rest is 32 min.')
  })

  it('does not claim a spread when nothing was measured', () => {
    expect(inviteFairness([{ name: 'Karthik', durationSec: null, colourIndex: 2 }], 0)).toBe('No driving times came back for this one.')
  })

  it('handles a group of one', () => {
    expect(inviteFairness([people[0]], -1)).toBe('One trip, 24 min.')
    expect(inviteFairness([people[0]], 0)).toBe('Yours is the only trip on this invite.')
  })
})
