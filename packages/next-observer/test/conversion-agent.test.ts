import type { LlmRequest, LlmResponse } from '@google/adk'
import { afterEach, describe, expect, it } from 'vitest'
import { createInvestigator } from '../src/agents/investigator.js'
import { MockLlm } from '../src/agents/mock-llm.js'
import { CONVERSION_SPECIALIST, defineSpecialist } from '../src/agents/specialists.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { SemanticStore } from '../src/collector/semantic.js'

const T0 = 1_700_000_000_000
const NOW = T0 + 60_000
let store: SemanticStore | undefined
afterEach(() => {
  store?.close()
  store = undefined
})

/** The orchestrator asks conversion_agent, which calls get_goal("purchase"); keeps what get_goal returned. */
class GoalLlm extends MockLlm {
  results: unknown[] = []
  override async *generateContentAsync(request: LlmRequest): AsyncGenerator<LlmResponse, void> {
    const answered = request.contents.flatMap((c) => c.parts ?? []).flatMap((p) => (p.functionResponse ? [p.functionResponse] : []))
    const tools = Object.keys(request.toolsDict ?? {})
    const next = tools.includes('conversion_agent') ? { name: 'conversion_agent', args: { request: 'Why do people not finish the purchase?' } }
      : tools.includes('get_goal') ? { name: 'get_goal', args: { goal: 'purchase' } } : undefined
    if (next && !answered.some((r) => r.name === next.name)) {
      yield { content: { role: 'model', parts: [{ functionCall: next }] }, turnComplete: true }
      return
    }
    this.results.push(...answered.filter((r) => r.name === 'get_goal').map((r) => r.response))
    yield { content: { role: 'model', parts: [{ text: 'done' }] }, turnComplete: true }
  }
}

async function visit(s: SemanticStore, session: string, routes: string[]) {
  for (const [i, route] of routes.entries()) await s.append(JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: 'shop', appVersion: 'v1', sessionId: session, id: `${session}-${i + 1}`,
    previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: T0 + i * 100, reason: i === 0 ? 'initial' : 'navigation',
    state: { route, components: [] },
  }))
}

async function ask(goals?: () => SemanticStore['goals'] | undefined) {
  const model = new GoalLlm()
  const investigator = createInvestigator({ storage: new MemoryStorage(), model, queryOptions: { now: () => NOW }, specialists: [CONVERSION_SPECIALIST], goals })
  const { steps } = await investigator.ask('Why do people not finish the purchase?')
  return { steps: steps.map((s) => `${s.agent}:${s.tool}`), results: model.results }
}

describe('conversion_agent', () => {
  it('reports a goal with get_goal: visits, conversion and the funnel step that loses them', async () => {
    store = new SemanticStore(':memory:')
    await visit(store, 'a', ['/product/1', '/thanks'])
    await visit(store, 'b', ['/product/1'])
    await store.goals.create({ app: 'shop', kind: 'steps', name: 'Product to purchase', steps: [
      { name: 'Product', conditions: [{ on: 'route', op: 'starts', value: '/product' }] },
      { name: 'Thanks', conditions: [{ on: 'route', op: 'equals', value: '/thanks' }] },
    ] })
    const semantic = store
    const { steps, results } = await ask(() => semantic.goals)
    expect(steps).toEqual(['orchestrator:conversion_agent', 'conversion_agent:get_goal'])
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      goal: { name: 'Product to purchase', kind: 'steps', app: 'shop' }, visits: 2, converted: 1, conversion: 0.5,
      // `dropped` on a step: visits that got to the step before it but not to this one.
      steps: [{ name: 'Product', visits: 2, dropped: 0 }, { name: 'Thanks', visits: 1, dropped: 1 }],
    })
  })

  it('answers with a note when the observer records no visits', async () => {
    const { results } = await ask()
    expect(results).toEqual([{ note: 'No goals: this observer records no visits (it runs without --semantic-db).' }])
  })

  it('is a valid specialist, and projects may use get_goal too', () => {
    expect(defineSpecialist(CONVERSION_SPECIALIST).tools).toEqual(['get_goal', 'get_errors', 'get_trace'])
    expect(() => defineSpecialist({ ...CONVERSION_SPECIALIST, name: 'funnel_agent', tools: ['get_goal'] })).not.toThrow()
  })
})
