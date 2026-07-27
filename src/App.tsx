import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { savedVenues } from './config/friends'
import { MapCanvas } from './MapCanvas'
import { clearRoutesFromOrigin, clearRoutingCache, routingCacheSize } from './services/cache'
import { findPois, matrix, rankCandidates, route } from './services/api'
import { formatBytes, formatCoordinate, formatKm, formatMinutes } from './services/format'
import { isBengaluru, FRIEND_COLOURS, loadFriends, saveFriends } from './services/friendsStore'
import { searchPlaces } from './services/geocode'
import { toGoogleMapsDirUrl, toGoogleMapsSearchUrl } from './services/googleMapsLinks'
import { requestQueue } from './services/requestQueue'
import type { Activity, Friend, Meetup, Objective, PlaceCandidate, RouteResult, SuggestedVenue, Venue } from './types'
import './styles.css'

const HISTORY_KEY = 'weekend-meetup-history'
type SearchState = 'idle' | 'loading' | 'empty' | 'error' | 'results'
type FriendDraft = Omit<Friend, 'id'> & { id?: string }

const makeVenue = (point: { lat: number; lng: number }): Venue => ({ id: `pin-${formatCoordinate(point.lat)}-${formatCoordinate(point.lng)}`, name: 'Dropped pin', ...point, kind: 'other', saved: false })
const placeVenue = (place: PlaceCandidate): Venue => ({ id: place.id, name: place.name, lat: place.lat, lng: place.lng, kind: 'other', saved: false })
const blankFriend = (): FriendDraft => ({ name: '', color: FRIEND_COLOURS[0], home: { lat: 0, lng: 0, label: '' }, active: true })

function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as Meetup[] } catch { return [] as Meetup[] }
}

function candidateGrid(active: Friend[]): Venue[] {
  const latitudes = active.map((friend) => friend.home.lat)
  const longitudes = active.map((friend) => friend.home.lng)
  const minLat = Math.max(12.83, Math.min(...latitudes) - 0.015)
  const maxLat = Math.min(13.14, Math.max(...latitudes) + 0.015)
  const minLng = Math.max(77.46, Math.min(...longitudes) - 0.015)
  const maxLng = Math.min(77.78, Math.max(...longitudes) + 0.015)
  return Array.from({ length: 36 }, (_, index) => {
    const row = Math.floor(index / 6)
    const column = index % 6
    return { id: `grid-${row}-${column}`, name: `Fair zone ${index + 1}`, lat: minLat + (maxLat - minLat) * row / 5, lng: minLng + (maxLng - minLng) * column / 5, kind: 'other' as const, saved: false }
  })
}

export default function App() {
  const [friends, setFriends] = useState<Friend[]>(loadFriends)
  const [mode, setMode] = useState<'plan' | 'suggest'>('plan')
  const [venue, setVenue] = useState<Venue | null>(null)
  const [routes, setRoutes] = useState<RouteResult[]>([])
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<PlaceCandidate[]>([])
  const [searchState, setSearchState] = useState<SearchState>('idle')
  const [queueDepth, setQueueDepth] = useState(0)
  const [objective, setObjective] = useState<Objective>('fairest')
  const [activity, setActivity] = useState<Activity>('sports')
  const [suggestions, setSuggestions] = useState<SuggestedVenue[]>([])
  const [suggestionError, setSuggestionError] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const [history, setHistory] = useState<Meetup[]>(getHistory)
  const [showLedger, setShowLedger] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showFriends, setShowFriends] = useState(false)
  const [draft, setDraft] = useState<FriendDraft | null>(null)
  const [friendQuery, setFriendQuery] = useState('')
  const [friendResults, setFriendResults] = useState<PlaceCandidate[]>([])
  const [friendSearchState, setFriendSearchState] = useState<SearchState>('idle')
  const [friendError, setFriendError] = useState('')
  const [pickingFriendHome, setPickingFriendHome] = useState(false)
  const [cacheBytes, setCacheBytes] = useState(0)
  const [navigationOrigin, setNavigationOrigin] = useState<'home' | 'current'>('home')
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const importInput = useRef<HTMLInputElement>(null)

  const active = useMemo(() => friends.filter((friend) => friend.active), [friends])
  const results = useMemo(() => routes.filter((route) => active.some((friend) => friend.id === route.friendId)).sort((a, b) => (b.durationSec ?? -1) - (a.durationSec ?? -1)), [routes, active])
  const validTimes = results.flatMap((result) => result.durationSec === undefined ? [] : [result.durationSec])
  const longest = validTimes.length ? Math.max(...validTimes) : undefined
  const shortest = validTimes.length ? Math.min(...validTimes) : undefined
  const spread = longest !== undefined && shortest !== undefined ? longest - shortest : undefined
  const debts = useMemo(() => {
    const totals = Object.fromEntries(friends.map((friend) => [friend.id, 0])) as Record<string, number>
    history.forEach((meetup) => Object.entries(meetup.durationsSec).forEach(([friendId, seconds]) => { totals[friendId] = (totals[friendId] ?? 0) + seconds }))
    const mean = friends.length ? Object.values(totals).reduce((sum, value) => sum + value, 0) / friends.length : 0
    return Object.fromEntries(Object.entries(totals).map(([id, value]) => [id, value - mean]))
  }, [friends, history])
  const travelTotals = useMemo(() => {
    const totals = Object.fromEntries(friends.map((friend) => [friend.id, 0])) as Record<string, number>
    history.forEach((meetup) => Object.entries(meetup.durationsSec).forEach(([friendId, seconds]) => { totals[friendId] = (totals[friendId] ?? 0) + seconds }))
    return totals
  }, [friends, history])

  const refreshCacheSize = useCallback(() => setCacheBytes(routingCacheSize()), [])

  useEffect(() => requestQueue.onDepth(setQueueDepth), [])
  useEffect(() => { saveFriends(friends); refreshCacheSize() }, [friends, refreshCacheSize])
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])
  useEffect(() => { if (showSettings || showFriends) refreshCacheSize() }, [showSettings, showFriends, refreshCacheSize])

  useEffect(() => {
    const data = new URLSearchParams()
    if (venue) data.set('v', `${formatCoordinate(venue.lat)},${formatCoordinate(venue.lng)},${encodeURIComponent(venue.name)}`)
    data.set('a', active.map((friend) => friend.id).join(','))
    window.history.replaceState(null, '', `${window.location.pathname}${data.toString() ? `#${data}` : ''}`)
  }, [venue, active])

  useEffect(() => {
    if (!venue || !active.length) { setRoutes([]); return }
    let alive = true
    const requests = active.map((friend) => ({ friend, request: route(friend.home, venue) }))
    setRoutes(active.map((friend) => ({ friendId: friend.id, status: 'pending' })))
    requests.forEach(({ friend, request }) => {
      request.promise.then((result) => {
        if (alive) setRoutes((current) => current.map((item) => item.friendId === friend.id ? { friendId: friend.id, status: 'ok', ...result } : item))
      }).catch((error: unknown) => {
        if (!alive || (error instanceof DOMException && error.name === 'AbortError')) return
        setRoutes((current) => current.map((item) => item.friendId === friend.id ? { friendId: friend.id, status: 'failed', error: 'Route unavailable' } : item))
      })
    })
    return () => { alive = false; requests.forEach(({ request }) => request.cancel()) }
  }, [venue, active])

  useEffect(() => {
    let alive = true
    if (!query.trim()) { setSearchResults([]); setSearchState('idle'); return }
    setSearchState('loading')
    const timer = window.setTimeout(() => {
      searchPlaces(query).then((places) => {
        if (!alive) return
        setSearchResults(places); setSearchState(places.length ? 'results' : 'empty')
      }).catch(() => { if (alive) { setSearchResults([]); setSearchState('error') } })
    }, 400)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [query])

  useEffect(() => {
    let alive = true
    if (!draft || !friendQuery.trim()) { setFriendResults([]); setFriendSearchState('idle'); return }
    setFriendSearchState('loading')
    const timer = window.setTimeout(() => {
      searchPlaces(friendQuery).then((places) => {
        if (!alive) return
        setFriendResults(places); setFriendSearchState(places.length ? 'results' : 'empty')
      }).catch(() => { if (alive) { setFriendResults([]); setFriendSearchState('error') } })
    }, 400)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [draft, friendQuery])

  const chooseVenue = useCallback((next: Venue) => {
    setVenue(next); setMode('plan'); setSuggestions([]); setSearchResults([]); setQuery('')
  }, [])

  const onMapPick = useCallback((point: { lat: number; lng: number }) => {
    if (pickingFriendHome) {
      setDraft((current) => current ? { ...current, home: { ...point, label: 'Dropped pin' } } : current)
      setPickingFriendHome(false)
      return
    }
    chooseVenue(makeVenue(point))
  }, [chooseVenue, pickingFriendHome])

  const toggleFriend = (id: string) => setFriends((current) => current.map((friend) => friend.id === id ? { ...friend, active: !friend.active } : friend))
  const selectHome = (friend: Friend) => {
    setFriends((current) => current.map((item) => item.id === friend.id ? { ...item, active: true } : item))
    chooseVenue({ id: `home-${friend.id}`, name: `${friend.name}'s home`, ...friend.home, kind: 'home', saved: true })
  }
  const retry = (id: string) => {
    if (!venue) return
    const friend = friends.find((item) => item.id === id)
    if (!friend) return
    setRoutes((current) => current.map((item) => item.friendId === id ? { friendId: id, status: 'pending' } : item))
    route(friend.home, venue).promise.then((result) => setRoutes((current) => current.map((item) => item.friendId === id ? { friendId: id, status: 'ok', ...result } : item))).catch(() => setRoutes((current) => current.map((item) => item.friendId === id ? { friendId: id, status: 'failed', error: 'Route unavailable' } : item)))
  }

  const suggest = async () => {
    if (active.length < 2) { setSuggestionError('Pick at least two attendees to compare a fair venue.'); return }
    setSuggesting(true); setSuggestionError(''); setSuggestions([])
    try {
      const grid = candidateGrid(active)
      const firstPass = await matrix(active.map((friend) => friend.home), grid)
      const fairZones = rankCandidates(grid, firstPass, objective, debts, active.map((friend) => friend.id)).slice(0, 3)
      const pois = (await Promise.all(fairZones.map((zone) => findPois(zone, activity).catch(() => [])))).flat()
      const unique = [...new Map([...pois, ...savedVenues].map((candidate) => [candidate.id, candidate])).values()]
      if (!unique.length) throw new Error('No matching venues found near the fair zone')
      const venueTimes = await matrix(active.map((friend) => friend.home), unique)
      const ranked = rankCandidates(unique, venueTimes, objective, debts, active.map((friend) => friend.id)).slice(0, 5).map((candidate) => ({ ...candidate, source: 'poi' as const }))
      if (!ranked.length) throw new Error('No listed venue has a reachable driving route')
      setSuggestions(ranked)
    } catch (error) {
      setSuggestionError(error instanceof Error ? error.message : 'Suggestions are unavailable right now')
    } finally { setSuggesting(false) }
  }

  const logMeetup = () => {
    if (!venue || !validTimes.length) return
    const durationsSec = Object.fromEntries(results.flatMap((result) => result.durationSec === undefined ? [] : [[result.friendId, result.durationSec]]))
    const entry: Meetup = { id: crypto.randomUUID(), dateISO: new Date().toISOString(), venueId: venue.id, attendeeIds: active.map((friend) => friend.id), durationsSec }
    const next = [...history, entry]; setHistory(next); localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  }

  const copyNavLinks = async () => {
    if (!venue) return
    const navLines = results.map((result) => {
      const friend = friends.find((item) => item.id === result.friendId)!
      const url = toGoogleMapsDirUrl({ destination: venue, origin: navigationOrigin === 'home' ? friend.home : undefined })
      return `${friend.name} (${formatMinutes(result.durationSec)}) -> ${url}`
    })
    const message = [`Meeting at ${venue.name}`, `${venue.lat},${venue.lng}`, '', ...navLines, '', `Live map: ${window.location.href}`].join('\n')
    try { await navigator.clipboard.writeText(message); setCopyStatus('copied') } catch { setCopyStatus('failed') }
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopyStatus('idle'), 2000)
  }

  const openFriendEditor = (friend?: Friend) => {
    setFriendError(''); setFriendQuery(''); setFriendResults([]); setPickingFriendHome(false)
    setDraft(friend ? structuredClone(friend) : blankFriend())
  }
  const chooseFriendPlace = (place: PlaceCandidate) => {
    setDraft((current) => current ? { ...current, home: { lat: place.lat, lng: place.lng, label: place.address } } : current)
    setFriendQuery(''); setFriendResults([]); setFriendSearchState('idle')
  }
  const chooseFriendColour = (colour: string) => {
    if (!draft) return
    if (friends.some((friend) => friend.id !== draft.id && friend.color === colour)) {
      setFriendError('That colour is already assigned to another friend. Choose a different route colour.')
      return
    }
    setFriendError(''); setDraft({ ...draft, color: colour })
  }
  const saveFriend = () => {
    if (!draft) return
    const name = draft.name.trim()
    if (!name) { setFriendError('A name is required.'); return }
    if (!draft.home.label) { setFriendError('Choose a home location before saving.'); return }
    if (friends.some((friend) => friend.id !== draft.id && friend.name.trim().toLowerCase() === name.toLowerCase())) { setFriendError('Friend names must be unique.'); return }
    if (friends.some((friend) => friend.id !== draft.id && friend.color === draft.color)) { setFriendError('That colour is already assigned to another friend. Choose a different route colour.'); return }
    const existing = draft.id ? friends.find((friend) => friend.id === draft.id) : undefined
    if (existing && (existing.home.lat !== draft.home.lat || existing.home.lng !== draft.home.lng)) clearRoutesFromOrigin(existing.home)
    const next: Friend = { id: draft.id ?? crypto.randomUUID(), name, color: draft.color, home: draft.home, active: draft.active }
    setFriends((current) => existing ? current.map((friend) => friend.id === next.id ? next : friend) : [...current, next])
    setDraft(null); setFriendError(''); refreshCacheSize()
  }
  const deleteFriend = () => {
    if (!draft?.id) return
    if (!window.confirm(`Delete ${draft.name}? This also removes them from meetup history display.`)) return
    clearRoutesFromOrigin(draft.home)
    setFriends((current) => current.filter((friend) => friend.id !== draft.id))
    setDraft(null); refreshCacheSize()
  }
  const exportFriends = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(friends, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'weekend-meetup-friends.json'; anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  const importFriends = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const imported = JSON.parse(await file.text()) as Friend[]
      const names = new Set<string>(); const colours = new Set<string>()
      if (!Array.isArray(imported)) throw new Error()
      for (const friend of imported) {
        const name = friend.name?.trim().toLowerCase()
        if (!friend.id || !name || !friend.home?.label || !Number.isFinite(friend.home.lat) || !Number.isFinite(friend.home.lng) || names.has(name) || colours.has(friend.color)) throw new Error()
        names.add(name); colours.add(friend.color)
      }
      setFriends(imported); setFriendError(''); refreshCacheSize()
    } catch { setFriendError('That file is not a valid, unique friend list.') }
    event.target.value = ''
  }
  const cacheLabel = formatBytes(cacheBytes)
  const metricsHidden = mode === 'suggest'

  return <main>
    <MapCanvas friends={friends} venue={venue} routes={routes} suggestions={suggestions} onMapPick={onMapPick} onSuggestionPick={chooseVenue} />
    <header className="topbar">
      <div className="chips" aria-label="Attendees">{friends.map((friend) => <button key={friend.id} className={`chip ${friend.active ? 'is-active' : ''}`} style={{ '--friend': friend.color } as React.CSSProperties} onClick={() => toggleFriend(friend.id)} aria-pressed={friend.active} title={`${friend.name}, ${friend.active ? 'coming' : 'not coming'}`}><span>{friend.name.slice(0, 1)}</span><b>{friend.name}</b></button>)}</div>
      <div className="mode-toggle" aria-label="Mode"><button className={mode === 'plan' ? 'selected' : ''} onClick={() => { setMode('plan'); setSuggestions([]) }}>Plan</button><button className={mode === 'suggest' ? 'selected' : ''} onClick={() => setMode('suggest')}>Suggest</button></div>
    </header>

    <section className="action-card">
      {mode === 'plan' ? <>
        <form onSubmit={(event) => event.preventDefault()} className="search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search for a venue" aria-label="Search for a venue" /><button type="submit">Search</button></form>
        <div className="quick-picks"><span>Meet at</span>{friends.map((friend) => <button key={friend.id} onClick={() => selectHome(friend)}>{friend.name}'s home</button>)}{savedVenues.map((item) => <button key={item.id} onClick={() => chooseVenue(item)}>{item.name}</button>)}</div>
        {searchState === 'loading' && <p className="search-note">Searching Bengaluru...</p>}
        {searchState === 'empty' && <p className="search-note">No results for that search.</p>}
        {searchState === 'error' && <p className="inline-error">Search is unavailable. Try again or drop a pin on the map.</p>}
        {searchState === 'results' && <div className="search-results">{searchResults.map((result) => <button key={result.id} onClick={() => chooseVenue(placeVenue(result))}><b>{result.name}</b><span>{result.address}</span></button>)}</div>}
      </> : <>
        <div className="suggest-controls"><label>Activity<select value={activity} onChange={(event) => setActivity(event.target.value as Activity)}><option value="sports">Sports</option><option value="food">Food and drinks</option></select></label><label>Balance<select value={objective} onChange={(event) => setObjective(event.target.value as Objective)}><option value="fairest">Shortest worst trip</option><option value="total">Lowest total time</option><option value="ledger">Repay travel debt</option></select></label><button className="suggest-button" onClick={suggest} disabled={suggesting}>{suggesting ? 'Finding fair venues' : 'Find fair venues'}</button></div>
        {suggestionError && <p className="inline-error">{suggestionError}</p>}
        {!!suggestions.length && <div className="suggestion-list">{suggestions.map((item, index) => <button key={item.id} onClick={() => chooseVenue(item)}><b>#{index + 1} {item.name}</b><span>Longest {formatMinutes(Math.max(...item.durationsSec))}</span></button>)}</div>}
      </>}
    </section>

    <section className="results-panel" aria-live="polite">
      <div className="metric-row"><div><span>Longest</span><strong>{metricsHidden ? 'Planning' : formatMinutes(longest)}</strong></div><div><span>Spread</span><strong>{metricsHidden ? 'Planning' : formatMinutes(spread)}</strong></div><div><span>Total</span><strong>{metricsHidden ? 'Planning' : validTimes.length ? formatMinutes(validTimes.reduce((sum, time) => sum + time, 0)) : 'Unavailable'}</strong></div></div>
      <div className="results-toolbar">{venue && <div className="venue-title"><b>{venue.name}</b><a href={toGoogleMapsSearchUrl(venue)} target="_blank" rel="noopener noreferrer">Open in Google Maps</a></div>}<div className="origin-toggle" aria-label="Navigation starting point"><button className={navigationOrigin === 'home' ? 'selected' : ''} onClick={() => setNavigationOrigin('home')} aria-pressed={navigationOrigin === 'home'}>From home</button><button className={navigationOrigin === 'current' ? 'selected' : ''} onClick={() => setNavigationOrigin('current')} aria-pressed={navigationOrigin === 'current'}>From where I am</button></div></div>
      <p className="traffic-note">Free-flow estimates without live traffic.</p>
      {!venue ? <div className="empty-state"><b>Pick where you are meeting</b><span>Search above, choose a home, or press and hold on the map.</span></div> : <div className="route-results">{results.map((result, index) => {
        const friend = friends.find((item) => item.id === result.friendId)!
        const navUrl = toGoogleMapsDirUrl({ destination: venue, origin: navigationOrigin === 'home' ? friend.home : undefined })
        return <div key={result.friendId} className={`route-result ${index === 0 && result.status === 'ok' ? 'longest' : ''}`} style={{ '--friend': friend.color } as React.CSSProperties}><span className="result-dot" /><b>{friend.name}</b><div className="route-detail">{result.status === 'pending' ? <em>Loading route</em> : result.status === 'failed' ? <button onClick={() => retry(result.friendId)}>Route unavailable - Retry</button> : <><strong>{formatMinutes(result.durationSec)}</strong><span>{formatKm(result.distanceM)}</span></>}</div><a className="route-nav-link" href={navUrl} target="_blank" rel="noopener noreferrer">Navigate</a>{result.status === 'ok' && <i style={{ width: `${Math.max(18, (result.durationSec! / (longest ?? result.durationSec!)) * 100)}%` }} />}</div>
      })}</div>}
    </section>

    <div className="floating-actions"><button onClick={() => setShowLedger(true)}>Ledger</button><button onClick={() => { refreshCacheSize(); setShowSettings(true) }} aria-label="Settings">⚙</button></div>
    {queueDepth > 0 && <div className="queue-indicator">Updating routes - {queueDepth} queued</div>}
    {pickingFriendHome && <div className="pin-picker-note">Press and hold on the map to set this home pin.</div>}
    {venue && validTimes.length === active.length && <div className="meetup-actions"><button className="log-button" onClick={logMeetup}>Log this meetup</button><button className="copy-nav-button" onClick={copyNavLinks}>{copyStatus === 'copied' ? 'Copied' : copyStatus === 'failed' ? 'Copy failed' : 'Copy nav links'}</button></div>}

    {showLedger && <div className="sheet-backdrop" onMouseDown={() => setShowLedger(false)}><section className="sheet" onMouseDown={(event) => event.stopPropagation()}><button className="close" onClick={() => setShowLedger(false)}>Close</button><h2>Travel ledger</h2><p>Travel minutes from logged meetups. Positive debt means the group should favour this person next.</p>{friends.map((friend) => <div className="ledger-row" key={friend.id}><span style={{ background: friend.color }} /><b>{friend.name}</b><strong>{formatMinutes(travelTotals[friend.id])}</strong><em>{debts[friend.id] > 0 ? '+' : ''}{formatMinutes(Math.abs(debts[friend.id]))} debt</em></div>)}{!history.length && <p className="empty-sheet">No meetups logged yet.</p>}</section></div>}
    {showSettings && <div className="sheet-backdrop" onMouseDown={() => setShowSettings(false)}><section className="sheet settings" onMouseDown={(event) => event.stopPropagation()}><button className="close" onClick={() => setShowSettings(false)}>Close</button><h2>Settings</h2><p>Routing uses OSRM. Maps © OpenStreetMap contributors. Personal, non-commercial use only.</p><p>Route cache: {cacheLabel}</p><div className="settings-actions"><button onClick={() => { setShowSettings(false); setShowFriends(true); openFriendEditor() }}>Manage friends</button><button onClick={exportFriends}>Export friends</button><button onClick={() => importInput.current?.click()}>Import friends</button><button className="danger" onClick={() => { clearRoutingCache(); refreshCacheSize() }}>Clear cached routes</button></div><input ref={importInput} className="visually-hidden" type="file" accept="application/json" onChange={importFriends} /></section></div>}
    {showFriends && <div className="sheet-backdrop" onMouseDown={() => { setShowFriends(false); setDraft(null); setPickingFriendHome(false) }}><section className="sheet friend-sheet" onMouseDown={(event) => event.stopPropagation()}><button className="close" onClick={() => { setShowFriends(false); setDraft(null); setPickingFriendHome(false) }}>Close</button><h2>Friends</h2><p>Each person needs a unique route colour and a home location.</p>{!draft ? <><div className="friend-list">{friends.map((friend) => <button key={friend.id} onClick={() => openFriendEditor(friend)}><span style={{ background: friend.color }} /><b>{friend.name}</b><em>{friend.home.label}</em></button>)}</div><button className="primary-action" onClick={() => openFriendEditor()}>Add friend</button></> : <div className="friend-form"><label>Name<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label><fieldset><legend>Route colour</legend><div className="colour-palette">{FRIEND_COLOURS.map((colour) => <button key={colour} type="button" className={draft.color === colour ? 'selected' : ''} style={{ background: colour }} onClick={() => chooseFriendColour(colour)} aria-label={`Choose ${colour}`} />)}</div></fieldset><label>Find home address<input value={friendQuery} onChange={(event) => setFriendQuery(event.target.value)} placeholder="Search an address" /></label>{friendSearchState === 'loading' && <p className="search-note">Searching...</p>}{friendSearchState === 'empty' && <p className="search-note">No results for that search.</p>}{friendSearchState === 'error' && <p className="inline-error">Search is unavailable. Try again or drop a pin.</p>}{friendSearchState === 'results' && <div className="search-results">{friendResults.map((place) => <button key={place.id} onClick={() => chooseFriendPlace(place)}><b>{place.name}</b><span>{place.address}</span></button>)}</div>}<button type="button" className="secondary-action" onClick={() => setPickingFriendHome(true)}>Drop home pin on map</button>{draft.home.label && <div className="home-preview"><b>{draft.home.label}</b><span>{draft.home.lat}, {draft.home.lng}</span>{!isBengaluru(draft.home) && <em>Outside the Bengaluru area. You can still save this location.</em>}</div>}{friendError && <p className="inline-error">{friendError}</p>}<div className="form-actions"><button className="primary-action" onClick={saveFriend}>Save friend</button><button className="secondary-action" onClick={() => { setDraft(null); setPickingFriendHome(false) }}>Back</button>{draft.id && <button className="danger" onClick={deleteFriend}>Delete friend</button>}</div></div>}</section></div>}
  </main>
}
