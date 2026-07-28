// Whether the network is there, for the one thing the interface can honestly do
// about it: say so.
//
// Everything in this app that produces a number needs a free public server, and
// with no network they fail one by one with "Route unavailable" against each
// name, which reads as five broken routes rather than as one missing connection.
// The cache has no expiry, so a plan measured earlier still shows its real
// times offline; that is worth saying too.
//
// Unknown counts as online. `navigator.onLine` is false only when the browser is
// certain, and putting an offline banner over a working app is a worse error
// than leaving it off a broken one.
export function isOnline(): boolean {
  return typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine
}

/** Calls back on every change and returns the unsubscribe, like the other stores. */
export function onOnlineChange(listener: (online: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const update = () => listener(isOnline())
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
  return () => {
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
  }
}
