import { describe, expect, it } from 'vitest'
import { toLatLng } from './coords'

describe('toLatLng', () => {
  it('accepts our own lat/lng shape', () => {
    expect(toLatLng({ lat: 12.97, lng: 77.59 })).toEqual({ lat: 12.97, lng: 77.59 })
  })

  it('accepts the Overpass lat/lon shape', () => {
    expect(toLatLng({ lat: 12.9644769, lon: 77.6370815 })).toEqual({ lat: 12.9644769, lng: 77.6370815 })
  })

  it('accepts the Nominatim string shape', () => {
    expect(toLatLng({ lat: '12.9719', lon: '77.6412' })).toEqual({ lat: 12.9719, lng: 77.6412 })
  })

  it('rejects a missing longitude rather than producing a partial point', () => {
    expect(toLatLng({ lat: 12.97 })).toBeNull()
  })

  it('does not read null as zero', () => {
    expect(toLatLng({ lat: null, lng: null })).toBeNull()
  })

  it('rejects non-objects and out of range values', () => {
    expect(toLatLng(undefined)).toBeNull()
    expect(toLatLng(null)).toBeNull()
    expect(toLatLng('12.97,77.59')).toBeNull()
    expect(toLatLng({ lat: 91, lng: 77.59 })).toBeNull()
    expect(toLatLng({ lat: 12.97, lng: 181 })).toBeNull()
    expect(toLatLng({ lat: Number.NaN, lng: 77.59 })).toBeNull()
  })
})
