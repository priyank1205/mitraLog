export const ME_KEY = 'weekend-meetup-me'

// One tap is the entire onboarding for four of the five people in a group.
//
// An invite carries names and nothing else that identifies anybody, so "which
// one are you" is answered by tapping a name. Keeping that here means every
// future invite from the same group opens with the right row already marked, and
// the four people who never organise anything never set the app up at all.
//
// The name is stored, not an id. Ids would tie the link back to one organiser's
// device, which is the thing the invite format exists to avoid.

export function loadMe(): string {
  try {
    const stored = localStorage.getItem(ME_KEY)
    return typeof stored === 'string' ? stored.trim().slice(0, 40) : ''
  } catch {
    return ''
  }
}

export function saveMe(name: string) {
  try { localStorage.setItem(ME_KEY, name.trim().slice(0, 40)) } catch { /* storage is optional */ }
}
