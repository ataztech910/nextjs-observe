import { describe, expect, it } from 'vitest'
import type { Block } from '../src/boards/spec.js'
import { delta, effectiveSize, formatMs, formatValue, goalDelta, gridPlace, noteParts, stepWords, SUGGESTIONS, titleFrom, turnAlert } from '../ui/src/lib/boards.js'

const stat = (unit: 'ms' | 'ratio' | 'count', value: number | null, previous: number | null) => ({ kind: 'operation' as const, metric: 'p95' as const, unit, value, previous, count: 1 })

describe('a block, as the board shows it', () => {
  it('formats durations, rates and counts, and a missing number as a dash', () => {
    expect([formatValue('ms', 1250), formatValue('ratio', 0.1234), formatValue('count', 12345), formatValue('ms', null)]).toEqual(['1.25s', '12.3%', '12,345', '—'])
  })

  it('keeps long durations short: minutes and hours instead of thousands of seconds', () => {
    expect([formatMs(4.2), formatMs(950), formatMs(59_000), formatMs(1_005_230), formatMs(4_574_900)]).toEqual(['4.20ms', '950ms', '59.00s', '16.8 min', '1.3 h'])
    expect(formatValue('ms', 1_005_230)).toBe('16.8 min')
  })

  it('calls slower and more errors worse, faster better, and gives a count no verdict', () => {
    expect(delta(stat('ms', 300, 200))).toEqual({ text: '+50%', worse: true })
    expect(delta(stat('ms', 100, 200))).toEqual({ text: '-50%', worse: false })
    expect(delta(stat('ratio', 0.15, 0.05))).toEqual({ text: '+10 pp', worse: true })
    expect(delta(stat('ratio', 0.05, 0.05))).toEqual({ text: '±0 pp', worse: null })
    expect(delta(stat('count', 300, 200))).toEqual({ text: '+50%', worse: null })
    expect(delta(stat('ms', 300, null))).toBeNull()
    expect(delta(stat('ms', 300, 0))).toBeNull()
    expect(delta(stat('ms', null, 200))).toBeNull()
  })

  it('shifts a block’s size by the board’s scale, within S…XL', () => {
    const block = (size?: 'S' | 'M' | 'L' | 'XL') => ({ style: size ? { size } : undefined }) as Pick<Block, 'style'>
    expect([effectiveSize(block(), 'M'), effectiveSize(block(), 'L'), effectiveSize(block('XL'), 'XL'), effectiveSize(block('S'), 'S'), effectiveSize(block('L'), 'S')]).toEqual(['M', 'L', 'XL', 'S', 'M'])
  })

  it('places a block on the 12-column grid by its layout', () => {
    expect(gridPlace({ x: 3, y: 2, w: 6, h: 4 })).toEqual({ '--col': '4 / span 6', '--row': '3 / span 4' })
  })

  it('links the trace a pinned finding names, and only a trace path', () => {
    const id = 'e3'.repeat(16)
    expect(noteParts(`render took 900 of 1000 ms — /traces/${id}`)).toEqual([{ text: 'render took 900 of 1000 ms — ' }, { traceId: id }])
    expect(noteParts('see /traces/abc and https://evil.example/traces/x')).toEqual([{ text: 'see /traces/abc and https://evil.example/traces/x' }])
  })

  it('names a new board after its first request, cut at a word', () => {
    expect(titleFrom('Checkout latency\nand more')).toBe('Checkout latency')
    const long = titleFrom('The slowest pages and API routes in the last hour, with their errors and versions')
    expect(long).toBe('The slowest pages and API routes in the last hour, with…')
    expect(titleFrom('x'.repeat(80))).toBe('x'.repeat(60) + '…')
  })

  it('says in words what the builder is doing, and offers short starting points', () => {
    expect([stepWords('add_blocks'), stepWords('preview_source'), stepWords('something_new')]).toEqual(['Adding blocks…', 'Looking at the data…', 'Working…'])
    for (const s of SUGGESTIONS) expect(s.length).toBeLessThanOrEqual(80)
  })
})

describe('the board chat alert', () => {
  const line = (role: string, atMs: number) => ({ role, text: `${role} ${atMs}`, atMs })
  const [u1, a1, u2, a2] = [line('user', 1), line('assistant', 2), line('user', 3), line('assistant', 4)]
  it('a failure the builder wrote into the history is shown there only', () => {
    expect(turnAlert('The model provider rejected the API key', a1, [u1, a1, u2, a2])).toBeUndefined()
    expect(turnAlert('rejected', undefined, [u2, a2])).toBeUndefined()
  })
  it('a full history drops its oldest lines, and the turn is still told apart', () => {
    const [u3, a3] = [line('user', 5), line('assistant', 6)]
    expect(turnAlert('rejected', a2, [u2, a2, u3, a3])).toBeUndefined()
    expect(turnAlert('busy', a2, [u2, a2, u3])).toBe('busy')
  })
  it('a failure that is not in the history gets the alert', () => {
    expect(turnAlert('busy', a1, [u1, a1, u2])).toBe('busy')
    expect(turnAlert('network error', a1, [u1, a1])).toBe('network error')
    expect(turnAlert(undefined, a1, [u1, a1, u2, a2])).toBeUndefined()
  })
})

describe('a goal number on a board', () => {
  it('calls more conversions better', () => {
    expect(delta({ unit: 'ratio', value: 0.3, previous: 0.2 }, 'higher')).toEqual({ text: '+10 pp', worse: false })
    expect(delta({ unit: 'count', value: 50, previous: 100 }, 'higher')).toEqual({ text: '-50%', worse: true })
    expect(delta({ unit: 'count', value: 50, previous: 100 })).toEqual({ text: '-50%', worse: null })
    expect(goalDelta({ unit: 'ratio', value: 0.214, previous: 0.5 }, 2)).toEqual({ text: '-28.6 pp (vs 2 visits)', worse: null })
    expect(goalDelta({ unit: 'ratio', value: 0.3, previous: 0.2 }, 40)).toEqual({ text: '+10 pp', worse: false })
  })
})

describe('chart scale', () => {
  it('maps time across and values up from zero, a little above the largest; a rate stays under 100 %', async () => {
    const { chartScale } = await import('../ui/src/lib/boards.js')
    const scale = chartScale({ unit: 'ms', fromMs: 0, toMs: 100, lines: [{ points: [{ v: 100 }, { v: 50 }] }] }, { width: 1000, height: 200 })
    expect(scale.max).toBeCloseTo(115)
    expect([scale.x(0), scale.x(50), scale.x(100)]).toEqual([0, 500, 1000])
    expect(scale.y(0)).toBe(200)
    expect(scale.y(115)).toBeCloseTo(0)
    expect(chartScale({ unit: 'ratio', fromMs: 0, toMs: 1, lines: [{ points: [{ v: 0.95 }] }] }, { width: 1, height: 1 }).max).toBe(1)
    expect(chartScale({ unit: 'count', fromMs: 0, toMs: 1, lines: [{ points: [] }] }, { width: 1, height: 1 }).max).toBe(1)
    expect(chartScale({ unit: 'count', fromMs: 0, toMs: 1, lines: [{ points: [{ v: 10 }] }] }, { width: 1, height: 1 }).max).toBe(12)
  })
})

describe('overview boards', () => {
  it('the page and the server agree on how many boards the Overview tab holds', async () => {
    const ui = await import('../ui/src/lib/boards.js')
    const server = await import('../src/boards/store.js')
    expect(ui.MAX_HOME_BOARDS).toBe(server.MAX_HOME_BOARDS)
  })
})
