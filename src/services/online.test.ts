import { afterEach, describe, expect, it, vi } from 'vitest'
import { isOnline, onOnlineChange } from './online'

// A stand-in for the two globals this module touches, so the node test
// environment can drive an offline event without a DOM.
type Handler = () => void

function fakeWindow() {
  const handlers = new Map<string, Set<Handler>>()
  const target = {
    addEventListener: (type: string, handler: Handler) => {
      const set = handlers.get(type) ?? new Set()
      set.add(handler)
      handlers.set(type, set)
    },
    removeEventListener: (type: string, handler: Handler) => handlers.get(type)?.delete(handler),
    emit: (type: string) => handlers.get(type)?.forEach((handler) => handler()),
    count: () => [...handlers.values()].reduce((sum, set) => sum + set.size, 0),
  }
  vi.stubGlobal('window', target)
  return target
}

const setOnLine = (value: boolean | undefined) => vi.stubGlobal('navigator', value === undefined ? {} : { onLine: value })

afterEach(() => vi.unstubAllGlobals())

describe('isOnline', () => {
  it('reads the browser when the browser knows', () => {
    setOnLine(false)
    expect(isOnline()).toBe(false)
    setOnLine(true)
    expect(isOnline()).toBe(true)
  })

  // An offline banner over a working app is a worse error than no banner over a
  // broken one, so anything short of a definite "no" counts as connected.
  it('assumes connected where there is nothing to read', () => {
    setOnLine(undefined)
    expect(isOnline()).toBe(true)
  })
})

describe('onOnlineChange', () => {
  it('reports the state on both events and unsubscribes cleanly', () => {
    const target = fakeWindow()
    const seen: boolean[] = []
    const stop = onOnlineChange((online) => seen.push(online))

    setOnLine(false)
    target.emit('offline')
    setOnLine(true)
    target.emit('online')
    expect(seen).toEqual([false, true])

    stop()
    expect(target.count()).toBe(0)
    setOnLine(false)
    target.emit('offline')
    expect(seen).toEqual([false, true])
  })

  it('is a no-op where there is no window to listen on', () => {
    vi.stubGlobal('window', undefined)
    expect(() => onOnlineChange(() => {})()).not.toThrow()
  })
})
