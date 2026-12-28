import { afterEach, describe, expect, it } from 'vitest'
import { startCollector, type Collector } from '../src/collector/server.js'
import { SemanticStore } from '../src/collector/semantic.js'

function point(sessionId: string, sequence = 1, timestamp = 100) {
  return JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: 'predictboard', sessionId, id: `${sessionId}-${sequence}`,
    previousId: sequence > 1 ? `${sessionId}-${sequence - 1}` : null, sequence, timestamp, reason: sequence > 1 ? 'navigation' : 'initial',
    state: { route: '/markets', components: [] },
  })
}

let db: SemanticStore | undefined
let collector: Collector | undefined
afterEach(async () => {
  await collector?.close()
  db?.close()
  collector = undefined
  db = undefined
})

describe('semantic sessions: people, automated browsers and our own checks', () => {
  it('marks a session an automated browser recorded and filters the index by it; a person stays unmarked', async () => {
    db = new SemanticStore(':memory:')
    await db.append(point('person'))
    await db.append(point('bot'), undefined, true)
    // The mark is the session's: a later checkpoint without it does not make the session a person.
    await db.append(point('bot', 2, 101))
    const by = Object.fromEntries((await db.sessionIndex({ offset: 0 })).sessions.map((s) => [s.sessionId, s.source]))
    expect(by).toEqual({ person: null, bot: 'automated' })
    expect((await db.sessionIndex({ offset: 0, traffic: 'people' })).sessions.map((s) => s.sessionId)).toEqual(['person'])
    expect((await db.sessionIndex({ offset: 0, traffic: 'automated' })).sessions.map((s) => s.sessionId)).toEqual(['bot'])
  })

  it('validates without storing: parse is append without the write', async () => {
    db = new SemanticStore(':memory:')
    expect(db.parse(point('check')).sessionId).toBe('check')
    expect(() => db!.parse('{"not":"a checkpoint"}')).toThrow('invalid semantic checkpoint')
    expect((await db.sessionIndex({ offset: 0 })).sessions).toEqual([])
  })

  it('does not keep what a check run recorded, answers it like a stored one, and marks automated browsers', async () => {
    db = new SemanticStore(':memory:')
    collector = await startCollector({ port: 0, semantic: db, uiDir: false })
    const post = (body: string, headers: Record<string, string> = {}) =>
      fetch(collector!.url + '/api/semantic/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })
    expect((await post(point('person'))).status).toBe(201)
    // A check run: every checkpoint of the session is accepted (the recorder carries on) and none is kept.
    const check = { 'x-observe-check': encodeURIComponent('site tour') }
    const first = await post(point('tour'), check)
    expect(first.status).toBe(202)
    expect(await first.json()).toMatchObject({ sessionId: 'tour', sequence: 1 })
    expect((await post(point('tour', 2, 101), check)).status).toBe(202)
    // Still validated: a broken checkpoint is refused, check or not.
    expect((await post('{"not":"a checkpoint"}', check)).status).toBe(400)
    expect((await post(point('bot'), { 'x-observe-automated': '1' })).status).toBe(201)
    const index = async (traffic?: string) => {
      const res = await fetch(collector!.url + '/api/semantic/session-index' + (traffic ? `?traffic=${traffic}` : ''))
      return { status: res.status, body: (await res.json()) as { sessions?: { sessionId: string; source: string | null }[] } }
    }
    expect((await index()).body.sessions?.map((s) => s.sessionId).sort()).toEqual(['bot', 'person'])
    expect((await index('people')).body.sessions?.map((s) => s.sessionId)).toEqual(['person'])
    expect((await index('automated')).body.sessions).toMatchObject([{ sessionId: 'bot', source: 'automated' }])
    expect((await index('robots')).status).toBe(400)
  })
})
