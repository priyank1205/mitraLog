import { useCallback, useEffect, useRef } from 'react'
import L from 'leaflet'
// Leaflet's stylesheet is imported by src/styles.css into the `vendor` layer.
// Importing it here instead would leave it unlayered, where it outranks every
// rule in the design system.
import { POI_RADIUS_M } from './services/api'
import { readableInk } from './services/contrast'
import { escapeHtml, textNode } from './services/escapeHtml'
import { formatMinutes } from './services/format'
import { friendInitials } from './services/friendsStore'
import type { Friend, RouteResult, SuggestedVenue, Venue } from './types'

type Props = {
  friends: Friend[]
  venue: Venue | null
  routes: RouteResult[]
  /** Where pass one says the group's middle is. Drawn as soon as it is known. */
  middle: Venue[]
  suggestions: SuggestedVenue[]
  /** The candidate currently drawn with routes, if any. */
  focusedId: string | null
  picking: boolean
  onMapPick: (point: { lat: number; lng: number }) => void
  onSuggestionPick: (venue: SuggestedVenue) => void
}

const LONG_PRESS_MS = 650

// Friend names are user supplied and this is raw markup handed to Leaflet.
// The ink is chosen per colour rather than fixed: the palette spends its
// lightness range to stay separable for a viewer who cannot tell red from
// green, so no single ink is readable on all ten.
const friendIcon = (friend: Friend, initial: string) => L.divIcon({
  className: 'friend-marker-wrap',
  html: `<span class="friend-marker" style="--marker:${escapeHtml(friend.color)};--marker-ink:${escapeHtml(readableInk(friend.color))}"><i>${escapeHtml(initial)}</i></span>`,
  iconSize: [38, 38], iconAnchor: [19, 19],
})

const routeLabelIcon = (friend: Friend, initial: string) => L.divIcon({
  className: 'route-label-wrap',
  html: `<span class="route-label" style="--marker:${escapeHtml(friend.color)};--marker-ink:${escapeHtml(readableInk(friend.color))}">${escapeHtml(initial)}</span>`,
  iconSize: [22, 22], iconAnchor: [11, 11],
})

const venueIcon = L.divIcon({ className: 'venue-marker-wrap', html: '<span class="venue-marker">⌖</span>', iconSize: [42, 42], iconAnchor: [21, 35] })

// Rank as a number you can read, not as a radius you have to compare. The
// circles this replaces were sized by rank, which drew a 480m disc around a
// venue that occupies a street corner: a claim about area, made by a ranking,
// that was not true of anything on the ground.
// What the chips and the action card sit over, and the least map we are willing
// to fit anything into. On a short phone with the panel half open the band
// between the two is thin, which is the truth: the panel is covering the map.
const TOP_RESERVE = 130
const MIN_BAND = 60

const rankIcon = (rank: number, focused: boolean) => L.divIcon({
  className: 'rank-marker-wrap',
  html: `<span class="rank-marker${focused ? ' is-focused' : ''}">${rank}</span>`,
  iconSize: [34, 34], iconAnchor: [17, 17],
})

export function MapCanvas({ friends, venue, routes, middle, suggestions, focusedId, picking, onMapPick, onSuggestionPick }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layers = useRef<L.LayerGroup | null>(null)
  const timer = useRef<number | null>(null)
  const fitFrame = useRef<number | null>(null)
  const fittedVenueId = useRef<string | null>(null)
  const fittedCandidates = useRef('')

  // Leaflet is imperative and owns its own DOM. Callbacks and mode flags are
  // held in refs so the initialisation effect can depend on nothing: it
  // previously listed onMapPick, so every toggle of the pick-a-home flag tore
  // the map down and rebuilt it, and the marker effect below did not re-run,
  // leaving the rebuilt map with no pins and no routes.
  const onMapPickRef = useRef(onMapPick)
  const onSuggestionPickRef = useRef(onSuggestionPick)
  const pickingRef = useRef(picking)
  useEffect(() => { onMapPickRef.current = onMapPick }, [onMapPick])
  useEffect(() => { onSuggestionPickRef.current = onSuggestionPick }, [onSuggestionPick])
  useEffect(() => { pickingRef.current = picking }, [picking])

  // Framing has to know how much of the map the panel is covering, and that
  // depends on which detent it is resting at: 240px was right for a peek and
  // half a screen short of right for anything else, which is how five ranked
  // candidates arrived underneath the Group and Places buttons.
  //
  // DetentPanel publishes --dock-h, and it moves in response to the same change
  // that brought us here, so the read waits a frame for that to land. The
  // reserve is capped: a panel at full would otherwise leave nothing to fit
  // into.
  const fitTo = useCallback((points: L.LatLngExpression[]) => {
    const instance = map.current
    if (!instance || points.length < 2) return
    if (fitFrame.current) cancelAnimationFrame(fitFrame.current)
    fitFrame.current = requestAnimationFrame(() => {
      fitFrame.current = null
      const dock = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dock-h'))
      const reserved = Number.isFinite(dock) ? Math.round(dock) + 16 : 240
      const bottom = Math.min(reserved, Math.max(0, instance.getSize().y - TOP_RESERVE - MIN_BAND))
      instance.fitBounds(L.latLngBounds(points), { paddingTopLeft: [40, TOP_RESERVE], paddingBottomRight: [40, bottom], maxZoom: 15, animate: true })
    })
  }, [])

  useEffect(() => {
    if (!container.current || map.current) return
    const instance = L.map(container.current, { zoomControl: false, attributionControl: true, preferCanvas: true }).setView([12.97, 77.59], 11)
    map.current = instance
    L.control.zoom({ position: 'bottomright' }).addTo(instance)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>' }).addTo(instance)
    layers.current = L.layerGroup().addTo(instance)

    const cancelPress = () => {
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = null
    }
    // In explicit picking mode a single tap places the pin. Long press is for
    // the ambient case, where the map is also being panned and zoomed.
    instance.on('click', (event: L.LeafletMouseEvent) => {
      if (!pickingRef.current) return
      cancelPress()
      onMapPickRef.current({ lat: event.latlng.lat, lng: event.latlng.lng })
    })
    instance.on('mousedown touchstart', (event) => {
      if (pickingRef.current) return
      cancelPress()
      const point = (event as L.LeafletMouseEvent).latlng
      timer.current = window.setTimeout(() => {
        timer.current = null
        onMapPickRef.current({ lat: point.lat, lng: point.lng })
      }, LONG_PRESS_MS)
    })
    instance.on('mouseup touchend dragstart movestart zoomstart', cancelPress)

    return () => {
      cancelPress()
      if (fitFrame.current) cancelAnimationFrame(fitFrame.current)
      instance.remove()
      map.current = null
      layers.current = null
    }
  }, [])

  useEffect(() => {
    const group = layers.current
    if (!group || !map.current) return
    group.clearLayers()
    const initials = friendInitials(friends)
    // Tooltip content given as a string is assigned to innerHTML by Leaflet.
    // Venue names arrive from a shared link and friend names from the editor, so
    // both go in as a text node instead.
    friends.forEach((friend) => {
      L.marker([friend.home.lat, friend.home.lng], { icon: friendIcon(friend, initials[friend.id] ?? '?'), keyboard: true, title: `${friend.name}'s home` })
        .bindTooltip(textNode(`${friend.name} · ${friend.home.label}`), { direction: 'top', offset: [0, -18] })
        .addTo(group)
    })
    // Where we looked, at the radius we looked in, drawn the moment pass one
    // knows it and left there while the rest runs. This is the app showing its
    // working: the middle is a measured thing, not a mood.
    middle.forEach((zone) => {
      L.circle([zone.lat, zone.lng], {
        radius: POI_RADIUS_M,
        // The dark lime, not the bright one: this ring is drawn on a light map,
        // where #c7e870 at one pixel is not there at all.
        color: '#3e5c1e', weight: 1, dashArray: '3 7',
        fillColor: '#3e5c1e', fillOpacity: 0.05,
        className: 'middle-zone', interactive: false,
      }).addTo(group)
    })
    // A focused candidate is already marked by its rank badge, and two markers
    // on one coordinate is a smudge rather than an emphasis.
    const venueIsCandidate = venue !== null && suggestions.some((suggestion) => suggestion.id === venue.id)
    if (venue && !venueIsCandidate) L.marker([venue.lat, venue.lng], { icon: venueIcon, title: venue.name }).bindTooltip(textNode(venue.name), { direction: 'top', offset: [0, -32] }).addTo(group)
    routes.forEach((result) => {
      const friend = friends.find((item) => item.id === result.friendId)
      if (!friend || !result.geometry) return
      const points = result.geometry.coordinates.map(([lng, lat]) => [lat, lng] as L.LatLngExpression)
      // A dark casing under every route is what lets the palette use its darker
      // half. Friend colours are measured for contrast against night, and
      // without this a line would instead be sitting on whatever the tile
      // happened to be, which is sometimes a pale arterial road.
      L.polyline(points, { color: '#0e140f', weight: 9, opacity: 0.55, className: 'route-casing', interactive: false }).addTo(group)
      L.polyline(points, { color: friend.color, weight: 5, opacity: 0.9, className: 'route-line' }).addTo(group)
      // Colour is never the only channel. Ten hues cannot be made safe for
      // every viewer, so each line is labelled at its midpoint the way a
      // transit map labels its routes.
      const midpoint = points[Math.floor(points.length / 2)]
      if (midpoint) {
        L.marker(midpoint, { icon: routeLabelIcon(friend, initials[friend.id] ?? '?'), interactive: false, keyboard: false })
          .addTo(group)
      }
    })
    suggestions.forEach((suggestion, index) => {
      // The tooltip quotes the worst real trip. It used to quote `score`, which
      // is a ranking quantity: once the ledger tilts it, that number is not
      // anybody's minutes and never was anybody's minutes.
      const worst = Math.max(...suggestion.durationsSec)
      L.marker([suggestion.lat, suggestion.lng], {
        icon: rankIcon(index + 1, suggestion.id === focusedId),
        title: `${suggestion.name}, ranked ${index + 1}`,
        keyboard: true,
        zIndexOffset: suggestion.id === focusedId ? 400 : 0,
      })
        .bindTooltip(textNode(`${index + 1}. ${suggestion.name} · ${formatMinutes(worst)} worst`), { direction: 'top', offset: [0, -14] })
        .on('click', () => onSuggestionPickRef.current(suggestion))
        .addTo(group)
    })
  }, [friends, venue, routes, middle, suggestions, focusedId])

  // Candidates that arrive outside the current viewport are candidates nobody
  // sees. Framed once per set, then left alone, on the same terms as the venue
  // fit below: the app may move the map when the answer changes, never while
  // somebody is reading it.
  useEffect(() => {
    if (!map.current) return
    if (!suggestions.length) { fittedCandidates.current = ''; return }
    const key = suggestions.map((suggestion) => suggestion.id).join(',')
    if (fittedCandidates.current === key) return
    fittedCandidates.current = key
    // The candidates, not the zones they were found in. Framing the zones as
    // well means three 2km discs decide the zoom, and five badges an
    // intersection apart end up stacked on top of each other. The zones are
    // context; the badges are the thing you tap.
    fitTo(suggestions.map((point) => [point.lat, point.lng] as L.LatLngExpression))
  }, [suggestions, fitTo])

  // Frame the decision once per venue, then leave the viewport alone so panning
  // is never fought.
  useEffect(() => {
    if (!map.current || !venue || fittedVenueId.current === venue.id) return
    fittedVenueId.current = venue.id
    const attending = friends.filter((friend) => friend.active)
    fitTo([[venue.lat, venue.lng], ...attending.map((friend) => [friend.home.lat, friend.home.lng] as L.LatLngExpression)])
  }, [venue, friends, fitTo])

  // role, because the label was on a bare div and a bare div has no name to
  // give it to. As a region it is also a landmark, which is the difference
  // between skipping the map and tabbing through every marker on it.
  return <div
    ref={container}
    className={`map-canvas ${picking ? 'is-picking' : ''}`}
    role="region"
    aria-label={picking ? 'Map. Tap it to place the pin.' : 'Map of the group. Press and hold to put the meetup somewhere.'}
  />
}
