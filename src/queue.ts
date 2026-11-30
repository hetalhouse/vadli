/** true = loaded, false = failed (counts against the server), 'cancelled' = superseded mid-load (not a failure). */
export type LoadResult = boolean | 'cancelled'

export interface LoadJob {
  /** Start the load. */
  run(): Promise<LoadResult>
  /** False once the thing being loaded is gone (skip it, don't retry). */
  alive(): boolean
}

export interface QueueState {
  /** How many loads may run at once right now (shrinks on failures, recovers on successes). */
  limit: number
  /** Loads currently waiting out a retry delay. */
  backingOff: number
}

export interface QueueOptions {
  /** Most loads running at once. Default 6. */
  concurrency?: number
  /** Extra tries after a failure. Default 3. */
  retries?: number
  /** First retry delay in ms; doubles each time, plus jitter. Default 1500. */
  baseDelay?: number
  sleep?: (ms: number) => Promise<void>
  /** Called whenever `limit` or `backingOff` changes. */
  onChange?: (state: QueueState) => void
}

/**
 * Run loads a few at a time and retry failures with a growing delay. Google answers bursts of
 * image requests with 429 (an HTML error page the browser refuses to show), so a big grid
 * must not ask for everything at once. Like TCP congestion control, one failure halves the
 * number of loads allowed at once for *everything*, and a streak of successes wins it back one
 * at a time: retrying images don't keep a throttled server hammered by their neighbours.
 */
export function createQueue(options: QueueOptions = {}) {
  const max = options.concurrency ?? 6
  const retries = options.retries ?? 3
  const base = options.baseDelay ?? 1500
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const waiting: { job: LoadJob; resolve: (ok: boolean) => void; attempt: number }[] = []
  let running = 0
  let limit = max
  let streak = 0
  let backingOff = 0

  const changed = () => options.onChange?.({ limit, backingOff })

  function pump() {
    while (running < limit && waiting.length) {
      const item = waiting.shift()!
      if (!item.job.alive()) {
        item.resolve(false)
        continue
      }
      running++
      item.job
        .run()
        .catch((): LoadResult => false)
        .then((ok) => {
          running--
          if (ok === 'cancelled') {
            // Someone replaced what we were loading: free the slot, no penalty, no retry.
            item.resolve(false)
          } else if (ok) {
            // Three clean loads in a row earn back one slot.
            if (++streak >= 3 && limit < max) {
              limit++
              streak = 0
              changed()
            }
            item.resolve(true)
          } else {
            streak = 0
            if (limit > 1) {
              limit = Math.max(1, Math.floor(limit / 2))
              changed()
            }
            if (item.attempt < retries && item.job.alive()) {
              // Back off without holding a slot, then go to the back of the line.
              backingOff++
              changed()
              void sleep(base * 2 ** item.attempt * (0.75 + Math.random() * 0.5)).then(() => {
                backingOff--
                item.attempt++
                waiting.push(item)
                changed()
                pump()
              })
            } else item.resolve(false)
          }
          pump()
        })
    }
  }

  return {
    push(job: LoadJob): Promise<boolean> {
      return new Promise((resolve) => {
        waiting.push({ job, resolve, attempt: 0 })
        pump()
      })
    },
    get running() {
      return running
    },
    get waiting() {
      return waiting.length
    },
    get limit() {
      return limit
    },
    get backingOff() {
      return backingOff
    },
  }
}
