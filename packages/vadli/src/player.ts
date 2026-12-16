export interface SoundtrackTrack {
  title: string
  artist: string
  artwork?: string
  /** A playable audio file (Apple's 30-second previews are plain .m4a files). */
  preview: string
}

/** The little bit of HTMLAudioElement the player uses, so tests can drive it without a browser. */
export interface AudioLike {
  src: string
  paused: boolean
  play(): Promise<void>
  pause(): void
  addEventListener(type: 'ended' | 'error' | 'playing' | 'pause' | 'play', fn: () => void): void
  removeEventListener(type: 'ended' | 'error' | 'playing' | 'pause' | 'play', fn: () => void): void
}

export interface PlayerState {
  playing: boolean
  track: SoundtrackTrack | null
  /** Set when too many tracks in a row would not play. */
  failed: boolean
}

export interface PlayerOptions {
  shuffle?: boolean
  audio?: AudioLike
  random?: () => number
  /** Give up after this many unplayable tracks in a row. Default 5. */
  maxFailures?: number
  onChange?: (state: PlayerState) => void
}

function shuffled(n: number, random: () => number, avoidFirst = -1): number[] {
  const a = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  // Don't start a new round with the track that just finished.
  if (n > 1 && a[0] === avoidFirst) [a[0], a[1]] = [a[1], a[0]]
  return a
}

/**
 * Plays a list of tracks one after another through a single audio element. Starting it must happen inside a
 * click (browsers refuse to start sound otherwise); after that it moves on by itself, which they allow because
 * the same element was already started by the user. A track that fails is skipped, and it gives up only after
 * several failures in a row.
 */
export function createPlayer(tracks: SoundtrackTrack[], options: PlayerOptions = {}) {
  const audio: AudioLike = options.audio ?? (new Audio() as unknown as AudioLike)
  const random = options.random ?? Math.random
  const shuffle = options.shuffle ?? true
  const maxFailures = options.maxFailures ?? 5
  let order = shuffle ? shuffled(tracks.length, random) : tracks.map((_, i) => i)
  let pos = -1 // nothing loaded yet
  let failures = 0
  let failed = false
  let loadSeq = 0 // which load a pending play() belongs to

  const current = () => (pos >= 0 ? tracks[order[pos]] : null)
  const state = (): PlayerState => ({ playing: !audio.paused && !!current(), track: current(), failed })
  const emit = () => options.onChange?.(state())

  function load(next: number) {
    pos = next
    audio.src = tracks[order[pos]].preview
    attempt()
    emit()
  }

  /**
   * play() on what's loaded. Not awaited before returning: it has to run synchronously inside the user's click.
   * A play() that is cut short by a newer load (Next tapped while a track is still loading) rejects with AbortError;
   * that is us moving on, not the track failing, so it must not count (it used to cascade into giving up).
   */
  function attempt() {
    const mine = ++loadSeq
    void audio.play().catch((e: { name?: string } | undefined) => {
      if (mine !== loadSeq || e?.name === 'AbortError') return
      onTrouble()
    })
  }

  function advance() {
    if (!tracks.length) return
    if (pos + 1 >= order.length) {
      order = shuffle ? shuffled(tracks.length, random, order[pos]) : order
      load(0)
    } else load(pos + 1)
  }

  function onTrouble() {
    failures++
    if (failures >= maxFailures) {
      failed = true
      audio.pause()
      emit()
    } else advance()
  }

  const onEnded = () => advance()
  const onError = () => onTrouble()
  const onPlaying = () => {
    failures = 0
    failed = false
    emit()
  }
  const onPauseOrPlay = () => emit()
  audio.addEventListener('ended', onEnded)
  audio.addEventListener('error', onError)
  audio.addEventListener('playing', onPlaying)
  audio.addEventListener('pause', onPauseOrPlay)
  audio.addEventListener('play', onPauseOrPlay)

  return {
    get state() {
      return state()
    },
    /** Play / pause. The first play starts the first track. */
    toggle() {
      if (!tracks.length) return
      if (pos < 0 || failed) {
        failures = 0
        failed = false
        load(pos < 0 ? 0 : Math.max(pos, 0))
      } else if (audio.paused) attempt()
      else audio.pause()
    },
    next() {
      if (!tracks.length) return
      failures = 0
      advance()
    },
    pause() {
      if (!audio.paused) audio.pause()
    },
    destroy() {
      audio.pause()
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('pause', onPauseOrPlay)
      audio.removeEventListener('play', onPauseOrPlay)
      audio.src = ''
    },
  }
}
