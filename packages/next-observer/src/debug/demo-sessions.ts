// Seven days of "shop" visits for `--demo --semantic-db`: what people did, recorded the way next-observe/semantic records
// it — page views and explicit actions, each checkpoint with the trace of the server requests it made. The story matches
// the demo's traces: after v2 went out two days ago, payment got slow and often times out, and fewer of the people who
// reach the checkout pay; a product page whose stock check fails loses most of its add-to-carts. Goals count it, and
// their technical side (src/collector/goal-traces.ts) finds it in the traces.
import { createHash } from 'node:crypto'
import type { SemanticStore } from '../collector/semantic.js'
import type { NormalizedSpan } from '../collector/types.js'

export const DEMO_APP = 'shop'
const DAY = 86_400_000

/** A small deterministic random generator: the same visits on every machine. */
function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Request = { name: string; route: string; ms: number; status?: number; error?: string; children?: { name: string; ms: number; error?: string }[] }
type Step = { route: string; action?: { type: string; payload: Record<string, string | number> }; requests: Request[] }

const PAYMENT_TIMEOUT = 'Payment provider did not answer in time'
const INVENTORY_TIMEOUT = 'Inventory service timeout: upstream not responding'
const RECEIPT_ERROR = "Cannot read properties of undefined (reading 'email')"

const hex = (seed: string, length: number) => createHash('sha256').update(seed).digest('hex').slice(0, length)

/** The server side of one checkpoint: its requests as spans of one trace, the way a browser's traceparent joins them. */
function spansOf(traceId: string, version: string, at: number, requests: Request[]): NormalizedSpan[] {
  const spans: NormalizedSpan[] = []
  let clock = at
  requests.forEach((r, i) => {
    const base = { traceId, kind: 'server' as const, service: 'shop', serviceVersion: version, scope: 'demo', attributes: {}, resource: {}, events: [] }
    const root: NormalizedSpan = {
      ...base, spanId: hex(`${traceId}-${i}`, 16), parentSpanId: hex(`${traceId}-browser`, 16), name: r.name, startTimeMs: clock, durationMs: r.ms,
      status: r.status && r.status >= 500 ? 'error' : 'unset', statusMessage: r.status && r.status >= 500 ? r.error ?? null : null,
      attributes: { 'http.route': r.route, 'http.status_code': r.status ?? 200 },
    }
    spans.push(root)
    ;(r.children ?? []).forEach((c, j) => spans.push({
      ...base, kind: 'internal', spanId: hex(`${traceId}-${i}-${j}`, 16), parentSpanId: root.spanId, name: c.name, startTimeMs: clock + 2, durationMs: c.ms,
      status: c.error ? 'error' : 'unset', statusMessage: c.error ?? null,
      events: c.error ? [{ name: 'exception', timeMs: clock + 2 + c.ms, attributes: { 'exception.message': c.error } }] : [],
    }))
    clock += r.ms + 5
  })
  return spans
}

/**
 * Records the visits and, when the shop has no goals yet, four to start with. Does nothing when the shop already has
 * recorded visits (a restart on the same --semantic-db must not add another week). With `spans`, the server spans of
 * every visit are added to it, for the caller to store. Returns how many visits it recorded.
 */
export async function seedDemoSessions(semantic: SemanticStore, now: number = Date.now(), visits = 360, spans?: NormalizedSpan[]): Promise<number> {
  if ((await semantic.recordedApplications()).includes(DEMO_APP)) return 0
  const rand = random(20261213)
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]
  const between = (low: number, high: number) => Math.round(low + rand() * (high - low))
  const deployV2 = now - 2 * DAY
  // About half the people come back at least once.
  const browsers = Array.from({ length: Math.round(visits * 0.55) }, (_, i) => (i + 1).toString(16).padStart(64, 'd'))
  for (let n = 0; n < visits; n++) {
    const start = now - 7 * DAY + Math.floor(rand() * (7 * DAY - 10 * 60_000))
    const version = start < deployV2 ? 'v1' : 'v2'
    const product = pick([1, 2, 3, 4, 5, 7, 9])
    const page = (route: string, pattern: string, extra: Request[] = []): Step => ({ route, requests: [{ name: `GET ${pattern}`, route: pattern, ms: between(40, 120) }, ...extra] })
    const productPage = () => {
      const stockFails = rand() < 0.12
      return { step: page(`/products/${product}`, '/products/[id]', [{ name: 'GET /api/inventory/[id]', route: '/api/inventory/[id]', ms: stockFails ? between(2000, 3000) : between(10, 30), ...(stockFails ? { status: 500, error: INVENTORY_TIMEOUT } : {}) }]), stockFails }
    }
    const steps: Step[] = []
    let stockFails = false
    if (rand() < 0.7) {
      steps.push(page('/', '/'))
      if (rand() < 0.35) steps.push(page('/products', '/products', [{ name: 'GET /api/products', route: '/api/products', ms: between(100, 160) }]))
      if (rand() < 0.7) {
        const p = productPage()
        steps.push(p.step)
        stockFails = p.stockFails
      }
    } else {
      const p = productPage()
      steps.push(p.step)
      stockFails = p.stockFails
    }
    const onProduct = steps.some((s) => s.route.startsWith('/products/'))
    // Without a stock answer the button says "unavailable": few add to the cart.
    if (onProduct && rand() < (stockFails ? 0.08 : 0.45)) {
      steps.push({ route: `/products/${product}`, action: { type: 'cart.add', payload: { label: `Added product ${product} to the cart`, productId: product } }, requests: [{ name: 'POST /api/cart', route: '/api/cart', ms: between(25, 60) }] })
      if (rand() < 0.72) {
        steps.push(page('/checkout', '/checkout'))
        // The demo's v2 regression: payment takes seconds and often times out; v2's receipt email also breaks for guests.
        const paid = rand() < (version === 'v1' ? 0.86 : 0.58)
        const guest = rand() < 0.3
        const charge = version === 'v1' ? between(160, 300) : between(1400, 2500)
        steps.push(paid
          ? {
            route: '/checkout', action: { type: 'checkout.paid', payload: { label: 'Paid for the order', total: 20 + product * 7 } },
            requests: [{ name: 'POST /api/checkout', route: '/api/checkout', ms: charge + 20, children: [{ name: 'chargePayment', ms: charge }, ...(version === 'v2' ? [{ name: 'sendReceiptEmail', ms: 35, ...(guest ? { error: RECEIPT_ERROR } : {}) }] : [])] }],
          }
          : {
            route: '/checkout', action: { type: 'checkout.pay-failed', payload: { label: 'Payment did not go through' } },
            requests: [{ name: 'POST /api/checkout', route: '/api/checkout', ms: version === 'v1' ? between(3000, 4000) : between(8000, 10_000), status: 502, error: PAYMENT_TIMEOUT, children: [{ name: 'chargePayment', ms: version === 'v1' ? 3000 : 8000, error: PAYMENT_TIMEOUT }] }],
          })
        if (paid && rand() < 0.5) steps.push(page('/orders/thank-you', '/orders/thank-you'))
      }
    }
    // Some visitors still run a build without tracing: their visits have nothing to join.
    const traced = rand() >= 0.08
    const session = `demo-visit-${n + 1}`
    let at = start
    for (const [i, step] of steps.entries()) {
      const traceId = traced ? hex(`demo-trace-${session}-${i + 1}`, 32) : undefined
      if (traceId && spans) spans.push(...spansOf(traceId, version, at - step.requests.reduce((ms, r) => ms + r.ms + 5, 0), step.requests))
      await semantic.append(JSON.stringify({
        schema: 'next-observer/semantic-checkpoint@1', app: DEMO_APP, appVersion: version, sessionId: session, id: `${session}-${i + 1}`,
        previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: at,
        reason: i === 0 ? 'initial' : step.action ? 'action' : 'navigation',
        state: { route: step.route, components: [] }, ...(step.action ? { action: step.action } : {}), ...(traceId ? { traceId } : {}),
      }), pick(browsers))
      at += 4_000 + Math.floor(rand() * 50_000)
    }
  }
  if ((await semantic.goals.list(DEMO_APP, true)).length === 0) {
    await semantic.goals.create({ app: DEMO_APP, kind: 'page', name: 'Viewed a product', conditions: [{ on: 'route', op: 'starts', value: '/products/' }] })
    await semantic.goals.create({ app: DEMO_APP, kind: 'event', name: 'Added to cart', conditions: [{ on: 'event', op: 'equals', value: 'cart.add' }] })
    await semantic.goals.create({ app: DEMO_APP, kind: 'event', name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'checkout.paid' }] })
    await semantic.goals.create({
      app: DEMO_APP, kind: 'steps', name: 'Purchase funnel', steps: [
        { name: 'Viewed a product', conditions: [{ on: 'route', op: 'starts', value: '/products/' }] },
        { name: 'Added to cart', conditions: [{ on: 'event', op: 'equals', value: 'cart.add' }] },
        { name: 'Opened checkout', conditions: [{ on: 'route', op: 'equals', value: '/checkout' }] },
        { name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'checkout.paid' }] },
      ],
    })
  }
  return visits
}
