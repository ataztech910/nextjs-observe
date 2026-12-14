// Seven days of "shop" visits for `--demo --semantic-db`: what people did, recorded the way next-observe/semantic records
// it — page views and explicit actions. The story matches the demo's traces: after v2 went out two days ago, payment got
// slow, and fewer of the people who reach the checkout pay. Goals and the Conversions report have something real-looking
// to count, and the drop lines up with the regression the traces show.
import type { SemanticStore } from '../collector/semantic.js'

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

type Step = { route: string; action?: { type: string; payload: Record<string, string | number> } }

/**
 * Records the visits and, when the shop has no goals yet, three to start with. Does nothing when the shop already has
 * recorded visits (a restart on the same --semantic-db must not add another week). Returns how many visits it recorded.
 */
export function seedDemoSessions(semantic: SemanticStore, now: number = Date.now(), visits = 360): number {
  if (semantic.recordedApplications().includes(DEMO_APP)) return 0
  const rand = random(20261213)
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]
  const deployV2 = now - 2 * DAY
  // About half the people come back at least once.
  const browsers = Array.from({ length: Math.round(visits * 0.55) }, (_, i) => (i + 1).toString(16).padStart(64, 'd'))
  for (let n = 0; n < visits; n++) {
    const start = now - 7 * DAY + Math.floor(rand() * (7 * DAY - 10 * 60_000))
    const version = start < deployV2 ? 'v1' : 'v2'
    const product = pick([1, 2, 3, 4, 5, 7, 9])
    const steps: Step[] = [{ route: rand() < 0.7 ? '/' : `/products/${product}` }]
    if (steps[0].route === '/' && rand() < 0.35) steps.push({ route: '/products' })
    if (steps[0].route === '/' && rand() < 0.7) steps.push({ route: `/products/${product}` })
    const onProduct = steps.some((s) => s.route.startsWith('/products/'))
    if (onProduct && rand() < 0.42) {
      steps.push({ route: `/products/${product}`, action: { type: 'cart.add', payload: { label: `Added product ${product} to the cart`, productId: product } } })
      if (rand() < 0.72) {
        steps.push({ route: '/checkout' })
        // The demo's v2 regression: payment takes seconds, and many give up or fail.
        const paid = rand() < (version === 'v1' ? 0.86 : 0.58)
        steps.push(paid
          ? { route: '/checkout', action: { type: 'checkout.paid', payload: { label: 'Paid for the order', total: 20 + product * 7 } } }
          : { route: '/checkout', action: { type: 'checkout.pay-failed', payload: { label: 'Payment did not go through' } } })
        if (paid && rand() < 0.5) steps.push({ route: '/orders/thank-you' })
      }
    }
    const session = `demo-visit-${n + 1}`
    let at = start
    steps.forEach((step, i) => {
      semantic.append(JSON.stringify({
        schema: 'next-observer/semantic-checkpoint@1', app: DEMO_APP, appVersion: version, sessionId: session, id: `${session}-${i + 1}`,
        previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: at,
        reason: i === 0 ? 'initial' : step.action ? 'action' : 'navigation',
        state: { route: step.route, components: [] }, ...(step.action ? { action: step.action } : {}),
      }), pick(browsers))
      at += 4_000 + Math.floor(rand() * 50_000)
    })
  }
  if (semantic.goals.list(DEMO_APP, true).length === 0) {
    semantic.goals.create({ app: DEMO_APP, kind: 'page', name: 'Viewed a product', conditions: [{ on: 'route', op: 'starts', value: '/products/' }] })
    semantic.goals.create({ app: DEMO_APP, kind: 'event', name: 'Added to cart', conditions: [{ on: 'event', op: 'equals', value: 'cart.add' }] })
    semantic.goals.create({ app: DEMO_APP, kind: 'event', name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'checkout.paid' }] })
    semantic.goals.create({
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
