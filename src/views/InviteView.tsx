import { useState } from 'react'
import { Button } from '../components/ui/Button'
import { Metric } from '../components/ui/Metric'
import { FRIEND_COLOURS } from '../config/palette'
import { formatMinutes } from '../services/format'
import { toGoogleMapsDirUrl } from '../services/googleMapsLinks'
import { findPerson, inviteFairness, type Invite } from '../services/invite'
import { loadMe, saveMe } from '../services/meStore'
import { formatWhen } from '../services/when'

type Props = {
  /** Null when the link could not be read. */
  invite: Invite | null
  onOpenPlanner: () => void
}

// The other half of the product, and the half four people out of five will only
// ever see. It opens from a group chat and has to be understood in about three
// seconds, so it holds when, where, your trip, one sentence about whether that
// is fair, and a way to drive there. Nothing else.
//
// There is no map on it, and that is the point rather than an omission. Tiles
// are a network request, and the one property worth protecting here is that the
// invite renders instantly on a phone in a basement with no signal. Everything
// on this screen was measured before the link was made.
export function InviteView({ invite, onOpenPlanner }: Props) {
  const [me, setMe] = useState(loadMe)

  const pick = (name: string) => { setMe(name); saveMe(name) }

  if (!invite) return <main className="invite">
    <article className="invite-card" data-surface="paper">
      <h1>This invite link is damaged</h1>
      <p className="invite-fair">
        The link carries the whole plan, so there is nothing here to repair it
        from. Ask whoever sent it for a fresh one.
      </p>
      <Button variant="primary" onClick={onOpenPlanner}>Open the planner</Button>
    </article>
  </main>

  const meIndex = findPerson(invite.people, me)
  const mine = invite.people[meIndex]

  return <main className="invite">
    <article className="invite-card" data-surface="paper">
      <header className="invite-head">
        <p className="invite-label">Meeting at</p>
        <h1>{invite.venueName}</h1>
        <p className="invite-when">{formatWhen(invite.when)}</p>
      </header>

      {/* Live, because the figure and the sentence are what change when somebody
          taps their name, and the tap is at the bottom of the card.

          The hero slot is for a figure. A route that failed on the organiser's
          side has no figure, and setting "Not measured" at 48px makes the
          loudest thing on the card a non-answer that the sentence underneath
          already gives in full. */}
      <div className="invite-trip" aria-live="polite">
        {mine && mine.durationSec !== null && <Metric label="Your trip" value={formatMinutes(mine.durationSec)} hero />}
        <p className="invite-fair">{inviteFairness(invite.people, meIndex)}</p>
      </div>

      {/* No origin, so the maps app starts from wherever the person actually is.
          The organiser measured from home; the recipient is opening this on a
          Saturday and may be anywhere. */}
      <a className="btn btn-primary invite-go" href={toGoogleMapsDirUrl({ destination: invite.venue })} target="_blank" rel="noopener noreferrer">
        Directions
      </a>

      <section className="invite-people" aria-labelledby="invite-who">
        {/* One tap, kept, and it is the entire setup for everybody who never
            organises anything: the next invite from this group opens with the
            right row already marked. */}
        <h2 className="invite-label" id="invite-who">{mine ? 'Everyone' : 'Which one are you?'}</h2>
        <ul>
          {invite.people.map((person, index) => {
            const trip = person.durationSec === null ? 'Not measured' : formatMinutes(person.durationSec)
            return <li key={`${person.name}-${index}`}>
              {/* Named rather than left to the browser to assemble, which reads
                  the contents as "Aditi9 min". aria-pressed carries the You. */}
              <button
                type="button"
                onClick={() => pick(person.name)}
                aria-pressed={index === meIndex}
                aria-label={`${person.name}, ${trip.toLowerCase()}`}
                className={index === meIndex ? 'is-me' : ''}
              >
                <i style={{ background: person.colourIndex === null ? 'var(--line-strong)' : FRIEND_COLOURS[person.colourIndex] }} />
                <b>{person.name}</b>
                {index === meIndex && <em>You</em>}
                <strong>{trip}</strong>
              </button>
            </li>
          })}
        </ul>
      </section>

      <footer className="invite-foot">
        {/* An invite carries times, not the settings that produced them, and
            widening the codec to say which router ran would break every link
            already sent. What is true of both is said instead: these are a
            snapshot taken when the plan was made, and the day itself gets a
            vote. */}
        <p>
          Driving times were measured one by one when this plan was made. Traffic
          on the day can still differ from what was predicted for it.
        </p>
        <Button variant="link" onClick={onOpenPlanner}>Plan your own meetup</Button>
      </footer>
    </article>
  </main>
}
