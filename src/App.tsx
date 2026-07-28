import { useEffect, useState } from 'react'
import { decodeInvite, readInviteParam, type Invite } from './services/invite'
import { InviteView } from './views/InviteView'
import { PlannerView } from './views/PlannerView'
import './styles.css'

// Two products, one static site, and the URL is what tells them apart.
//
// The hash used to carry the organiser's working plan: a venue, a list of
// friend ids and a time, rewritten on every tap. That made the address bar mean
// two incompatible things at once, and the shared version of it was unusable,
// because friend ids only resolve on the device that made them. The plan lives
// in localStorage now and the hash carries an invite or nothing.

type Route =
  | { view: 'planner' }
  // Null means there was an `#i=` and it could not be read. That is a screen of
  // its own, not a silent fall back to the planner: somebody was sent a plan and
  // needs to be told it did not survive the trip.
  | { view: 'invite'; invite: Invite | null }

function readRoute(): Route {
  const encoded = readInviteParam(window.location.hash)
  return encoded ? { view: 'invite', invite: decodeInvite(encoded) } : { view: 'planner' }
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute)

  // hashchange covers a link opened in a tab that already has the app running;
  // popstate covers the back button after leaving an invite for the planner.
  useEffect(() => {
    const sync = () => setRoute(readRoute())
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])

  // Pushed rather than replaced, so somebody who came from a group chat can get
  // back to the invite they were sent.
  const openPlanner = () => {
    window.history.pushState(null, '', window.location.pathname)
    setRoute({ view: 'planner' })
  }

  if (route.view === 'planner') return <PlannerView />
  return <InviteView invite={route.invite} onOpenPlanner={openPlanner} />
}
