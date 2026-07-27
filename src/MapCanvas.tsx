import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Friend, RouteResult, SuggestedVenue, Venue } from './types'

type Props = {
  friends: Friend[]
  venue: Venue | null
  routes: RouteResult[]
  suggestions: SuggestedVenue[]
  onMapPick: (point: { lat: number; lng: number }) => void
  onSuggestionPick: (venue: SuggestedVenue) => void
}

const friendIcon = (friend: Friend) => L.divIcon({
  className: 'friend-marker-wrap',
  html: `<span class="friend-marker" style="--marker:${friend.color}">${friend.name.slice(0, 1)}</span>`,
  iconSize: [38, 38], iconAnchor: [19, 19],
})

const venueIcon = L.divIcon({ className: 'venue-marker-wrap', html: '<span class="venue-marker">⌖</span>', iconSize: [42, 42], iconAnchor: [21, 35] })

export function MapCanvas({ friends, venue, routes, suggestions, onMapPick, onSuggestionPick }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layers = useRef<L.LayerGroup | null>(null)
  const timer = useRef<number | null>(null)
  const picked = useRef(false)

  useEffect(() => {
    if (!container.current || map.current) return
    map.current = L.map(container.current, { zoomControl: false, attributionControl: true, preferCanvas: true }).setView([12.97, 77.59], 11)
    L.control.zoom({ position: 'bottomright' }).addTo(map.current)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>' }).addTo(map.current)
    layers.current = L.layerGroup().addTo(map.current)
    map.current.on('mousedown touchstart', (event) => {
      picked.current = false
      timer.current = window.setTimeout(() => {
        picked.current = true
        const point = (event as L.LeafletMouseEvent).latlng
        onMapPick({ lat: point.lat, lng: point.lng })
      }, 650)
    })
    map.current.on('mouseup touchend dragstart', () => {
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = null
    })
    return () => { map.current?.remove(); map.current = null }
  }, [onMapPick])

  useEffect(() => {
    if (!layers.current || !map.current) return
    layers.current.clearLayers()
    friends.forEach((friend) => {
      L.marker([friend.home.lat, friend.home.lng], { icon: friendIcon(friend), keyboard: true, title: `${friend.name}'s home` })
        .bindTooltip(`${friend.name} · ${friend.home.label}`, { direction: 'top', offset: [0, -18] })
        .addTo(layers.current!)
    })
    if (venue) L.marker([venue.lat, venue.lng], { icon: venueIcon, title: venue.name }).bindTooltip(venue.name, { direction: 'top', offset: [0, -32] }).addTo(layers.current)
    routes.forEach((route) => {
      const friend = friends.find((item) => item.id === route.friendId)
      if (!friend || !route.geometry) return
      const points = route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as L.LatLngExpression)
      L.polyline(points, { color: friend.color, weight: 5, opacity: 0.88, className: 'route-line' }).addTo(layers.current!)
    })
    suggestions.forEach((suggestion, index) => {
      const radius = Math.max(130, 480 - index * 55)
      const circle = L.circle([suggestion.lat, suggestion.lng], { radius, color: '#d9efaf', weight: 1, fillColor: '#b7dc65', fillOpacity: 0.13, interactive: true })
      circle.bindTooltip(`#${index + 1} · ${Math.round(suggestion.score / 60)} min`, { direction: 'top' })
      circle.on('click', () => onSuggestionPick(suggestion))
      circle.addTo(layers.current!)
    })
  }, [friends, venue, routes, suggestions, onSuggestionPick])

  return <div ref={container} className="map-canvas" aria-label="Weekend meetup map. Press and hold to set a venue." />
}
