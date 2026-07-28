// Leaflet has two content channels and they have opposite safety properties.
//
// divIcon takes a markup string, so anything user supplied inside one has to be
// escaped by hand. Tooltips and popups take either a string, which Leaflet
// assigns straight to innerHTML, or a DOM node, which it appends. Venue names
// arrive from a shared link and friend names from the editor, so tooltips must
// use the node form.

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] ?? character))

export function textNode(text: string): HTMLElement {
  const node = document.createElement('span')
  node.textContent = text
  return node
}
