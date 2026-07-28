// Where the Google Routes key comes from.
//
// A Maps key in a static site is visible however it gets there, and Google knows
// that: the protection for a browser key is an HTTP referrer restriction on the
// key itself, not secrecy about its value. So there is no pretence here. The
// build bakes one in if CI was given one, and a device can point the app at its
// own quota instead without rebuilding anything.
//
// With no key at all the app still works. It falls back to the free OSRM demo
// server, which is where every number used to come from, and says so rather than
// passing free-flow estimates off as traffic-aware ones.

const STORAGE_KEY = 'weekend-meetup-routes-key'

const built = (import.meta.env.VITE_GOOGLE_ROUTES_KEY ?? '').trim()

function stored(): string {
  try { return (localStorage.getItem(STORAGE_KEY) ?? '').trim() } catch { return '' }
}

/** The device's own key if it has one, otherwise whatever the build carried. */
export function routesApiKey(): string {
  return stored() || built
}

export function setRoutesApiKey(value: string) {
  try {
    const trimmed = value.trim()
    if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed)
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* storage is optional */ }
}

/** Whether times can be asked for a departure time at all. Everything downstream branches on this. */
export const hasTrafficRouting = () => routesApiKey() !== ''

/** For the settings sheet, which should say whose quota is being spent. */
export const keySource = (): 'device' | 'build' | 'none' =>
  stored() ? 'device' : built ? 'build' : 'none'
