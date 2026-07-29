import { useCallback, useEffect, useMemo, useState } from 'react'
import { createSearchSession, MIN_QUERY_LENGTH, type PlaceSuggestion, type SearchSource } from '../services/placeSearch'
import type { PlaceCandidate } from '../types'

// The typing half of both search boxes.
//
// The venue picker and the friend's home field ran near-identical copies of this
// effect, which is how they ended up with two different debounces and two
// different ideas of what an empty query means. Autocomplete adds a second
// asynchronous step on top — choosing a row now has to fetch its coordinates —
// and that is not a thing to write twice.

export type SearchState = 'idle' | 'loading' | 'empty' | 'error' | 'results'

// Google's autocomplete is a paid endpoint built to be hit while somebody types,
// so it gets a debounce short enough to feel live. The free geocoders are shared
// community servers behind a one-a-second queue, and hitting them every 200ms
// just builds a backlog of answers to queries nobody is typing any more.
const GOOGLE_DEBOUNCE_MS = 200
const OSM_DEBOUNCE_MS = 400

export function usePlaceSearch() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceSuggestion[]>([])
  const [state, setState] = useState<SearchState>('idle')
  const session = useMemo(() => createSearchSession(), [])
  const [source, setSource] = useState<SearchSource>(() => session.source())
  /** The row whose coordinates are being fetched, so it can say it is working. */
  const [resolvingId, setResolvingId] = useState('')
  const [resolveError, setResolveError] = useState('')

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < MIN_QUERY_LENGTH) { setResults([]); setState('idle'); return }
    setState('loading')
    const controller = new AbortController()
    let alive = true
    const timer = window.setTimeout(() => {
      session.suggest(trimmed, controller.signal).then((found) => {
        if (!alive) return
        setSource(found.source)
        setResults(found.suggestions)
        setState(found.suggestions.length ? 'results' : 'empty')
      }).catch((error) => {
        if (!alive || (error instanceof DOMException && error.name === 'AbortError')) return
        setResults([])
        setState('error')
      })
    }, session.source() === 'google' ? GOOGLE_DEBOUNCE_MS : OSM_DEBOUNCE_MS)
    return () => { alive = false; controller.abort(); window.clearTimeout(timer) }
  }, [query, session])

  /**
   * Turns a chosen row into somewhere with coordinates. Resolves to null rather
   * than throwing when the lookup fails, having already put the reason on
   * screen: a caller in an onClick has nowhere useful to catch it.
   */
  const choose = useCallback(async (suggestion: PlaceSuggestion): Promise<PlaceCandidate | null> => {
    setResolveError('')
    if (suggestion.point) {
      return { id: suggestion.id, name: suggestion.name, address: suggestion.address, ...suggestion.point }
    }
    setResolvingId(suggestion.id)
    try {
      return await session.resolve(suggestion)
    } catch {
      setResolveError('Could not look that place up. Try another result, or drop a pin on the map.')
      return null
    } finally {
      setResolvingId('')
    }
  }, [session])

  const reset = useCallback(() => {
    setQuery('')
    setResults([])
    setState('idle')
    setResolvingId('')
    setResolveError('')
    session.reset()
  }, [session])

  /** Extra results merged in by a deeper search, which only the venue picker has. */
  const addResults = useCallback((extra: PlaceSuggestion[]) => {
    if (!extra.length) return
    setResults((current) => [...current, ...extra])
    setState('results')
  }, [])

  return { query, setQuery, results, state, source, resolvingId, resolveError, choose, reset, addResults }
}
