type QueueJob<T> = {
  run: (signal: AbortSignal) => Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
  controller: AbortController
  cancelled: boolean
}

const MINIMUM_GAP_MS = 1100

class RequestQueue {
  private jobs: QueueJob<unknown>[] = []
  private busy = false
  private lastStart = 0
  private listeners = new Set<(depth: number) => void>()

  onDepth(listener: (depth: number) => void) {
    this.listeners.add(listener)
    listener(this.depth)
    return () => { this.listeners.delete(listener) }
  }

  get depth() {
    return this.jobs.filter((job) => !job.cancelled).length + (this.busy ? 1 : 0)
  }

  enqueue<T>(run: (signal: AbortSignal) => Promise<T>) {
    let job: QueueJob<T>
    const promise = new Promise<T>((resolve, reject) => {
      job = { run, resolve, reject, controller: new AbortController(), cancelled: false }
      this.jobs.push(job as unknown as QueueJob<unknown>)
      this.emit()
      void this.drain()
    })
    return { promise, cancel: () => this.cancel(job!) }
  }

  private cancel<T>(job: QueueJob<T>) {
    job.cancelled = true
    job.controller.abort()
    this.jobs = this.jobs.filter((candidate) => candidate !== (job as unknown as QueueJob<unknown>))
    job.reject(new DOMException('Request cancelled', 'AbortError'))
    this.emit()
  }

  private emit() {
    this.listeners.forEach((listener) => listener(this.depth))
  }

  private async drain(): Promise<void> {
    if (this.busy) return
    const job = this.jobs.shift()
    if (!job) return
    if (job.cancelled) { await this.drain(); return }
    this.busy = true
    this.emit()
    const wait = Math.max(0, MINIMUM_GAP_MS - (Date.now() - this.lastStart))
    if (wait) await new Promise((resolve) => window.setTimeout(resolve, wait))
    this.lastStart = Date.now()
    try {
      if (job.cancelled) throw new DOMException('Request cancelled', 'AbortError')
      job.resolve(await job.run(job.controller.signal))
    } catch (error) {
      job.reject(error)
    } finally {
      this.busy = false
      this.emit()
      void this.drain()
    }
  }
}

export const requestQueue = new RequestQueue()
