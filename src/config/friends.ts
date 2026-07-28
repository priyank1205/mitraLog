import type { Friend, Venue } from '../types'
import { FRIEND_COLOURS } from './palette'

// These locations are deliberately kept in one checked-in file so the group can
// replace them with their own agreed home pins before publishing the site.
// Colours are taken from the shared palette by index so the friend editor can
// show an existing friend's colour as selected.
export const friends: Friend[] = [
  { id: 'aditi', name: 'Aditi', color: FRIEND_COLOURS[0], home: { lat: 12.9719, lng: 77.6412, label: 'Indiranagar' }, active: true },
  { id: 'rohan', name: 'Rohan', color: FRIEND_COLOURS[1], home: { lat: 13.0345, lng: 77.5971, label: 'Hebbal' }, active: true },
  { id: 'karthik', name: 'Karthik', color: FRIEND_COLOURS[2], home: { lat: 12.9121, lng: 77.6446, label: 'HSR Layout' }, active: true },
  { id: 'sahana', name: 'Sahana', color: FRIEND_COLOURS[3], home: { lat: 12.9388, lng: 77.6964, label: 'Marathahalli' }, active: true },
  { id: 'priyank', name: 'Priyank', color: FRIEND_COLOURS[4], home: { lat: 12.9972, lng: 77.5703, label: 'Malleshwaram' }, active: true },
]

// Starting points only. The group builds the real list themselves through the
// save-a-place flow, which is where coverage for anything OSM does not index
// actually comes from.
export const savedVenues: Venue[] = [
  { id: 'cubbon', name: 'Cubbon Park', lat: 12.9763, lng: 77.5929, kind: 'park', saved: true },
  { id: 'church-street', name: 'Church Street', lat: 12.9754, lng: 77.6051, kind: 'restaurant', saved: true },
]
