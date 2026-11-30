export interface LoadJob {
  /** Start the load; resolve true when it worked, false when it failed. */
  run(): Promise<boolean>
  /** False once the thing being loaded is gone (skip it, don't retry). */
  alive(): boolean
}

export interface QueueOptions {
  /** Most loads running at once. Default 6. */
  concurrency?: number
  /** Extra tries after a failure. Default 3. */
  retries?: number
  /** First retry delay in ms; doubles each time, plus jitter. Default 1500. */
  baseDelay?: number
  sleep?: (ms: number) => Promise<void>
}

/**
 * Run loads a few at a time and retry failures with a growing delay. Google answers bursts of
 * image requests with 429 (an HTML error page the browser refuses to show), so a big grid
 * must not ask for everything at once. Resolves each job's promise with its final outcome.
 */
export function createQueue(options: QueueOptions = {}) {
  const max = options.concurrency ?? 6
  const retries = options.retries ?? 3
  const base = options.baseDelay ?? 1500
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const waiting: { job: LoadJob; resolve: (ok: boolean) => void; attempt: number }[] = []
  let running = 0

  function pump() {
    while (running < max && waiting.length) {
      const item = waiting.shift()!
      if (!item.job.alive()) {
        item.resolve(false)
        continue
      }
      running++
      item.job
        .run()
        .catch(() => false)
        .then((ok) => {
          running--
          if (ok) item.resolve(true)
          else if (item.attempt < retries && item.job.alive()) {
            // Back off without holding a slot, then go to the back of the line.
            void sleep(base * 2 ** item.attempt * (0.75 + Math.random() * 0.5)).then(() => {
              item.attempt++
              waiting.push(item)
              pump()
            })
          } else item.resolve(false)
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
  }
}
