import { beforeEach, describe, expect, it } from 'vitest'
import type { Venue } from '../types'
import { SESSION_KEY, loadSession, saveSession } from './sessionStore'

const chisel: Venue = { id: 'poi-1', name: 'Chisel', lat: 12.9719, lng: 77.6412, kind: 'sports', saved: false }
const monday = new Date(2026, 6, 27, 10, 0)

describe('sessionStore', () => {
  beforeEach(() => localStorage.clear())

  it('restores the plan the organiser was working on', () => {
    saveSession({ venue: chisel, when: '2026-08-01T19:00' })
    expect(loadSession(monday)).toEqual({ venue: chisel, when: '2026-08-01T19:00' })
  })

  it('opens on the coming Saturday evening with nothing stored', () => {
    expect(loadSession(monday)).toEqual({ venue: null, when: '2026-08-01T19:00' })
  })

  // Hand editable, and the name goes onto the map, so it comes back through the
  // same reader as every other venue.
  it.each([
    ['a latitude off the planet', { id: 'poi-1', name: 'Chisel', lat: 900, lng: 77.64 }],
    ['no name', { id: 'poi-1', name: '   ', lat: 12.97, lng: 77.64 }],
    ['no id', { name: 'Chisel', lat: 12.97, lng: 77.64 }],
    ['not an object at all', 'Chisel'],
  ])('drops a stored venue with %s', (_label, venue) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ venue, when: '2026-08-01T19:00' }))
    expect(loadSession(monday).venue).toBeNull()
  })

  it('keeps a venue kind it does not recognise out of the union', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ venue: { ...chisel, kind: 'nightclub' }, when: '2026-08-01T19:00' }))
    expect(loadSession(monday).venue?.kind).toBe('other')
  })

  it.each([
    ['unreadable', 'saturday evening'],
    ['a date that does not exist', '2026-02-31T19:00'],
    ['missing', undefined],
  ])('falls back to the coming Saturday when the stored time is %s', (_label, when) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ venue: chisel, when }))
    expect(loadSession(monday).when).toBe('2026-08-01T19:00')
  })

  it('survives a half written record', () => {
    localStorage.setItem(SESSION_KEY, '{"venue":')
    expect(loadSession(monday)).toEqual({ venue: null, when: '2026-08-01T19:00' })
  })
})
