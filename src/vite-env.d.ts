/// <reference types="vite/client" />

// Both are optional. Without them the app still works: driving times fall back
// to the free OSRM server and place search falls back to the OpenStreetMap
// geocoders, and both say which they are rather than pretending otherwise.
interface ImportMetaEnv {
  readonly VITE_GOOGLE_ROUTES_KEY?: string
  readonly VITE_GOOGLE_PLACES_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
