import { describe, expect, it } from 'vitest'
import { createQueue, type LoadJob, type LoadResult } from '../src/queue'

const tick = () => new Promise((r) => setTimeout(r, 0))

function job(results: LoadResult[], alive = () => true) {
  let calls = 0
  const j: LoadJob & { calls: () => number } = {
    run: async () => results[Math.min(calls++, results.length - 1)],
    alive,
    calls: () => calls,
  }
  return j
}

describe('createQueue', () => {
  it('never runs more than `concurrency` loads at once', async () => {
    const q = createQueue({ concurrency: 3 })
    let now = 0
    let peak = 0
    const slow: LoadJob = {
      alive: () => true,
      run: async () => {
        peak = Math.max(peak, ++now)
        await tick()
        now--
        return true
      },
    }
    const all = await Promise.all(Array.from({ length: 20 }, () => q.push(slow)))
    expect(all.every(Boolean)).toBe(true)
    expect(peak).toBe(3)
  })

  it('retries a failure with doubling delays, then succeeds', async () => {
    const delays: number[] = []
    const q = createQueue({ baseDelay: 1000, sleep: async (ms) => void delays.push(Math.round(ms / 100) * 100) })
    const j = job([false, false, true])
    expect(await q.push(j)).toBe(true)
    expect(j.calls()).toBe(3)
    expect(delays).toHaveLength(2)
    expect(delays[1]).toBeGreaterThan(delays[0]) // exponential, jitter stays within ±25%
  })

  it('gives up after `retries` extra tries and reports failure', async () => {
    const q = createQueue({ retries: 2, sleep: async () => {} })
    const j = job([false])
    expect(await q.push(j)).toBe(false)
    expect(j.calls()).toBe(3) // first try + 2 retries
  })

  it('skips jobs whose target is gone, without running or retrying them', async () => {
    const q = createQueue({ sleep: async () => {} })
    const gone = job([true], () => false)
    expect(await q.push(gone)).toBe(false)
    expect(gone.calls()).toBe(0)
    const dies = job([false], (() => { let n = 0; return () => n++ < 2 })())
    expect(await q.push(dies)).toBe(false)
    expect(dies.calls()).toBe(1) // failed once, then the target vanished: no retry
  })

  it('a backing-off job does not hold a slot', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const q = createQueue({ concurrency: 1, baseDelay: 1, sleep: () => gate })
    const flaky = job([false, true])
    const p1 = q.push(flaky)
    const other = job([true])
    const p2 = q.push(other)
    expect(await p2).toBe(true) // ran while flaky was waiting out its delay
    release()
    expect(await p1).toBe(true)
  })

  it('a failure halves the allowed concurrency for everyone; clean streaks win it back', async () => {
    const states: { limit: number; backingOff: number }[] = []
    const q = createQueue({ concurrency: 6, sleep: async () => {}, onChange: (s) => states.push({ ...s }) })
    expect(q.limit).toBe(6)
    await q.push(job([false, true])) // one failure then success
    expect(Math.min(...states.map((s) => s.limit))).toBe(3) // 6 -> 3
    await q.push(job([false, true]))
    expect(Math.min(...states.map((s) => s.limit))).toBe(1) // 3 -> 1 (floor(3/2))
    expect(q.limit).toBeLessThan(6)
    // recovers: 3 clean loads per slot back
    for (let i = 0; i < 30; i++) await q.push(job([true]))
    expect(q.limit).toBe(6)
  })

  it('never drops below 1, so a fully throttled queue still makes progress', async () => {
    const q = createQueue({ concurrency: 4, retries: 5, sleep: async () => {} })
    for (let i = 0; i < 4; i++) await q.push(job([false, false, true]))
    expect(q.limit).toBeGreaterThanOrEqual(1)
  })

  it('reports loads waiting to retry, so the UI can say what is happening', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const seen: number[] = []
    const q = createQueue({ sleep: () => gate, onChange: (s) => seen.push(s.backingOff) })
    const p = q.push(job([false, true]))
    await tick()
    expect(q.backingOff).toBe(1)
    release()
    expect(await p).toBe(true)
    expect(q.backingOff).toBe(0)
    expect(Math.max(...seen)).toBe(1)
    expect(seen[seen.length - 1]).toBe(0)
  })

  it('a cancelled load frees its slot without counting as a failure or being retried', async () => {
    const q = createQueue({ concurrency: 4, sleep: async () => {} })
    const j = job(['cancelled'])
    expect(await q.push(j)).toBe(false)
    expect(j.calls()).toBe(1) // not retried
    expect(q.limit).toBe(4) // no penalty
    expect(q.running).toBe(0)
  })
})
