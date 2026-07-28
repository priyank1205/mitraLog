// A meetup gets a time.
//
// The time never touches the routing. OSRM's demo server serves free flow only,
// so a 7pm estimate and a 7am one are the same number, and inventing a rush hour
// multiplier would be fabricated data. What the time changes is the message you
// send and the record you keep, which is reason enough to ask for it once.
//
// Everything here is wall clock: the format a `datetime-local` input reads and
// writes, with no zone and no offset. Storing an instant instead would mean a
// plan made for Saturday evening in Bengaluru reads as Saturday afternoon to a
// browser that thinks it is somewhere else, and the group is in one city.

/** `YYYY-MM-DDTHH:mm`, local wall clock. What `datetime-local` hands us. */
export type LocalDateTime = string

// Seconds are optional because some browsers include them once a step is set,
// and a value that round trips through the input must round trip through here.
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/

const SATURDAY = 6

/** The hour the coming Saturday defaults to. Evening, because this is a weekend app. */
export const EVENING_HOUR = 19

// Written out rather than taken from Intl. The interface is English throughout,
// these are two short lists, and the alternative varies its output by ICU build
// and by platform, which is not a thing to discover from a screenshot.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const pad = (value: number) => String(value).padStart(2, '0')

export function toLocalDateTime(date: Date): LocalDateTime {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// Returns null rather than an Invalid Date, so a caller cannot accidentally
// format one. The value arrives from the URL hash as well as from the input, and
// a hash is untrusted.
export function parseLocalDateTime(value: string): Date | null {
  const match = PATTERN.exec(value.trim())
  if (!match) return null
  const [, year, month, day, hour, minute] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute))
  // The Date constructor rolls 31 February forward into March rather than
  // failing, and hour 25 into the next day. Formatting it back is the only
  // check that catches both.
  return toLocalDateTime(date) === `${year}-${month}-${day}T${hour}:${minute}` ? date : null
}

export const isLocalDateTime = (value: string) => parseLocalDateTime(value) !== null

// The coming Saturday at seven. Saturday before seven means tonight; Saturday
// after it means the next one, because a default already in the past is a
// default nobody wants.
export function comingSaturdayEvening(now: Date): LocalDateTime {
  const evening = new Date(now.getFullYear(), now.getMonth(), now.getDate(), EVENING_HOUR, 0, 0, 0)
  const daysAhead = (SATURDAY - now.getDay() + 7) % 7
  const missedTonight = daysAhead === 0 && now.getTime() >= evening.getTime()
  evening.setDate(evening.getDate() + (missedTonight ? 7 : daysAhead))
  return toLocalDateTime(evening)
}

// 12 hour, because that is how a time gets said out loud here. Midnight is
// 12:00 am and noon is 12:00 pm, which is the case a modulo gets wrong.
function clockTime(date: Date) {
  const hour = date.getHours()
  return `${hour % 12 === 0 ? 12 : hour % 12}:${pad(date.getMinutes())} ${hour < 12 ? 'am' : 'pm'}`
}

/** "Saturday 1 August at 7:00 pm". For the share message, where it is read once and aloud. */
export function formatWhen(value: string): string {
  const date = parseLocalDateTime(value)
  if (!date) return ''
  return `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} at ${clockTime(date)}`
}

/** "Sat 1 Aug, 7:00 pm". For the plan bar, which is one line over a map. */
export function formatWhenShort(value: string): string {
  const date = parseLocalDateTime(value)
  if (!date) return 'No time set'
  return `${DAYS[date.getDay()].slice(0, 3)} ${date.getDate()} ${MONTHS[date.getMonth()].slice(0, 3)}, ${clockTime(date)}`
}
