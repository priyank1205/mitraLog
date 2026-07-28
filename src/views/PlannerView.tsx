import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AboutSheet } from '../components/AboutSheet'
import { CompareStrip } from '../components/CompareStrip'
import { DetentPanel } from '../components/DetentPanel'
import { GroupSheet, type FriendDraft } from '../components/GroupSheet'
import { PlacesSheet } from '../components/PlacesSheet'
import { ProgressStages } from '../components/ProgressStages'
import { VenuePicker } from '../components/VenuePicker'
import { WhenField } from '../components/WhenField'
import { Button } from '../components/ui/Button'
import { Chip } from '../components/ui/Chip'
import { Metric } from '../components/ui/Metric'
import { MapCanvas } from '../MapCanvas'
import { FRIEND_COLOURS } from '../config/palette'
import { clearRoutesFromOrigin, clearRoutingCache, purgeElapsedTrafficCache, purgeLegacyMatrixCache, routingCacheSize } from '../services/cache'
import { route } from '../services/api'
import { departureFor } from '../services/departure'
import { hasTrafficRouting } from '../services/routesKey'
import { onTrafficStatus } from '../services/trafficStatus'
import { formatCoordinate, formatKm, formatMinutes } from '../services/format'
import { friendInitials, loadFriends, nextFreeColour, sampleFriendIds, sampleFriends, saveFriends } from '../services/friendsStore'
import { findLogged, forgetFriends, loadHistory, saveHistory } from '../services/historyStore'
import { inviteUrl, type InvitePerson } from '../services/invite'
import { computeBalances, describeStanding, mostOwed, offsetFigure, owedSeconds } from '../services/ledger'
import { isOnline, onOnlineChange } from '../services/online'
import { loadSavedPlaces, saveSavedPlaces } from '../services/placesStore'
import { toGoogleMapsDirUrl, toGoogleMapsSearchUrl } from '../services/googleMapsLinks'
import { requestQueue } from '../services/requestQueue'
import { resetLocalData } from '../services/reset'
import { loadSession, saveSession } from '../services/sessionStore'
import { shareMessage } from '../services/shareMessage'
import { rankingNote, suggestVenues, type SuggestPhase } from '../services/suggest'
import { comingSaturdayEvening, formatWhen, formatWhenShort } from '../services/when'
import type { Activity, Friend, Meetup, RouteResult, SuggestedVenue, Venue } from '../types'

// Sheets name objects, not features. Six of them mapped to the code's shape
// rather than the group's: Friends and Places sat two taps deep behind a gear
// while the ledger, which is a property of the group, had its own top level
// button.
type SheetName = 'group' | 'places' | 'about'

// The map takes a pin for two different reasons and they cannot both be live at
// once. This used to be a boolean covering only the friend home case, while
// setting a venue was an undiscoverable long press with nothing to announce it.
type PinTarget = 'friend' | 'venue'

const ACTIVITY_LABELS: Array<{ value: Activity; label: string }> = [
  { value: 'sports', label: 'Sports' },
  { value: 'food', label: 'Food and drinks' },
  { value: 'outdoors', label: 'Parks and outdoors' },
]

const makeVenue = (point: { lat: number; lng: number }): Venue => ({ id: `pin-${formatCoordinate(point.lat)}-${formatCoordinate(point.lng)}`, name: 'Dropped pin', ...point, kind: 'other', saved: false })

export function PlannerView() {
  // The plan comes back from storage rather than from the URL. The address bar
  // now carries the invite and nothing else, which is the only way it can mean
  // one thing.
  const [boot] = useState(() => loadSession())
  const [friends, setFriends] = useState<Friend[]>(loadFriends)
  const [savedPlaces, setSavedPlaces] = useState<Venue[]>(loadSavedPlaces)
  const [mode, setMode] = useState<'plan' | 'suggest'>('plan')
  const [venue, setVenue] = useState<Venue | null>(boot.venue)
  // A plan always has a time, because a default nobody edits is still true more
  // often than no answer at all, and it is the coming Saturday evening.
  const [when, setWhen] = useState(boot.when)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [routes, setRoutes] = useState<RouteResult[]>([])
  const [queueDepth, setQueueDepth] = useState(0)
  const [activity, setActivity] = useState<Activity>('sports')
  const [suggestions, setSuggestions] = useState<SuggestedVenue[]>([])
  // Every duration in a candidate is read positionally, so the list the matrix
  // was asked for is kept next to the answers rather than assumed to still be
  // whoever is switched on now.
  const [suggestedFor, setSuggestedFor] = useState<string[]>([])
  // Written when the ranking happens, not read back from the ledger afterwards.
  // Logging a meetup moves the balances, and a sentence that re-derived itself
  // from those would start describing an ordering the list on screen was never
  // put in.
  const [rankedNote, setRankedNote] = useState('')
  const [middle, setMiddle] = useState<Venue[]>([])
  const [stage, setStage] = useState<SuggestPhase | null>(null)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [suggestionError, setSuggestionError] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const [history, setHistory] = useState<Meetup[]>(loadHistory)
  const [sheet, setSheet] = useState<SheetName | null>(null)
  const [placeToSave, setPlaceToSave] = useState<Venue | null>(null)
  const [draft, setDraft] = useState<FriendDraft | null>(null)
  const [importError, setImportError] = useState('')
  const [pinTarget, setPinTarget] = useState<PinTarget | null>(null)
  const [cacheBytes, setCacheBytes] = useState(0)
  const [navigationOrigin, setNavigationOrigin] = useState<'home' | 'current'>('home')
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [trafficIssue, setTrafficIssue] = useState('')
  // Every number in this app comes off a public server. With no network they
  // fail one at a time against each name, which reads as five broken routes
  // rather than as one missing connection.
  const [online, setOnline] = useState(isOnline)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // The instant every route is timed for, and the bucket it belongs to.
  //
  // `now` is read once per change of `when` rather than on every render, so a
  // plan for a time already gone settles on one "leaving now" instead of
  // creeping forward and re-requesting every drive each time React re-renders.
  // The bucket is what effects depend on: the Date is a fresh object each time,
  // the number is not.
  const { instant: departAt, bucket: departBucket } = useMemo(() => departureFor(when, new Date()), [when])

  const active = useMemo(() => friends.filter((friend) => friend.active), [friends])
  const initials = useMemo(() => friendInitials(friends), [friends])
  // Derived from the list rather than remembered, so it cannot go on claiming
  // the group is real after somebody edits one person, or stop labelling four
  // made up people because a fifth real one was added next to them.
  const sampleIds = useMemo(() => sampleFriendIds(friends), [friends])
  const results = useMemo(() => routes.filter((result) => active.some((friend) => friend.id === result.friendId)).sort((a, b) => (b.durationSec ?? -1) - (a.durationSec ?? -1)), [routes, active])
  const planTimes = results.flatMap((result) => result.durationSec === undefined ? [] : [result.durationSec])
  const planLongest = planTimes.length ? Math.max(...planTimes) : undefined

  // Share is measured per meetup against the people who went, so somebody who
  // has never come out sits at zero rather than reading as the person who has
  // had it easiest.
  const balances = useMemo(() => computeBalances(history), [history])
  const debts = useMemo(() => owedSeconds(balances), [balances])

  // Who the ranking is tilted towards, as a person with a name rather than as a
  // scoring function somebody has to pick out of a dropdown.
  const favouring = useMemo(() => {
    const owed = mostOwed(balances)
    const friend = owed ? friends.find((item) => item.id === owed.friendId) : undefined
    return owed && friend ? { name: friend.name, owedSec: owed.balanceSec } : null
  }, [balances, friends])

  // Resolved from the ids the matrix was asked for, in that order, and tolerant
  // of a friend deleted since: dropping the row would shift every column after
  // it onto the wrong person.
  const comparePeople = useMemo(() => suggestedFor.map((id) => {
    const friend = friends.find((item) => item.id === id)
    return { id, name: friend?.name ?? 'Removed', colour: friend?.color ?? 'var(--line-strong)' }
  }), [suggestedFor, friends])

  const refreshCacheSize = useCallback(() => setCacheBytes(routingCacheSize()), [])

  useEffect(() => { purgeLegacyMatrixCache(); purgeElapsedTrafficCache(); refreshCacheSize() }, [refreshCacheSize])
  useEffect(() => requestQueue.onDepth(setQueueDepth), [])
  useEffect(() => onTrafficStatus(setTrafficIssue), [])
  useEffect(() => onOnlineChange(setOnline), [])
  useEffect(() => { saveFriends(friends) }, [friends])
  useEffect(() => { saveSavedPlaces(savedPlaces) }, [savedPlaces])
  // Attendees are not in here. A friend's `active` flag is part of the friend,
  // and the line above already persists it.
  useEffect(() => { saveSession({ venue, when }) }, [venue, when])
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])
  useEffect(() => { if (sheet === 'about') refreshCacheSize() }, [sheet, refreshCacheSize])

  // A comparison belongs to the people it was measured for. Switching somebody
  // on afterwards does not re-rank it, it invalidates it: the table is read
  // positionally and every worst trip in it is the worst of a group that is no
  // longer the group.
  const activeKey = active.map((friend) => friend.id).join(',')
  useEffect(() => {
    if (!suggestedFor.length || suggestedFor.join(',') === activeKey) return
    setSuggestions([])
    setSuggestedFor([])
    setMiddle([])
    setSuggestOpen(false)
  }, [activeKey, suggestedFor])

  // Changing the hour re-measures every drive. That is the point of the whole
  // exercise: with a traffic-aware router behind it, seven on a Saturday and
  // nine on a Monday are different journeys, so the times on screen cannot keep
  // belonging to whichever one was asked about first.
  useEffect(() => {
    if (!venue || !active.length) { setRoutes([]); return }
    let alive = true
    const requests = active.map((friend) => ({ friend, request: route(friend.home, venue, departAt) }))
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
    // departBucket rather than departAt: same departure, stable identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venue, active, departBucket])

  // Answering the question closes the surface that asked it, which is what frees
  // the map: the card only occupies prime space while there is still a decision
  // in it.
  const chooseVenue = useCallback((next: Venue) => {
    setVenue(next); setMode('plan'); setSuggestions([]); setSuggestedFor([]); setMiddle([]); setPickerOpen(false); setSheet(null); setPlaceToSave(null)
  }, [])

  // Choosing a candidate is not the end of the comparison, it is a step in it.
  // The old code cleared the other four the moment one was tapped, which made
  // "how does this compare to number two" a question you could only answer by
  // running the whole 25 second search again. Nothing here costs network beyond
  // the drawn line, and the cache has no expiry, so going back is free.
  const focusCandidate = useCallback((candidate: SuggestedVenue) => {
    setVenue(candidate); setPickerOpen(false); setSuggestOpen(false); setSheet(null); setPlaceToSave(null)
  }, [])

  const onMapPick = useCallback((point: { lat: number; lng: number }) => {
    if (pinTarget === 'friend') {
      setDraft((current) => current ? { ...current, home: { ...point, label: `Pin at ${formatCoordinate(point.lat)}, ${formatCoordinate(point.lng)}` } } : current)
      setPinTarget(null)
      return
    }
    setPinTarget(null)
    chooseVenue(makeVenue(point))
  }, [chooseVenue, pinTarget])

  const toggleFriend = (id: string) => setFriends((current) => current.map((friend) => friend.id === id ? { ...friend, active: !friend.active } : friend))

  // Meeting at somebody's home and that person not coming is not a plan anyone
  // meant to make, so choosing their home switches them on.
  const selectHome = useCallback((friend: Friend) => {
    setFriends((current) => current.map((item) => item.id === friend.id ? { ...item, active: true } : item))
    chooseVenue({ id: `home-${friend.id}`, name: `${friend.name}'s home`, ...friend.home, kind: 'home', saved: true })
  }, [chooseVenue])

  const retry = (id: string) => {
    if (!venue) return
    const friend = friends.find((item) => item.id === id)
    if (!friend) return
    setRoutes((current) => current.map((item) => item.friendId === id ? { friendId: id, status: 'pending' } : item))
    route(friend.home, venue, departAt).promise
      .then((result) => setRoutes((current) => current.map((item) => item.friendId === id ? { friendId: id, status: 'ok', ...result } : item)))
      .catch(() => setRoutes((current) => current.map((item) => item.friendId === id ? { friendId: id, status: 'failed', error: 'Route unavailable' } : item)))
  }

  // Three steps that used to happen behind a disabled button, said out loud as
  // they happen. The middle lands on the map at the end of the first one, about
  // two seconds in, so the rest of the wait is spent looking at something true.
  const findVenues = async () => {
    if (active.length < 2) { setSuggestionError('Pick at least two people before comparing places.'); return }
    const friendIds = active.map((friend) => friend.id)
    setSuggesting(true); setSuggestionError(''); setSuggestions([]); setSuggestedFor([]); setMiddle([]); setStage('middle')
    try {
      const result = await suggestVenues(
        { friendIds, homes: active.map((friend) => friend.home), activity, savedPlaces, owed: debts, departAt },
        (progress) => { setStage(progress.phase); if (progress.middle.length) setMiddle(progress.middle) },
      )
      setMiddle(result.middle)
      setSuggestions(result.candidates)
      setSuggestedFor(friendIds)
      setRankedNote(rankingNote(favouring))
      // The answer is in the panel now, so the card gives the map back.
      setSuggestOpen(false)
    } catch (error) {
      setMiddle([])
      setSuggestionError(error instanceof Error ? error.message : 'Suggestions are unavailable right now')
    } finally { setSuggesting(false); setStage(null) }
  }

  const writeHistory = (next: Meetup[]) => { setHistory(next); saveHistory(next) }

  // One tap, at the moment the group decides, and reversible.
  //
  // It used to be a button that disabled itself the instant a single route
  // failed, said nothing about why, and could otherwise be pressed five times in
  // a row to write the same evening into the ledger five times, since nothing on
  // screen changed when it worked. Now the same plan can only be in the book
  // once, tapping it again takes it back out, and a partial set of times is
  // recorded with a line saying exactly what was and was not counted.
  const logMeetup = () => {
    if (!venue) return
    if (logged) { writeHistory(history.filter((meetup) => meetup.id !== logged.id)); return }
    if (!planTimes.length) return
    const durationsSec = Object.fromEntries(results.flatMap((result) => result.durationSec === undefined ? [] : [[result.friendId, result.durationSec]]))
    writeHistory([...history, {
      id: crypto.randomUUID(),
      dateISO: new Date().toISOString(),
      // When the group met, which is not when somebody got round to logging it.
      whenISO: when,
      venueId: venue.id,
      venueName: venue.name,
      venue: { lat: venue.lat, lng: venue.lng },
      // Everybody who came, even the one whose route never arrived. They were
      // there; what is missing is a measurement, and the ledger already knows to
      // count only the times it actually has rather than invent one for them.
      attendeeIds: active.map((friend) => friend.id),
      durationsSec,
    }])
  }

  // What gets pasted into the group chat: a short human message and one link
  // carrying the answer. The link used to be this tab's address, which meant it
  // carried friend ids the recipient looked up in their own storage, found the
  // sample group in, and read travel times measured from the wrong homes.
  //
  // A person whose route failed still goes on the invite, with no time against
  // their name. Leaving them off would hand somebody an invite that does not
  // list them, which reads as not being invited.
  const copyPlan = async () => {
    if (!venue) return
    const people: InvitePerson[] = active.map((friend) => ({
      name: friend.name,
      durationSec: results.find((result) => result.friendId === friend.id)?.durationSec ?? null,
      // -1 for a colour outside the palette, which the codec reads as no colour.
      colourIndex: FRIEND_COLOURS.indexOf(friend.color),
    }))
    const message = shareMessage({
      venueName: venue.name,
      when,
      attendees: active.length,
      // Only once every route is in. A worst trip quoted while two are still
      // pending would be a number the group plans around and we already know is
      // wrong.
      longestSec: planTimes.length === active.length ? planLongest : undefined,
      link: inviteUrl({ venueName: venue.name, venue: { lat: venue.lat, lng: venue.lng }, when, people }, window.location),
    })
    try { await navigator.clipboard.writeText(message); setCopyStatus('copied') } catch { setCopyStatus('failed') }
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopyStatus('idle'), 2000)
  }

  // `pool` is who the new friend is joining, which is not always the list in
  // state: clearing the sample and opening the editor happen in one tap, and
  // reading `friends` there would offer the sixth palette colour to the first
  // person in an empty group.
  const openFriendEditor = (friend?: Friend, pool: Friend[] = friends) => {
    setImportError('')
    setPinTarget(null)
    setDraft(friend ? structuredClone(friend) : { name: '', color: nextFreeColour(pool), home: { lat: 0, lng: 0, label: '' }, active: true })
  }

  const saveFriend = (next: FriendDraft) => {
    const name = next.name.trim()
    const existing = next.id ? friends.find((friend) => friend.id === next.id) : undefined
    if (existing && (existing.home.lat !== next.home.lat || existing.home.lng !== next.home.lng)) clearRoutesFromOrigin(existing.home)
    const saved: Friend = { id: next.id ?? crypto.randomUUID(), name, color: next.color, home: next.home, active: next.active }
    setFriends((current) => existing ? current.map((friend) => friend.id === saved.id ? saved : friend) : [...current, saved])
    setDraft(null)
    refreshCacheSize()
  }

  // Leaving takes your minutes with you. A share is measured against the people
  // who were there and read off the names on screen, so a duration belonging to
  // somebody who is gone moves everybody else's standing by an amount nobody
  // left in the group can account for.
  const removeFriends = (ids: string[]) => {
    for (const id of ids) {
      const target = friends.find((friend) => friend.id === id)
      if (target) clearRoutesFromOrigin(target.home)
    }
    const gone = new Set(ids)
    const remaining = friends.filter((friend) => !gone.has(friend.id))
    setFriends(remaining)
    writeHistory(forgetFriends(history, ids))
    setDraft(null)
    refreshCacheSize()
    return remaining
  }

  const deleteFriend = (id: string) => { removeFriends([id]) }

  // One tap out of the sample. It empties the group when there is nothing else
  // in it and opens the editor on the first real person; alongside somebody
  // real it just takes the made up people out and leaves you looking at who is
  // left.
  const startOwnGroup = () => {
    const remaining = removeFriends(sampleIds)
    setSheet('group')
    if (!remaining.length) openFriendEditor(undefined, remaining)
  }

  // Offered only on an empty group, where there is no colour or name to collide
  // with, so bringing the demo back can never produce two friends sharing a
  // route colour.
  const restoreSample = () => {
    setFriends(sampleFriends())
    setDraft(null)
  }

  const exportFriends = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(friends, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'weekend-meetup-friends.json'
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const importFriends = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const imported = JSON.parse(await file.text()) as Friend[]
      if (!Array.isArray(imported) || !imported.length) throw new Error()
      const names = new Set<string>()
      const colours = new Set<string>()
      for (const friend of imported) {
        const name = friend.name?.trim().toLowerCase()
        if (!friend.id || !name || !friend.home?.label || !Number.isFinite(friend.home.lat) || !Number.isFinite(friend.home.lng) || names.has(name) || colours.has(friend.color)) throw new Error()
        names.add(name)
        colours.add(friend.color)
      }
      setFriends(imported)
      setImportError('')
      refreshCacheSize()
    } catch {
      setImportError('That file is not a valid friend list. Names and colours must be unique, and every friend needs a home.')
    }
    event.target.value = ''
  }

  // Reading the stores back rather than assigning a seed here: they already know
  // what an app with no stored data looks like, and duplicating that knowledge is
  // how the two would drift apart.
  const resetDevice = () => {
    resetLocalData()
    setFriends(loadFriends())
    setSavedPlaces(loadSavedPlaces())
    setHistory([])
    setVenue(null)
    setWhen(comingSaturdayEvening(new Date()))
    setRoutes([])
    setSuggestions([])
    setSuggestedFor([])
    setMiddle([])
    setDraft(null)
    setImportError('')
    setSheet(null)
    setPinTarget(null)
    refreshCacheSize()
  }

  const alreadySaved = venue ? savedPlaces.some((place) => Math.abs(place.lat - venue.lat) < 1e-5 && Math.abs(place.lng - venue.lng) < 1e-5) : false

  // With nothing chosen there is nothing to collapse to, so the picker is simply
  // the screen. While a pin is being placed it gets out of the way entirely: the
  // thing it is asking about is the map underneath it.
  const planOpen = (!venue || pickerOpen) && pinTarget === null
  // The card asks the question; once there is an answer the panel holds it and
  // the card folds to one line, same as the plan side. With a pin being placed
  // and nothing found yet there is neither, because the Group sheet can send you
  // to the map from either mode.
  const suggestCardOpen = (suggestOpen || !suggestions.length) && pinTarget === null
  const foundLine = `${suggestions.length} place${suggestions.length === 1 ? '' : 's'} near the middle`

  const focused = suggestions.find((candidate) => candidate.id === venue?.id) ?? null
  const routesComplete = active.length > 0 && planTimes.length === active.length

  // This plan, in the book or not. Derived rather than remembered, so it is
  // still right after a reload and cannot drift from what was actually written.
  const logged = venue ? findLogged(history, venue.id, when) : undefined
  const timed = new Set(results.filter((result) => result.status === 'ok' && result.durationSec !== undefined).map((result) => result.friendId))
  const unmeasured = active.filter((friend) => !timed.has(friend.id))
  const missingNames = unmeasured.map((friend) => friend.name).join(', ').replace(/, ([^,]*)$/, ' and $1')
  // Nothing is offered or claimed about a partial plan until the queue has
  // finished with it. Three people still in the 1100ms queue are not three
  // people without a time, and saying so put a failure notice on screen during
  // every ordinary venue pick.
  const settled = active.length > 0 && !results.some((result) => result.status === 'pending')
  // Said out loud instead of disabling the button, which is what it used to do
  // whenever one route failed: silently, permanently, and with no way to tell
  // that from a button that simply did not work.
  const logNote = !venue || !settled || !unmeasured.length || (!timed.size && !logged) ? ''
    : logged ? `Logged with ${timed.size} of ${active.length} trips. ${missingNames} had no time, so it does not count towards their share.`
      : `${missingNames} ${unmeasured.length === 1 ? 'has' : 'have'} no time yet. Logging now records ${timed.size} of ${active.length} trips, and this evening will not count towards their share.`

  // Which model produced the numbers on screen, said in one line under them.
  //
  // A free-flow minute and a traffic-aware minute are printed identically and
  // mean entirely different things, and the failure worth guarding against is
  // the quiet one: a key that Google rejects sends every request back to OSRM,
  // and without this line the app would go on showing the same optimistic
  // figures it always did. A single route falling back counts as free flow for
  // the whole panel, because the headline is a maximum over all of them.
  const measured = results.filter((result) => result.status === 'ok')
  const someFreeFlow = measured.length > 0 && measured.some((result) => !result.traffic)
  // Future tense until there is something to describe. "Timed for Saturday"
  // sitting over three readings of "Not yet" is a claim about numbers that do
  // not exist.
  const anyTimes = measured.length > 0 || suggestions.length > 0
  const trafficNote = !hasTrafficRouting()
    ? `Times ${anyTimes ? 'are' : 'will be'} free flow, so the hour above does not change them. Add a Google Routes key under ⚙ to time them for it.`
    : trafficIssue ? `Free-flow times. ${trafficIssue}`
      : someFreeFlow ? 'Free-flow times. Traffic-aware routing did not answer for every trip.'
        : `${anyTimes ? 'Timed' : 'Will be timed'} for ${formatWhenShort(when)}, traffic included.`

  // In suggest mode the headline describes whichever candidate is being looked
  // at, so the loudest number on screen is never a placeholder. Table times
  // until the routes for it land, measured routes after: two estimates of the
  // same drive, and the panel should settle on the one the list below it shows.
  // With nothing to compare, suggest mode is still looking at whatever venue is
  // chosen, so it falls back to the measured routes rather than to "Not yet"
  // over a map with five drawn drives on it.
  const headlineTimes = mode !== 'suggest' ? planTimes
    : focused && routesComplete ? planTimes
      : focused?.durationsSec ?? suggestions[0]?.durationsSec ?? planTimes
  // Which place those figures belong to. The same branch as the line above,
  // because they have to agree: in suggest mode before anything is tapped the
  // numbers are the best candidate's while `venue` is still whatever was chosen
  // last, and reading the first under the name of the second is the one error
  // this whole panel exists to avoid.
  const headlineSubject = mode === 'suggest' && !focused && suggestions[0] ? suggestions[0] : venue
  const headlineLongest = headlineTimes.length ? Math.max(...headlineTimes) : undefined
  const headlineShortest = headlineTimes.length ? Math.min(...headlineTimes) : undefined
  const headlineSpread = headlineLongest !== undefined && headlineShortest !== undefined ? headlineLongest - headlineShortest : undefined
  const headlineTotal = headlineTimes.length ? headlineTimes.reduce((sum, time) => sum + time, 0) : undefined
  const metric = (seconds: number | undefined) => headlineTimes.length ? formatMinutes(seconds) : 'Not yet'
  const headlineCaption = mode === 'suggest' && !focused && suggestions[0]
    ? `Best of ${suggestions.length}: ${suggestions[0].name}.`
    // "Everyone travelling" over three readings of "Not yet", with nobody
    // switched on to travel, is a sentence about a group that is not there.
    : venue ? active.length ? `Everyone travelling to ${venue.name}.` : `${venue.name}, once somebody is coming.`
      : mode === 'suggest' ? 'Compare places near the middle of the group.' : 'Pick a venue to see the damage.'

  // The one sentence the panel is worth interrupting somebody for, published
  // only once the thing it describes has settled.
  //
  // This is what the panel's blanket aria-live was trying to be. That announced
  // every intermediate state of a region holding three figures, a ranking
  // sentence, a comparison table and a row per person, so five routes landing
  // one at a time produced five partial readings and not one of them was an
  // answer. Empty while anything is still moving, which announces nothing.
  const headlineCount = headlineTimes.length === active.length
    ? `${active.length} ${active.length === 1 ? 'person' : 'people'}`
    : `${headlineTimes.length} of ${active.length} people`
  const announcement = suggesting || !settled || !headlineSubject || headlineLongest === undefined || headlineSpread === undefined ? ''
    : `${headlineSubject.name}. Longest trip ${formatMinutes(headlineLongest)}, spread ${formatMinutes(headlineSpread)}, across ${headlineCount}.`

  // The panel follows whatever is being decided: out of the way while the
  // question is on the card, up once the answer is in the panel.
  const panelResting = mode === 'suggest'
    ? suggestions.length > 0 && !suggestCardOpen ? 'half' : 'peek'
    : venue !== null && !planOpen ? 'half' : 'peek'

  // The label stands down while a pin is being placed, like both cards: it sits
  // over the map, and its button empties the group, which is not a thing to have
  // under a thumb that is aiming at the map.
  const showSample = sampleIds.length > 0 && pinTarget === null

  return <main className={showSample ? 'has-sample' : undefined}>
    <MapCanvas friends={friends} venue={venue} routes={routes} middle={middle} suggestions={suggestions} focusedId={focused?.id ?? null} picking={pinTarget !== null} onMapPick={onMapPick} onSuggestionPick={focusCandidate} />

    <header className="topbar">
      {/* The chips carry the ledger now that there is one. A running figure on
          the person you are about to switch on is the whole point of keeping the
          ledger, and it used to be two taps and a scroll away inside a sheet. */}
      {/* role, because a label on a plain div is a label on nothing: a generic
          container has no name to give, and every assistive technology drops
          it. Three of these were labelled and none of them were announced. */}
      <div className="chips" role="group" aria-label="Who is coming">{friends.length ? friends.map((friend) => <Chip
        key={friend.id}
        name={friend.name}
        initial={initials[friend.id] ?? '?'}
        colour={friend.color}
        active={friend.active}
        offset={history.length ? offsetFigure(balances[friend.id]) : null}
        standing={history.length ? describeStanding(balances[friend.id]) : undefined}
        onToggle={() => toggleFriend(friend.id)}
      />) : <button className="chip chip-empty" onClick={() => { openFriendEditor(); setSheet('group') }}>Add the first person</button>}</div>
      <div className="mode-toggle" role="group" aria-label="Mode">
        <button className={mode === 'plan' ? 'selected' : ''} aria-pressed={mode === 'plan'} onClick={() => { setMode('plan'); setSuggestions([]); setSuggestedFor([]); setMiddle([]) }}>Plan</button>
        <button className={mode === 'suggest' ? 'selected' : ''} aria-pressed={mode === 'suggest'} onClick={() => setMode('suggest')}>Suggest</button>
      </div>
    </header>

    {/* The app opens on five people who do not exist. A portfolio piece cannot
        open on an empty form, so they stay, but they are labelled for as long as
        any of them is still on screen and the way out of them is one tap. */}
    {showSample && <div className="sample-strip">
      <b>{sampleIds.length === friends.length ? 'Sample group' : `${sampleIds.length} sample people`}</b>
      <button onClick={startOwnGroup}>{sampleIds.length === friends.length ? 'Start my own' : 'Remove them'}</button>
    </div>}

    {/* Prime map space is rented, not owned. The plan card holds it only while
        there is still a decision in it; once a venue is chosen it collapses to
        one line that says what was decided and how to change it, and the map it
        was covering is the whole point of the app. With a pin being placed and
        nothing chosen yet there is neither, and the map gets the lot. */}
    {mode === 'suggest' ? suggestCardOpen ? <section className="action-card suggest-card">
      {/* One question, not two. The second dropdown asked people to choose
          between three scoring functions before they were allowed to see an
          answer, one of which existed to make a single person suffer. The app
          decides now, and the panel says what it decided. */}
      <div className="suggest-controls">
        <label>Activity<select value={activity} onChange={(event) => setActivity(event.target.value as Activity)}>{ACTIVITY_LABELS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        {/* Two different disabled states wearing one face. Busy is still the
            live control and keeps its colour; cannot run yet has to look
            inert, or the sentence under it reads as a suggestion. */}
        <Button variant="primary" className={`suggest-button ${suggesting ? 'is-working' : ''}`} onClick={findVenues} disabled={suggesting || active.length < 2 || !online}>{suggesting ? 'Working' : 'Find somewhere fair'}</Button>
      </div>
      {/* A disabled button with nothing to say about itself is the thing this
          phase is removing everywhere it appears. There are only three reasons
          this one cannot run, and it names whichever one is true. */}
      {!online ? <p className="search-note">Nothing to search with while the network is gone. Anything already measured is still on the map.</p>
        : active.length < 2 && <p className="search-note">{friends.length < 2
          ? 'Add somebody else first. The middle of one person is their own front door.'
          : 'Switch on at least two people. The middle of one person is their own front door.'}</p>}
      {suggesting && stage && <ProgressStages phase={stage} activity={activity} />}
      {suggestionError && <p className="inline-error">{suggestionError}</p>}
      {!!suggestions.length && !suggesting && <Button variant="link" className="keep-venue" onClick={() => setSuggestOpen(false)}>Back to the {foundLine}</Button>}
    </section> : suggestions.length ? <section className="action-card plan-summary">
      <button onClick={() => setSuggestOpen(true)} aria-label={`${foundLine}. Search again.`}>
        <b>{foundLine}</b>
        <span>{ACTIVITY_LABELS.find((option) => option.value === activity)?.label}</span>
        <em aria-hidden="true">Change</em>
      </button>
    </section> : null : planOpen ? <section className="action-card plan-card">
      <WhenField value={when} onChange={setWhen} />
      <VenuePicker
        friends={friends}
        savedPlaces={savedPlaces}
        onChoose={chooseVenue}
        onChooseHome={selectHome}
        onPickOnMap={() => setPinTarget('venue')}
      />
      {venue && <Button variant="link" className="keep-venue" onClick={() => setPickerOpen(false)}>Keep {venue.name}</Button>}
    </section> : venue ? <section className="action-card plan-summary">
      <button onClick={() => setPickerOpen(true)} aria-label={`Meeting at ${venue.name}${formatWhen(when) ? `, ${formatWhen(when)}` : ''}. Change the plan.`}>
        <b>{venue.name}</b>
        <span>{formatWhenShort(when)}</span>
        <em aria-hidden="true">Change</em>
      </button>
    </section> : null}

    {/* Dock rather than free-floating: the action buttons used to be pinned at
        calc(43dvh + 12px) and drifted away from the panel whenever its content
        was shorter than the maximum. They now ride on the panel at whichever
        height it is sitting at. */}
    {/* The panel yields to whatever is being decided. Peek while the plan card
        is open or there is nothing to explain, half once there is a venue and
        the card has folded away. Dragging it afterwards wins until the next
        time the plan changes. */}
    <DetentPanel resting={panelResting} actions={<>
      <div className="meetup-actions">
        {venue && (logged || (settled && !!planTimes.length)) && <>
          {/* A toggle rather than a one way write. The same plan is either in
              the book or it is not, so pressing it again is the undo, and there
              is no path to logging one evening twice. */}
          <button className={`log-button ${logged ? 'is-logged' : ''}`} onClick={logMeetup} aria-pressed={Boolean(logged)}>
            {logged && <span aria-hidden="true">✓ </span>}We went here
          </button>
          <button className="share-button" onClick={copyPlan}>{copyStatus === 'copied' ? 'Copied' : copyStatus === 'failed' ? 'Copy failed' : 'Copy invite'}</button>
        </>}
      </div>
      <div className="floating-actions">
        <button onClick={() => setSheet('group')}>Group</button>
        <button onClick={() => { setPlaceToSave(null); setSheet('places') }}>Places</button>
        <button onClick={() => { refreshCacheSize(); setSheet('about') }} aria-label="About and data">⚙</button>
      </div>
    </>}>
      {/* Keyed on what is being described, so switching between two compared
          candidates crossfades the figures instead of swapping them in place.
          Nothing else on the panel moves, which is the point: the number is
          what changed. */}
      <div className="metric-row" key={venue?.id ?? 'nothing'}>
        <Metric label="Longest trip" value={metric(headlineLongest)} hero />
        <Metric label="Spread" value={metric(headlineSpread)} />
        <Metric label="Total" value={metric(headlineTotal)} />
      </div>
      <p className="metric-caption">{headlineCaption}</p>
      <p className={`routing-note ${trafficNote.startsWith('Timed') ? '' : 'free-flow'}`}>{trafficNote}</p>
      <p className="visually-hidden" role="status">{announcement}</p>

      {/* The comparison the app already paid for. One table request measured
          every person against every candidate, so this costs nothing further,
          and the ranking explains itself in a sentence rather than through a
          dropdown of scoring functions. */}
      {mode === 'suggest' && !!suggestions.length && <>
        <p className="ranking-note">{rankedNote}</p>
        <CompareStrip
          candidates={suggestions}
          people={comparePeople}
          focusedId={focused?.id ?? null}
          onFocus={focusCandidate}
        />
      </>}

      <div className="results-toolbar">
        {venue && <div className="venue-title">
          <b>{venue.name}</b>
          <div className="venue-links">
            <a href={toGoogleMapsSearchUrl(venue)} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
            {!alreadySaved && <button className="link-action" onClick={() => { setPlaceToSave(venue); setSheet('places') }}>Save place</button>}
          </div>
        </div>}
        <div className="origin-toggle" role="group" aria-label="Navigation starting point">
          <button className={navigationOrigin === 'home' ? 'selected' : ''} onClick={() => setNavigationOrigin('home')} aria-pressed={navigationOrigin === 'home'}>From home</button>
          <button className={navigationOrigin === 'current' ? 'selected' : ''} onClick={() => setNavigationOrigin('current')} aria-pressed={navigationOrigin === 'current'}>From where I am</button>
        </div>
      </div>

      {/* The free-flow caveat used to be restated here. It is said once now,
          under the time, which is the only place anyone would think otherwise. */}
      {/* Four different nothings, and they want four different sentences. An
          empty group, a group with nobody coming, and no venue chosen were all
          landing on "pick where you are meeting", which is advice you cannot
          act on when the thing actually missing is the people. */}
      {!friends.length ? <div className="empty-state">
        <b>Nobody in the group yet</b>
        <span>Every drive is measured from somebody's home, so the app needs at least one person before it can measure anything.</span>
        <div className="empty-actions">
          <Button variant="primary" onClick={() => { openFriendEditor(); setSheet('group') }}>Add the first person</Button>
          <Button variant="link" onClick={restoreSample}>Bring the sample group back</Button>
        </div>
      </div> : !active.length ? <div className="empty-state">
        <b>Nobody is coming</b>
        <span>Every name at the top is switched off. Tap one to bring them back into the plan.</span>
      </div> : !venue ? <div className="empty-state">
        {mode === 'suggest' && suggestions.length
          ? <><b>Pick one to see the drive</b><span>Every place above is already timed for everyone. Choosing one draws the routes and costs one request each.</span></>
          : <><b>Pick where you are meeting</b><span>Search for it, start from a home or a saved place, or drop a pin on the map.</span></>}
      </div> : <div className="route-results">{results.map((result, index) => {
        const friend = friends.find((item) => item.id === result.friendId)
        if (!friend) return null
        const navUrl = toGoogleMapsDirUrl({ destination: venue, origin: navigationOrigin === 'home' ? friend.home : undefined })
        return <div key={result.friendId} className={`route-result ${index === 0 && result.status === 'ok' ? 'longest' : ''}`} style={{ '--friend': friend.color } as React.CSSProperties}>
          <span className="result-dot" />
          <b>{friend.name}</b>
          <div className="route-detail">
            {result.status === 'pending' ? <em>Timing the drive</em>
              : result.status === 'failed' ? <button onClick={() => retry(result.friendId)} aria-label={`No route for ${friend.name}. Try again.`}>No route. Try again</button>
                : <><strong>{formatMinutes(result.durationSec)}</strong><span>{formatKm(result.distanceM)}</span></>}
          </div>
          {/* Five links reading "Navigate" in a row is one choice offered five
              times to anybody moving through the page by its controls. The row
              says whose drive it is; the name has to say it too. */}
          <a className="route-nav-link" href={navUrl} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${venue.name} ${navigationOrigin === 'home' ? `from ${friend.name}'s home` : 'from where I am'}`}>Directions</a>
          {result.status === 'ok' && result.durationSec !== undefined && <i style={{ width: `${Math.max(18, (result.durationSec / (planLongest ?? result.durationSec)) * 100)}%` }} />}
        </div>
      })}</div>}
    </DetentPanel>

    {/* Everything that has something to say about the state of the machinery
        stacks in one place just above the dock. Separately positioned, which is
        what they were, two of them at once landed on top of each other. */}
    {/* Announced when something lands here, which is the point of the stack:
        each of these is the app telling you why it is behaving the way it is,
        and none of them is anywhere near where you are looking. */}
    <div className="notice-stack" aria-live="polite">
      {logNote && <p className="log-note">{logNote}</p>}
      {!online && <p className="offline-note">
        <b>No network.</b> Times, search and suggestions all need one. Anything measured earlier is still here, from the cache.
      </p>}
      {/* One queue serves routes, searches and suggestions alike, so it cannot
          claim to be updating routes: typing a venue name put a search behind
          this same 1100ms gap and the notice said the wrong thing about it.

          The count is for the eye only. It ticks down one request at a time,
          and a live region reading "3 queued", "2 queued", "1 queued" over the
          top of the page is worse than not knowing. */}
      {queueDepth > 0 && <div className="queue-indicator">Waiting on a free server<span aria-hidden="true">, {queueDepth} queued</span></div>}
    </div>
    {pinTarget && <div className="pin-picker-note">
      <b>{pinTarget === 'friend'
        ? `Tap the map to place ${draft?.name?.trim() || 'this friend'}'s home.`
        : 'Tap the map to put the meetup there.'}</b>
      <button onClick={() => setPinTarget(null)}>Cancel</button>
    </div>}

    {/* Hidden rather than unmounted while a home pin is being placed, so the
        half-filled draft survives the trip to the map. */}
    {sheet === 'group' && pinTarget !== 'friend' && <GroupSheet
      friends={friends}
      balances={balances}
      hasHistory={!!history.length}
      sampleIds={sampleIds}
      draft={draft}
      importError={importError}
      onDraftChange={setDraft}
      onEdit={openFriendEditor}
      onSave={saveFriend}
      onDelete={deleteFriend}
      onRemoveSample={startOwnGroup}
      onRestoreSample={restoreSample}
      onPickOnMap={() => setPinTarget('friend')}
      onExport={exportFriends}
      onImport={importFriends}
      onClose={() => { setSheet(null); setDraft(null); setPinTarget(null) }}
    />}
    {sheet === 'places' && <PlacesSheet
      places={savedPlaces}
      saveTarget={placeToSave}
      onSave={(place) => { setSavedPlaces((current) => [...current, place]); chooseVenue(place) }}
      onCancelSave={() => setPlaceToSave(null)}
      onRemove={(id) => setSavedPlaces((current) => current.filter((place) => place.id !== id))}
      onChoose={chooseVenue}
      onClose={() => { setSheet(null); setPlaceToSave(null) }}
    />}
    {sheet === 'about' && <AboutSheet
      cacheBytes={cacheBytes}
      onClearCache={() => { clearRoutingCache(); refreshCacheSize() }}
      onReset={resetDevice}
      onClose={() => setSheet(null)}
    />}
  </main>
}
