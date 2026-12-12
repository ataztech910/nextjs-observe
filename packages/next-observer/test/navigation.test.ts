import { describe, expect, it } from 'vitest'
import { showsPerformance } from '../ui/src/lib/navigation.js'

describe('the Performance tab', () => {
  it('is in the menu only when the observer keeps experiment runs or reports', () => {
    expect(showsPerformance({ runs: false, reports: false })).toBe(false)
    expect(showsPerformance(undefined)).toBe(false)
    expect(showsPerformance({ runs: true, reports: false })).toBe(true)
    expect(showsPerformance({ runs: false, reports: true })).toBe(true)
  })
})
