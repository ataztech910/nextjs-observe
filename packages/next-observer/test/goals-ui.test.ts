import { describe, expect, it } from 'vitest'
import { blankCondition, conditionWords, conversionChange, goalWords, percent } from '../ui/src/lib/goals.js'

describe('goals, as the Goals page shows them', () => {
  it('says what reaches a goal in words', () => {
    expect(conditionWords({ on: 'event', op: 'equals', value: 'market.open-venue', payload: { field: 'venue', equals: 'kalshi' } })).toBe('event is market.open-venue (venue = kalshi)')
    expect(conditionWords({ on: 'route', op: 'starts', value: '/markets/' })).toBe('page starts with /markets/')
    expect(conditionWords({ on: 'route', op: 'regex', value: '^/movers$' })).toBe('page matches /^/movers$/')
    expect(goalWords({ kind: 'any', conditions: [{ on: 'event', op: 'contains', value: 'watch' }, { on: 'route', op: 'equals', value: '/movers' }] })).toBe('event contains watch or page is /movers')
    expect(goalWords({ kind: 'depth', depth: 4 })).toBe('4 pages or more in a visit')
  })

  it('shows a rate as a percentage, the change in points (more is better), and a dash for no visits', () => {
    expect([percent(0.3333), percent(1), percent(0), percent(null)]).toEqual(['33.3%', '100%', '0%', '—'])
    expect(conversionChange(0.12, 0.07)).toEqual({ text: '+5 pp', better: true })
    expect(conversionChange(0.07, 0.12)).toEqual({ text: '-5 pp', better: false })
    expect(conversionChange(0.1, 0.1)).toEqual({ text: '±0 pp', better: null })
    expect(conversionChange(0.1, null)).toBeNull()
    // One visit before is no baseline: the change says so and gets no verdict.
    expect(conversionChange(0.213, 1, 1)).toEqual({ text: '-78.7 pp (vs 1 visit)', better: null })
    expect(conversionChange(0.2, 0.1, 19)).toEqual({ text: '+10 pp (vs 19 visits)', better: null })
    expect(conversionChange(0.2, 0.1, 20)).toEqual({ text: '+10 pp', better: true })
  })

  it('starts a page goal with a page condition and an event goal with an event one', () => {
    expect(blankCondition('page')).toEqual({ on: 'route', op: 'equals', value: '' })
    expect(blankCondition('event')).toEqual({ on: 'event', op: 'equals', value: '' })
    expect(blankCondition('any')).toEqual({ on: 'event', op: 'equals', value: '' })
  })
})

describe('a funnel step, in words', () => {
  it('says "right at the start" instead of 0µs, and the median otherwise', async () => {
    const { stepTime } = await import('../ui/src/lib/boards.js')
    expect(stepTime(0, true)).toBe('usually right at the start of the visit')
    expect(stepTime(400, false)).toBe('usually right after the step before')
    expect(stepTime(41_580, false)).toBe('median 41.58s from the step before')
  })
})

describe('traced share', () => {
  it('is the share of visits with any trace found: 0 when the app sends no trace ids', async () => {
    const { tracedShare } = await import('../ui/src/lib/goals.js')
    const c = (errors: number, clean: number, unknown: number) => [{ cohort: 'errors' as const, sessions: errors, convertedSessions: 0, conversion: null }, { cohort: 'clean' as const, sessions: clean, convertedSessions: 0, conversion: null }, { cohort: 'unknown' as const, sessions: unknown, convertedSessions: 0, conversion: null }]
    expect(tracedShare(c(1, 2, 1))).toBe(0.75)
    expect(tracedShare(c(0, 0, 5))).toBe(0)
    expect(tracedShare(c(0, 0, 0))).toBe(0)
  })
})
