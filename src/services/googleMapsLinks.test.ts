import { toGoogleMapsDirUrl, toGoogleMapsSearchUrl } from './googleMapsLinks.js'

const bengaluruHome = { lat: 12.971599, lng: 77.594566 }
const bengaluruVenue = { lat: 12.935192, lng: 77.624481 }

function expectEqual(actual: string | null, expected: string, message: string) {
  if (actual !== expected) throw new Error(`${message}\nExpected: ${expected}\nReceived: ${actual}`)
}

const homeUrl = new URL(toGoogleMapsDirUrl({ origin: bengaluruHome, destination: bengaluruVenue }))
expectEqual(homeUrl.searchParams.get('origin'), '12.971599,77.594566', 'Google Maps origin must use Bengaluru latitude,longitude order.')
expectEqual(homeUrl.searchParams.get('destination'), '12.935192,77.624481', 'Google Maps destination must use Bengaluru latitude,longitude order.')
expectEqual(homeUrl.searchParams.get('travelmode'), 'driving', 'Google Maps directions must use driving mode.')

const currentLocationUrl = new URL(toGoogleMapsDirUrl({ destination: bengaluruVenue }))
if (currentLocationUrl.searchParams.has('origin')) throw new Error('Current-location Google Maps links must omit the origin parameter entirely.')

const venueUrl = new URL(toGoogleMapsSearchUrl(bengaluruVenue))
expectEqual(venueUrl.searchParams.get('query'), '12.935192,77.624481', 'Google Maps venue search must use Bengaluru latitude,longitude order.')

console.log('Google Maps link coordinate-order tests passed.')
