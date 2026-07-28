// The services read and write localStorage directly. A Map-backed stand-in lets
// the cache and store modules run under the node test environment without
// pulling in a full DOM implementation.
class MemoryStorage implements Storage {
  private entries = new Map<string, string>()
  get length() { return this.entries.size }
  key(index: number) { return [...this.entries.keys()][index] ?? null }
  getItem(key: string) { return this.entries.get(key) ?? null }
  setItem(key: string, value: string) { this.entries.set(key, String(value)) }
  removeItem(key: string) { this.entries.delete(key) }
  clear() { this.entries.clear() }
}

Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), writable: true })
