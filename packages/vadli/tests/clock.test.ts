import { describe, expect, it } from 'vitest'
import { clock } from '../src/clock'

describe('clock', () => {
  it('shows a short clip as m:ss', () => {
    expect(clock(3)).toBe('0:03')
    expect(clock(9.6)).toBe('0:10') // rounds
    expect(clock(75)).toBe('1:15')
    expect(clock(600)).toBe('10:00')
  })
  it('adds hours only when there are some', () => {
    expect(clock(3599)).toBe('59:59')
    expect(clock(3700)).toBe('1:01:40')
  })
  it('does not break on nonsense', () => {
    expect(clock(-5)).toBe('0:00')
    expect(clock(Number.NaN)).toBe('0:00')
    expect(clock(Infinity)).toBe('0:00')
  })
})
