import { describe, expect, it } from 'vitest'
import { toGoogleMapsDirUrl, toGoogleMapsSearchUrl } from './googleMapsLinks'

const bengaluruHome = { lat: 12.971599, lng: 77.594566 }
const bengaluruVenue = { lat: 12.935192, lng: 77.624481 }

// Google Maps is a plain link handoff only. Coordinate order is the thing worth
// pinning: lat,lng reversed still produces a valid looking link that navigates
// somewhere in the Arabian Sea.
describe('toGoogleMapsDirUrl', () => {
  it('writes origin and destination as latitude,longitude', () => {
    const url = new URL(toGoogleMapsDirUrl({ origin: bengaluruHome, destination: bengaluruVenue }))
    expect(url.searchParams.get('origin')).toBe('12.971599,77.594566')
    expect(url.searchParams.get('destination')).toBe('12.935192,77.624481')
    expect(url.searchParams.get('travelmode')).toBe('driving')
  })

  it('omits origin entirely for a from-here link', () => {
    const url = new URL(toGoogleMapsDirUrl({ destination: bengaluruVenue }))
    expect(url.searchParams.has('origin')).toBe(false)
  })
})

describe('toGoogleMapsSearchUrl', () => {
  it('writes the query as latitude,longitude', () => {
    const url = new URL(toGoogleMapsSearchUrl(bengaluruVenue))
    expect(url.searchParams.get('query')).toBe('12.935192,77.624481')
  })
})
