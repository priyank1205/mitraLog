import type { Friend, Venue } from '../types'

// These locations are deliberately kept in one checked-in file so the group can
// replace them with their own agreed home pins before publishing the site.
export const friends: Friend[] = [
  { id: 'aditi', name: 'Aditi', color: '#f05c83', home: { lat: 12.9719, lng: 77.6412, label: 'Indiranagar' }, active: true },
  { id: 'rohan', name: 'Rohan', color: '#e99533', home: { lat: 13.0345, lng: 77.5971, label: 'Hebbal' }, active: true },
  { id: 'karthik', name: 'Karthik', color: '#8f69dc', home: { lat: 12.9121, lng: 77.6446, label: 'HSR Layout' }, active: true },
  { id: 'sahana', name: 'Sahana', color: '#20a592', home: { lat: 12.9388, lng: 77.6964, label: 'Marathahalli' }, active: true },
  { id: 'priyank', name: 'Priyank', color: '#397bd6', home: { lat: 12.9972, lng: 77.5703, label: 'Malleshwaram' }, active: true },
]

export const savedVenues: Venue[] = [
  { id: 'cubbon', name: 'Cubbon Park', lat: 12.9763, lng: 77.5929, kind: 'other', saved: true },
  { id: 'church-street', name: 'Church Street', lat: 12.9754, lng: 77.6051, kind: 'restaurant', saved: true },
]
