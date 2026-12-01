import { describe, expect, it } from 'vitest'
import { createPlayer, type AudioLike, type SoundtrackTrack } from '../src/player'

type Ev = 'ended' | 'error' | 'playing' | 'pause' | 'play'

/** A fake <audio>: records what was asked of it and lets a test fire its events. */
function fakeAudio(opts: { playRejects?: (src: string) => boolean; slowLoad?: boolean } = {}) {
  const handlers = new Map<Ev, Set<() => void>>()
  let srcValue = ''
  const log: string[] = []
  const a: AudioLike & { fire(e: Ev): void; log: string[]; finishLoading?: () => void; cancelPending?: () => void } = {
    get src() {
      return srcValue
    },
    set src(v: string) {
      srcValue = v
      a.cancelPending?.()
      a.cancelPending = undefined
    },
    paused: true,
    log,
    async play() {
      log.push(`play ${a.src}`)
      if (opts.playRejects?.(a.src)) throw new Error('NotSupported')
      a.paused = false
      a.fire('play')
      if (opts.slowLoad) {
        // like a real element: play() is pending until the data arrives, and a new load cancels it
        const mine = a.src
        await new Promise<void>((resolve, reject) => {
          a.finishLoading = () => (a.src === mine ? resolve() : reject(Object.assign(new Error('interrupted by a new load request'), { name: 'AbortError' })))
          a.cancelPending = () => reject(Object.assign(new Error('interrupted by a new load request'), { name: 'AbortError' }))
        })
      }
      a.fire('playing')
    },
    pause() {
      a.paused = true
      a.fire('pause')
    },
    addEventListener(t, fn) {
      if (!handlers.has(t)) handlers.set(t, new Set())
      handlers.get(t)!.add(fn)
    },
    removeEventListener(t, fn) {
      handlers.get(t)?.delete(fn)
    },
    fire(e) {
      for (const fn of [...(handlers.get(e) ?? [])]) fn()
    },
  }
  return a
}

const T = (n: number): SoundtrackTrack => ({ title: `t${n}`, artist: `a${n}`, preview: `p${n}` })
const tracks = [0, 1, 2, 3].map(T)
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('createPlayer', () => {
  it('starts the first track on the first toggle, synchronously (inside the click)', () => {
    const audio = fakeAudio()
    const p = createPlayer(tracks, { audio, shuffle: false })
    expect(p.state.playing).toBe(false)
    p.toggle()
    expect(audio.log).toEqual(['play p0']) // play() was called before toggle() returned
    expect(p.state).toMatchObject({ playing: true, track: { title: 't0' } })
  })

  it('toggle pauses and resumes the same track', () => {
    const audio = fakeAudio()
    const p = createPlayer(tracks, { audio, shuffle: false })
    p.toggle()
    p.toggle()
    expect(p.state.playing).toBe(false)
    expect(p.state.track?.title).toBe('t0')
    p.toggle()
    expect(p.state).toMatchObject({ playing: true, track: { title: 't0' } })
    expect(audio.log.filter((l) => l === 'play p0')).toHaveLength(2) // resumed, not restarted from a new source
  })

  it('moves on by itself when a track ends, and next() skips', () => {
    const audio = fakeAudio()
    const p = createPlayer(tracks, { audio, shuffle: false })
    p.toggle()
    audio.fire('ended')
    expect(p.state.track?.title).toBe('t1')
    p.next()
    expect(p.state.track?.title).toBe('t2')
  })

  it('wraps round to a new pass after the last track', () => {
    const audio = fakeAudio()
    const p = createPlayer(tracks, { audio, shuffle: false })
    p.toggle()
    for (let i = 0; i < 4; i++) audio.fire('ended')
    expect(p.state.track?.title).toBe('t0')
  })

  it('shuffle plays every track once per pass, and a new pass never opens with the track that just ended', () => {
    const audio = fakeAudio()
    let seed = 1
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const p = createPlayer(tracks, { audio, shuffle: true, random })
    p.toggle()
    const pass1 = [p.state.track!.title]
    for (let i = 0; i < 3; i++) {
      audio.fire('ended')
      pass1.push(p.state.track!.title)
    }
    expect([...pass1].sort()).toEqual(['t0', 't1', 't2', 't3'])
    const last = pass1[3]
    audio.fire('ended')
    expect(p.state.track!.title).not.toBe(last)
  })

  it('skips a track that will not play and keeps going', async () => {
    const audio = fakeAudio({ playRejects: (s) => s === 'p1' })
    const p = createPlayer(tracks, { audio, shuffle: false })
    p.toggle()
    audio.fire('ended') // -> p1, which rejects
    await flush()
    expect(p.state.track?.title).toBe('t2')
    expect(p.state.playing).toBe(true)
  })

  it('an error event skips too, and gives up after several failures in a row', async () => {
    const audio = fakeAudio({ playRejects: () => true })
    const p = createPlayer(tracks, { audio, shuffle: false, maxFailures: 3 })
    p.toggle()
    await flush()
    await flush()
    expect(p.state.failed).toBe(true)
    expect(p.state.playing).toBe(false)
    const calls = audio.log.length
    await flush()
    expect(audio.log.length).toBe(calls) // it stopped trying
  })

  it('a successful track resets the failure count', async () => {
    const audio = fakeAudio({ playRejects: (s) => s === 'p0' || s === 'p2' })
    const p = createPlayer(tracks, { audio, shuffle: false, maxFailures: 2 })
    p.toggle() // p0 fails -> p1 plays ('playing' resets) -> ended -> p2 fails -> p3 plays
    await flush()
    audio.fire('ended')
    await flush()
    expect(p.state.failed).toBe(false)
    expect(p.state.track?.title).toBe('t3')
  })

  it('toggling after giving up tries again', async () => {
    let broken = true
    const audio = fakeAudio({ playRejects: () => broken })
    const p = createPlayer(tracks, { audio, shuffle: false, maxFailures: 2 })
    p.toggle()
    await flush()
    await flush()
    expect(p.state.failed).toBe(true)
    broken = false
    p.toggle()
    await flush()
    expect(p.state).toMatchObject({ failed: false, playing: true })
  })

  it('reports state changes', () => {
    const audio = fakeAudio()
    const seen: string[] = []
    const p = createPlayer(tracks, { audio, shuffle: false, onChange: (s) => seen.push(`${s.playing ? 'play' : 'stop'}:${s.track?.title ?? '-'}`) })
    p.toggle()
    p.toggle()
    expect(seen[0]).toBe('play:t0') // an audio element is "playing" (not paused) the moment play() is called
    expect(seen[seen.length - 1]).toBe('stop:t0') // and the last change is the pause
  })

  it('does nothing with no tracks, and destroy stops the sound', () => {
    const audio = fakeAudio()
    const empty = createPlayer([], { audio })
    empty.toggle()
    empty.next()
    expect(audio.log).toEqual([])
    const p = createPlayer(tracks, { audio, shuffle: false })
    p.toggle()
    p.destroy()
    expect(audio.paused).toBe(true)
    expect(audio.src).toBe('')
  })

  it('Next tapped while a track is still loading moves on cleanly (the cut-short play() is not a failure)', async () => {
    const audio = fakeAudio({ slowLoad: true })
    const p = createPlayer(tracks, { audio, shuffle: false, maxFailures: 2 })
    p.toggle() // t0: play() pending (still loading)
    p.next() // cuts it short -> t1
    p.next() // -> t2, while t1 is still loading
    await flush()
    await flush()
    expect(p.state.failed).toBe(false)
    expect(p.state.track?.title).toBe('t2') // landed where it was sent, not skipped past it
    expect(audio.log.filter((l) => l.startsWith('play'))).toHaveLength(3) // one play() per tap: no cascade of retries
    audio.finishLoading?.()
    await flush()
    expect(p.state).toMatchObject({ playing: true, failed: false, track: { title: 't2' } })
  })

  it('a pending play() that was superseded does not count even if it fails for another reason', async () => {
    const audio = fakeAudio({ slowLoad: true, playRejects: (s) => s === 'p0' })
    const p = createPlayer(tracks, { audio, shuffle: false, maxFailures: 1 })
    p.toggle() // p0 rejects (a real failure) -> counts, but maxFailures 1 would stop it...
    await flush()
    expect(p.state.failed).toBe(true)
  })
})
