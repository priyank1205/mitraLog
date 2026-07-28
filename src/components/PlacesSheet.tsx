import { useState } from 'react'
import type { Venue, VenueKind } from '../types'
import { Sheet } from './Sheet'
import { Button } from './ui/Button'

const KIND_LABELS: Record<VenueKind, string> = {
  home: 'Home', sports: 'Sports', restaurant: 'Restaurant', cafe: 'Cafe', park: 'Park', other: 'Other',
}

const CHOICES: VenueKind[] = ['sports', 'restaurant', 'cafe', 'park', 'other']

type Props = {
  places: Venue[]
  /** The venue being saved, if the sheet was opened to save one. */
  saveTarget: Venue | null
  onSave: (place: Venue) => void
  onCancelSave: () => void
  onRemove: (id: string) => void
  onChoose: (place: Venue) => void
  onClose: () => void
}

// Saving a place and looking at saved places were two sheets describing one
// object, which is why saving used to drop you back on the map with no sight of
// the list you had just added to.
export function PlacesSheet({ places, saveTarget, onSave, onCancelSave, onRemove, onChoose, onClose }: Props) {
  if (saveTarget) return <SavePlaceForm key={saveTarget.id} venue={saveTarget} onSave={onSave} onCancel={onCancelSave} onClose={onClose} />

  return <Sheet
    title="Places"
    intro="OpenStreetMap does not list most Bengaluru businesses or apartment complexes, and no free search can invent them. Places you save here are your own coverage, and they show up in suggestions for their activity."
    onClose={onClose}
  >
    {!places.length && <p className="empty-sheet">Nothing saved yet. Pick a venue, then use Save place.</p>}
    <div className="place-list">
      {places.map((place) => <div className="place-row" key={place.id}>
        <button className="place-pick" onClick={() => onChoose(place)}>
          <b>{place.name}</b>
          <em>{KIND_LABELS[place.kind]}</em>
        </button>
        <Button variant="link" className="danger-text" onClick={() => onRemove(place.id)} aria-label={`Remove ${place.name}`}>Remove</Button>
      </div>)}
    </div>
  </Sheet>
}

type FormProps = {
  venue: Venue
  onSave: (place: Venue) => void
  onCancel: () => void
  onClose: () => void
}

// Split out and keyed by venue so the name and kind start clean each time,
// rather than carrying the last place's answers into the next one.
function SavePlaceForm({ venue, onSave, onCancel, onClose }: FormProps) {
  const [name, setName] = useState(venue.name === 'Dropped pin' ? '' : venue.name)
  const [kind, setKind] = useState<VenueKind>(venue.kind === 'home' ? 'other' : venue.kind)
  const trimmed = name.trim()

  return <Sheet
    title="Save this place"
    intro="Saved places are offered as suggestions for their activity, and stay on this device."
    onClose={onClose}
  >
    <div className="sheet-form">
      <label>Name
        <input value={name} autoFocus onChange={(event) => setName(event.target.value)} placeholder="What does the group call it?" />
      </label>
      <fieldset>
        <legend>Good for</legend>
        {/* Chosen state in aria-pressed as well as in the fill. A class called
            selected is a colour, and a colour is not something the control
            reports about itself. */}
        <div className="kind-choices">
          {CHOICES.map((choice) => <button
            key={choice}
            type="button"
            className={kind === choice ? 'selected' : ''}
            aria-pressed={kind === choice}
            onClick={() => setKind(choice)}
          >{KIND_LABELS[choice]}</button>)}
        </div>
      </fieldset>
      <div className="home-preview">
        <span>{venue.lat.toFixed(5)}, {venue.lng.toFixed(5)}</span>
      </div>
      <div className="form-actions">
        <Button
          variant="primary"
          disabled={!trimmed}
          onClick={() => onSave({ id: `saved-${crypto.randomUUID()}`, name: trimmed, lat: venue.lat, lng: venue.lng, kind, saved: true })}
        >Save place</Button>
        {/* Cancelling drops the save and shows the list, rather than closing the
            sheet outright: you came here to look at saved places either way. */}
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  </Sheet>
}
