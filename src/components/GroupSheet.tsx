import { useEffect, useRef, useState } from 'react'
import { formatMinutes } from '../services/format'
import { FRIEND_COLOUR_NAMES } from '../config/palette'
import { FRIEND_COLOURS, isBengaluru } from '../services/friendsStore'
import { searchPlaces } from '../services/geocode'
import { describeStanding, offsetFigure, standingOf, type Balance } from '../services/ledger'
import type { Friend, PlaceCandidate } from '../types'
import { Sheet } from './Sheet'
import { Button } from './ui/Button'

export type FriendDraft = Omit<Friend, 'id'> & { id?: string }

type Props = {
  friends: Friend[]
  balances: Record<string, Balance>
  hasHistory: boolean
  /** Who in this list is still the shipped sample, so it can say so. */
  sampleIds: string[]
  draft: FriendDraft | null
  importError: string
  onDraftChange: (draft: FriendDraft | null) => void
  onEdit: (friend?: Friend) => void
  onSave: (draft: FriendDraft) => void
  onDelete: (id: string) => void
  onRemoveSample: () => void
  onRestoreSample: () => void
  onPickOnMap: () => void
  onExport: () => void
  onImport: (event: React.ChangeEvent<HTMLInputElement>) => void
  onClose: () => void
}

type SearchState = 'idle' | 'loading' | 'empty' | 'error' | 'results'

const hasHome = (draft: FriendDraft) => Boolean(draft.home.label)

// One sheet for the group: who is in it, what the meetups have cost each of
// them, and a copy of the list.
//
// These were two sheets, one of them two taps deep behind a gear glyph while the
// ledger sat on a top level button. Both describe the same object, and reading a
// balance without seeing whose it is was the sharp edge of splitting them.
export function GroupSheet({
  friends, balances, hasHistory, sampleIds, draft, importError,
  onDraftChange, onEdit, onSave, onDelete, onRemoveSample, onRestoreSample, onPickOnMap, onExport, onImport, onClose,
}: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceCandidate[]>([])
  const [state, setState] = useState<SearchState>('idle')
  const [changingHome, setChangingHome] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    if (!query.trim()) { setResults([]); setState('idle'); return }
    setState('loading')
    const timer = window.setTimeout(() => {
      searchPlaces(query).then((places) => {
        if (!alive) return
        setResults(places)
        setState(places.length ? 'results' : 'empty')
      }).catch(() => { if (alive) { setResults([]); setState('error') } })
    }, 400)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [query])

  if (!draft) {
    const sample = new Set(sampleIds)
    const allSample = friends.length > 0 && sampleIds.length === friends.length
    // Whoever has been driving furthest is the answer to the question this
    // section asks, so they go at the top. The same names in friend-list order
    // under that heading would not be an answer at all, just a list.
    const rank = (id: string) => balances[id]?.meetups ? balances[id].balanceSec : Number.NEGATIVE_INFINITY
    const byTurn = [...friends].sort((a, b) => rank(a.id) === rank(b.id) ? 0 : rank(b.id) - rank(a.id))

    return <Sheet
      title="Group"
      intro="Everyone who might come, and how far the meetups so far have taken each of them."
      onClose={onClose}
      className="group-sheet"
    >
      {friends.length ? <>
        <div className="friend-list">
          {friends.map((friend) => <button key={friend.id} onClick={() => onEdit(friend)}>
            <span style={{ background: friend.color }} />
            <b>{friend.name}</b>
            <em>{friend.home.label}</em>
            {sample.has(friend.id) && <i className="sample-tag">Sample</i>}
          </button>)}
        </div>
        {/* The app opens on people who do not exist. Wherever they are still on
            screen they are marked, and the way out of them is next to the mark
            rather than somewhere in settings. */}
        {!!sampleIds.length && <p className="field-hint sample-hint">
          {allSample
            ? `All ${sampleIds.length} of these are made up, so a device that has never been used still has something to show.`
            : `${sampleIds.length} of these are still the made up sample.`}
          {' '}Removing them takes anything logged against them with it.
        </p>}
        <div className="sheet-actions">
          <Button variant="primary" onClick={() => onEdit()}>Add friend</Button>
          {!!sampleIds.length && <Button onClick={onRemoveSample}>{allSample ? 'Clear the sample and start my own' : 'Remove the sample people'}</Button>}
        </div>
      </> : <div className="empty-sheet-state">
        <b>Nobody here yet</b>
        <p>
          Add the people who might come. Each one needs a name and a home, because a home is what
          every drive is measured from, and both stay on this device.
        </p>
        <div className="sheet-actions">
          <Button variant="primary" onClick={() => onEdit()}>Add the first person</Button>
          <Button onClick={onRestoreSample}>Bring the sample group back</Button>
        </div>
      </div>}

      {!!friends.length && <div className="sheet-section">
        <h3>Whose turn it is</h3>
        <p>
          Driving time from logged meetups, measured against the people who were actually there.
          Whoever is at the top has been going furthest, so the next place should sit near them.
        </p>
        {hasHistory ? byTurn.map((friend) => {
          const balance = balances[friend.id]
          const standing = standingOf(balance)
          const figure = offsetFigure(balance)
          return <div className="turn-row" key={friend.id}>
            <span style={{ background: friend.color }} />
            <b>{friend.name}</b>
            {/* The figure is the headline and the sentence is what it means.
                A bare "9 min" read identically whether somebody was nine
                minutes over or nine minutes under, which is the one thing this
                section exists to tell them apart. */}
            <strong className={standing === 'due' ? 'is-due' : ''} aria-hidden="true">
              {figure ? `${figure} min` : standing === 'absent' ? 'Not been yet' : 'Level'}
            </strong>
            <span className="visually-hidden">, {describeStanding(balance)}</span>
            {balance && <em>{formatMinutes(balance.travelledSec)} across {balance.meetups} meetup{balance.meetups === 1 ? '' : 's'}</em>}
          </div>
        }) : <p className="empty-sheet">Nothing logged yet. Pick a venue, then say you went, and this fills in.</p>}
      </div>}

      <div className="sheet-section">
        <h3>Moving this list</h3>
        <p>Friends live on this device only. Export writes a file you can carry to another browser.</p>
        <div className="sheet-actions">
          {/* Import is the way in on an empty device, so it stays available.
              Export of nothing is a file nobody wants. */}
          <Button onClick={onExport} disabled={!friends.length}>Export friends</Button>
          <Button onClick={() => importInput.current?.click()}>Import friends</Button>
        </div>
        {importError && <p className="field-error">{importError}</p>}
        {/* Driven by the button above it, so it is out of the tab order: a
            1px input nobody can see is not a place to leave somebody's focus. */}
        <input ref={importInput} className="visually-hidden" tabIndex={-1} type="file" accept="application/json" onChange={onImport} />
      </div>
    </Sheet>
  }

  const name = draft.name.trim()
  const duplicateName = friends.some((friend) => friend.id !== draft.id && friend.name.trim().toLowerCase() === name.toLowerCase() && name !== '')
  const canSave = Boolean(name) && hasHome(draft) && !duplicateName
  const showSearch = changingHome || !hasHome(draft)

  const chooseHome = (place: PlaceCandidate) => {
    onDraftChange({ ...draft, home: { lat: place.lat, lng: place.lng, label: place.address } })
    setQuery(''); setResults([]); setState('idle'); setChangingHome(false)
  }

  return <Sheet title={draft.id ? `Edit ${draft.name || 'friend'}` : 'Add friend'} onClose={onClose} className="group-sheet">
    <div className="sheet-form">
      <label>Name
        <input value={draft.name} autoFocus={!draft.id} onChange={(event) => onDraftChange({ ...draft, name: event.target.value })} />
      </label>
      {duplicateName && <p className="field-error">Someone is already called {name}.</p>}

      <fieldset>
        <legend>Home</legend>
        {!showSearch ? <div className="home-preview">
          <b>{draft.home.label}</b>
          <span>{draft.home.lat.toFixed(5)}, {draft.home.lng.toFixed(5)}</span>
          {!isBengaluru(draft.home) && <em>Outside the Bengaluru area. You can still save this location.</em>}
          <Button variant="link" onClick={() => setChangingHome(true)}>Change home</Button>
        </div> : <>
          <input className="home-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search an address or area" aria-label="Search for a home address" />
          {state === 'loading' && <p className="search-note">Searching Bengaluru</p>}
          {state === 'empty' && <p className="search-note">Nothing found. Drop a pin on the map instead.</p>}
          {state === 'error' && <p className="field-error">Search is unavailable. Drop a pin on the map instead.</p>}
          {state === 'results' && <div className="search-results">
            {results.map((place) => <button key={place.id} type="button" onClick={() => chooseHome(place)}>
              <b>{place.name}</b><span>{place.address}</span>
            </button>)}
          </div>}
          <Button onClick={onPickOnMap}>Drop a pin on the map</Button>
          {changingHome && <Button variant="link" onClick={() => { setChangingHome(false); setQuery('') }}>Keep the current home</Button>}
        </>}
      </fieldset>

      <fieldset>
        <legend>Route colour</legend>
        {/* Named, selected state carried by aria-pressed rather than by a
            border, and the person holding a colour said in the name rather than
            only in a title. Ten buttons whose entire content is a background is
            ten buttons with nothing to read. */}
        <div className="colour-palette">
          {FRIEND_COLOURS.map((colour, index) => {
            const takenBy = friends.find((friend) => friend.id !== draft.id && friend.color === colour)
            const name = FRIEND_COLOUR_NAMES[index] ?? colour
            return <button
              key={colour}
              type="button"
              disabled={Boolean(takenBy)}
              className={draft.color === colour ? 'selected' : ''}
              style={{ background: colour }}
              onClick={() => onDraftChange({ ...draft, color: colour })}
              aria-pressed={draft.color === colour}
              aria-label={takenBy ? `${name}, taken by ${takenBy.name}` : name}
              title={takenBy ? `Taken by ${takenBy.name}` : name}
            />
          })}
        </div>
        <p className="field-hint">Dimmed colours belong to someone else.</p>
      </fieldset>

      <div className="form-actions">
        <Button variant="primary" disabled={!canSave} onClick={() => onSave(draft)}>Save friend</Button>
        <Button onClick={() => onDraftChange(null)}>Back</Button>
        {draft.id && !confirmingDelete && <Button variant="danger" onClick={() => setConfirmingDelete(true)}>Delete</Button>}
      </div>
      {confirmingDelete && draft.id && <div className="confirm-row">
        <span>Delete {draft.name} and their cached routes?</span>
        <Button variant="danger" onClick={() => onDelete(draft.id!)}>Delete</Button>
        <Button onClick={() => setConfirmingDelete(false)}>Keep</Button>
      </div>}
    </div>
  </Sheet>
}
