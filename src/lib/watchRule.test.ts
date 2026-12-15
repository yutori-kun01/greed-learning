import { describe, it, expect } from 'vitest'
import { hasWaitedLongEnough, requiredWatchSeconds } from './watchRule'

describe('requiredWatchSeconds', () => {
  it('is half a known-length video we can frame, rounded up', () => {
    expect(requiredWatchSeconds({ videoUrl: 'https://youtu.be/dQw4w9WgXcQ', duration: 601 })).toBe(301)
  })
  it('is 0 without a frameable video or a known length', () => {
    expect(requiredWatchSeconds({ videoUrl: null, duration: 600 })).toBe(0)
    expect(requiredWatchSeconds({ videoUrl: 'https://example.com/video.mp4', duration: 600 })).toBe(0)
    expect(requiredWatchSeconds({ videoUrl: 'https://youtu.be/dQw4w9WgXcQ', duration: 0 })).toBe(0)
    expect(requiredWatchSeconds({ videoUrl: 'https://youtu.be/dQw4w9WgXcQ', duration: null })).toBe(0)
  })
})

describe('hasWaitedLongEnough', () => {
  const now = Date.parse('2026-12-15T12:00:00Z')
  it('passes once the required seconds have elapsed since opening', () => {
    expect(hasWaitedLongEnough('2026-12-15T11:55:00Z', 300, now)).toBe(true)
    expect(hasWaitedLongEnough('2026-12-15T11:55:01Z', 300, now)).toBe(false)
  })
  it('fails without an opening time or with an unreadable one', () => {
    expect(hasWaitedLongEnough(null, 300, now)).toBe(false)
    expect(hasWaitedLongEnough('not a date', 300, now)).toBe(false)
  })
  it('always passes when nothing is required', () => {
    expect(hasWaitedLongEnough(null, 0, now)).toBe(true)
  })
})
