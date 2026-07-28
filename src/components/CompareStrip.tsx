import { formatMinutes } from '../services/format'
import type { SuggestedVenue } from '../types'

export type ComparePerson = { id: string; name: string; colour: string }

type Props = {
  candidates: SuggestedVenue[]
  /**
   * In the order the durations were measured in. Every row of every candidate is
   * read positionally, so this list is the one the matrix was asked for, not
   * whoever happens to be switched on now.
   */
  people: ComparePerson[]
  focusedId: string | null
  onFocus: (candidate: SuggestedVenue) => void
}

// The comparison the app already had and was throwing away.
//
// Every candidate came back from a single table request carrying every person's
// time to it. The old interface showed five names and one number each, and then
// deleted the other four the moment you tapped one, so the question people
// actually have ("who does this one punish?") could not be asked at all. The
// data was already in memory. This costs no further network, and switching
// between two candidates costs only the drawn line, which the cache keeps
// forever.
export function CompareStrip({ candidates, people, focusedId, onFocus }: Props) {
  return <div className="compare">
    <table className="compare-table">
      <caption className="visually-hidden">Driving time for each person to each of the places found near the middle. Pick one to see it on the map.</caption>
      <thead>
        <tr>
          <th scope="col" className="compare-corner"><span className="visually-hidden">Who</span></th>
          {candidates.map((candidate, index) => {
            const focused = candidate.id === focusedId
            const worst = formatMinutes(Math.max(...candidate.durationsSec))
            return <th scope="col" key={candidate.id} className={focused ? 'is-focused' : ''}>
              {/* Named rather than left to the browser to assemble: read out of
                  the contents this is "1APPU Gym Factory14 min worst", which is
                  the rank running into the name. */}
              <button
                type="button"
                onClick={() => onFocus(candidate)}
                aria-pressed={focused}
                aria-label={`Ranked ${index + 1}, ${candidate.name}, ${worst} worst trip`}
              >
                <span className="compare-rank">{index + 1}</span>
                <b>{candidate.name}</b>
                <em>{worst} worst</em>
                {candidate.source === 'saved' && <i className="saved-flag">Saved</i>}
              </button>
            </th>
          })}
        </tr>
      </thead>
      <tbody>
        {people.map((person, row) => <tr key={person.id}>
          <th scope="row" className="compare-person">
            <span className="compare-who">
              <i style={{ background: person.colour }} />
              <span>{person.name}</span>
            </span>
          </th>
          {candidates.map((candidate) => {
            const seconds = candidate.durationsSec[row]
            // The worst trip is what the ranking is made of, so it is marked in
            // every column rather than only the one being looked at. Marked in
            // text as well as in weight: a bold cell says nothing to a screen
            // reader.
            //
            // Decided in whole minutes, which is the resolution the table is
            // written at. Comparing raw seconds put 847 and 818 in one column,
            // printed both as "14 min", and then marked one of them as the
            // longest: a table contradicting itself in the only two cells a
            // reader would compare.
            const worst = Math.round(seconds / 60) === Math.round(Math.max(...candidate.durationsSec) / 60)
            const classes = [candidate.id === focusedId ? 'is-focused' : '', worst ? 'is-worst' : ''].filter(Boolean).join(' ')
            return <td key={candidate.id} className={classes}>
              {formatMinutes(seconds)}
              {worst && <span className="visually-hidden">, the longest trip to here</span>}
            </td>
          })}
        </tr>)}
      </tbody>
    </table>
  </div>
}
