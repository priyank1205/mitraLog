import { FRIEND_COLOURS } from '../config/palette'
import type { LatLng } from '../types'
import { toLatLng } from './coords'
import { formatMinutes } from './format'
import { isLocalDateTime, type LocalDateTime } from './when'

// The invite carries the computed answer, not the group.
//
// The old shared link carried a venue and a list of friend ids, which meant the
// person who opened it looked up those ids in *their* localStorage, found the
// five fictional seed friends, and read travel times measured from the wrong
// homes. The one artifact the whole group touches was the one nobody designed.
//
// What goes in the link is what the organiser measured: where, when, and each
// person's name, minutes and colour. Three things follow from that.
//
//   No home coordinates in the group chat. Sharing a plan stops meaning sharing
//   five addresses.
//
//   Zero network on open. No OSRM call, no queue wait, no failure mode. The
//   invite renders instantly and works on a phone with no signal, which matters
//   more than anything else about it.
//
//   Honest by construction. Every number in here was measured by the organiser
//   against a real route. Nothing is estimated on the recipient's side.
//
// The wire form is a tuple per person rather than an object, because this ends
// up in a group chat as a URL and every key name would be paid for five times
// over: about 330 characters for five people.

export type InvitePerson = {
  name: string
  /** Measured driving seconds, or null when that one route could not be measured. */
  durationSec: number | null
  /** Index into FRIEND_COLOURS, or null when the link named one we do not have. */
  colourIndex: number | null
}

export type Invite = {
  venueName: string
  venue: LatLng
  when: LocalDateTime
  people: InvitePerson[]
}

/** The hash parameter. The URL means one thing now, and this is it. */
export const INVITE_PARAM = 'i'

const VERSION = 1

// Bounds, all of them. This arrives from a URL, so every string has a length and
// every number has a range, and the encoded payload is refused on size before a
// byte of it is decoded.
const MAX_ENCODED_CHARS = 4096
const MAX_PEOPLE = 24
const MAX_NAME_CHARS = 40
const MAX_VENUE_NAME_CHARS = 80
// A full day of driving. Long enough that no honest trip is refused, short
// enough that a hand edited link cannot claim a fortnight.
const MAX_TRIP_SEC = 86400

// Five decimals is about a metre, which is finer than any venue this app deals
// in and shorter than the seventeen digits a double stringifies to.
const COORD_DP = 5

const clip = (value: string, max: number) => value.trim().slice(0, max).trim()

const round = (value: number) => Number(value.toFixed(COORD_DP))

type WirePerson = [name: string, durationSec: number | null, colourIndex: number]
type Wire = { v: number; n: string; c: [number, number]; w: string; p: WirePerson[] }

// Base64url rather than base64: a link goes through group chats, which linkify
// on their own rules, and `+` and `/` and `=` are exactly the characters that
// get mangled or truncated on the way.
//
// The UTF-8 step is not decoration. btoa throws on any code point above 255, so
// a group with a name written in Kannada would fail to produce a link at all.
function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=')
  const binary = atob(base64)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  // Fatal, so a payload that is valid base64 but not valid UTF-8 fails here
  // rather than arriving as replacement characters in somebody's name.
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export function encodeInvite(invite: Invite): string {
  const wire: Wire = {
    v: VERSION,
    n: clip(invite.venueName, MAX_VENUE_NAME_CHARS),
    c: [round(invite.venue.lat), round(invite.venue.lng)],
    w: invite.when,
    // Bounded on the way out as well as on the way in, so that anything this
    // app produces survives its own decoder unchanged.
    p: invite.people.slice(0, MAX_PEOPLE).map((person) => [
      clip(person.name, MAX_NAME_CHARS),
      person.durationSec !== null && Number.isFinite(person.durationSec) && person.durationSec >= 0 && person.durationSec <= MAX_TRIP_SEC
        ? Math.round(person.durationSec)
        : null,
      person.colourIndex !== null && Number.isInteger(person.colourIndex) && person.colourIndex >= 0 && person.colourIndex < FRIEND_COLOURS.length
        ? person.colourIndex
        : -1,
    ]),
  }
  return toBase64Url(JSON.stringify(wire))
}

// A person who cannot be read fails the whole invite rather than being dropped
// from it. Silently shortening the guest list is the worse failure: the one
// person it drops may well be the one holding the phone, and they would conclude
// they were not invited.
function readPerson(entry: unknown): InvitePerson | null {
  if (!Array.isArray(entry)) return null
  const [rawName, rawDuration, rawColour] = entry as unknown[]
  const name = typeof rawName === 'string' ? clip(rawName, MAX_NAME_CHARS) : ''
  if (!name) return null
  // Out of range reads as "not measured" rather than failing the invite. The
  // channel already exists, because a route can genuinely fail on the
  // organiser's side, and where and when are worth more than one person's
  // minutes.
  const durationSec = typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= MAX_TRIP_SEC
    ? Math.round(rawDuration)
    : null
  const colourIndex = typeof rawColour === 'number' && Number.isInteger(rawColour) && rawColour >= 0 && rawColour < FRIEND_COLOURS.length
    ? rawColour
    : null
  return { name, durationSec, colourIndex }
}

/**
 * Untrusted input from a URL. Returns null for anything that is not an invite
 * this version wrote, so the view can state that the link is damaged instead of
 * rendering half a plan or throwing.
 */
export function decodeInvite(encoded: string): Invite | null {
  try {
    if (!encoded || encoded.length > MAX_ENCODED_CHARS) return null
    // Checked before atob, which is lenient about characters we never emit.
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null

    const parsed = JSON.parse(fromBase64Url(encoded)) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const wire = parsed as Record<string, unknown>
    if (wire.v !== VERSION) return null

    // Through the same validator as every other coordinate crossing a network
    // or storage boundary, so a link claiming latitude 900 fails here.
    const venue = Array.isArray(wire.c) && wire.c.length === 2 ? toLatLng({ lat: wire.c[0], lng: wire.c[1] }) : null
    if (!venue) return null

    // The invite is a time and a place. A link whose time cannot be read is not
    // one to render optimistically: a meetup that half the group turns up to at
    // the wrong hour is worse than one nobody could open.
    if (typeof wire.w !== 'string' || !isLocalDateTime(wire.w)) return null

    const venueName = typeof wire.n === 'string' ? clip(wire.n, MAX_VENUE_NAME_CHARS) : ''
    if (!venueName) return null

    if (!Array.isArray(wire.p) || !wire.p.length || wire.p.length > MAX_PEOPLE) return null
    const people: InvitePerson[] = []
    for (const entry of wire.p) {
      const person = readPerson(entry)
      if (!person) return null
      people.push(person)
    }

    return { venueName, venue, when: wire.w, people }
  } catch {
    // Bad base64, bad UTF-8 and bad JSON all land here, and all of them mean
    // the same thing to the person holding the link.
    return null
  }
}

/** Pure so it can be tested without a location. Callers pass `window.location`. */
export function inviteUrl(invite: Invite, base: { origin: string; pathname: string }): string {
  return `${base.origin}${base.pathname}#${INVITE_PARAM}=${encodeInvite(invite)}`
}

export function readInviteParam(hash: string): string | null {
  const raw = hash.replace(/^#/, '')
  if (!raw) return null
  const value = new URLSearchParams(raw).get(INVITE_PARAM)?.trim()
  return value || null
}

/**
 * Which row is the person holding the phone, by the name they tapped last time.
 * Matched on the name because names are the only identity an invite carries, and
 * that is deliberate: ids would tie the link back to one organiser's device.
 */
export function findPerson(people: InvitePerson[], name: string): number {
  const target = name.trim().toLowerCase()
  if (!target) return -1
  return people.findIndex((person) => person.name.trim().toLowerCase() === target)
}

/**
 * The one sentence the invite makes about fairness. Before anybody has said who
 * they are it describes the spread; afterwards it answers the only question the
 * recipient actually has, which is whether they are the one being punished.
 */
export function inviteFairness(people: InvitePerson[], meIndex: number): string {
  // Compared in whole minutes, which is the resolution the card is written at.
  // In seconds, 818 and 847 are two different numbers; on screen they are both
  // "14 min", and a sentence naming one of them as the longest contradicts the
  // two identical figures sitting under it.
  const timed = people.flatMap((person) => person.durationSec === null ? [] : [{ name: person.name, sec: person.durationSec, min: Math.round(person.durationSec / 60) }])
  if (!timed.length) return 'No driving times came back for this one.'

  // Named by seconds, since two people can share a minute and only one of them
  // actually has the longer drive. Compared by minutes, below.
  const worst = timed.reduce((longest, person) => person.sec > longest.sec ? person : longest)
  const quickest = timed.reduce((shortest, person) => person.sec < shortest.sec ? person : shortest)
  const me = people[meIndex]

  if (!me) {
    if (timed.length === 1) return `One trip, ${formatMinutes(worst.sec)}.`
    if (worst.min === quickest.min) return `The same trip for everyone, ${formatMinutes(worst.sec)}.`
    return `Longest trip ${formatMinutes(worst.sec)}, shortest ${formatMinutes(quickest.sec)}.`
  }
  if (me.durationSec === null) return `This one could not be measured. The longest of the rest is ${formatMinutes(worst.sec)}.`
  if (timed.length === 1) return 'Yours is the only trip on this invite.'
  // Ties count as the longest. Telling somebody that Rohan has the longest trip
  // when theirs reads as exactly as long is a sentence that lets them off.
  if (Math.round(me.durationSec / 60) === worst.min) return 'That is the longest trip in the group.'
  return `${worst.name} has the longest at ${formatMinutes(worst.sec)}.`
}
