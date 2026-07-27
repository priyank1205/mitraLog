export function formatMinutes(seconds: number | null | undefined) {
  return typeof seconds === 'number' && Number.isFinite(seconds) ? `${Math.round(seconds / 60)} min` : 'Unavailable'
}

export function formatKm(metres: number | null | undefined) {
  return typeof metres === 'number' && Number.isFinite(metres) ? `${(metres / 1000).toFixed(1)} km` : 'Unavailable'
}

export function formatCoordinate(value: number) {
  return value.toFixed(5)
}

export function formatBytes(bytes: number) {
  return `${(bytes / 1024).toFixed(1)} KB`
}
