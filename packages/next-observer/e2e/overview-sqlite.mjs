import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startCollector } from '../dist/collector/index.js'
import { SqliteStorage } from '../dist/collector/sqlite-storage.js'
import { computeOverview } from '../dist/collector/overview.js'

const directory = await mkdtemp(join(tmpdir(), 'observe-overview-'))
const nowMs = Date.now()
const day = 86_400_000
const storage = new SqliteStorage(join(directory, 'spans.sqlite'), { now: () => nowMs, retentionDays: 180 })
let collector

try {
  const size = Number(process.env.OBSERVE_OVERVIEW_BENCHMARK_SPANS ?? 4_000)
  const padding = 'x'.repeat(size > 20_000 ? 2700 : 20)
  for (let offset = 0; offset < size; offset += 1000) {
    await storage.insertSpans(Array.from({ length: Math.min(1000, size - offset) }, (_, n) => {
      const index = offset + n
      const traceId = (index + 1).toString(16).padStart(32, '0')
      return {
        traceId, spanId: traceId.slice(-16), parentSpanId: null,
        service: index % 2 ? 'web' : 'worker',
        serviceVersion: 'v1', name: `GET /route-${index % 10}`, kind: index % 5 === 0 ? 'internal' : 'server',
        startTimeMs: nowMs - (index % 100) * day - (index % 11) * 100,
        durationMs: index % 500 + 0.125, status: index % 7 === 0 ? 'error' : 'unset', statusMessage: null,
        attributes: { [index % 2 ? 'http.response.status_code' : 'http.status_code']: [200, '404', 500, true, 'unknown', null][index % 6], padding },
        resource: { 'service.instance.id': `process-${index % 3}` }, scope: 'test', events: [],
      }
    }))
  }
  for (const windowDays of [30, 90]) {
    const query = { nowMs, windowMs: windowDays * day, buckets: 60, service: 'web', endExclusive: true }
    const before = performance.now()
    const old = computeOverview(await storage.querySpans({ fromMs: nowMs - 2 * query.windowMs, toMs: nowMs,
      service: query.service, kind: 'server', limit: Number.MAX_SAFE_INTEGER }), { ...query, isColdStart: (span) => storage.isColdStart(span) })
    const baselineMs = Math.round(performance.now() - before)
    const start = performance.now()
    const result = await storage.getOverview(query)
    assert.deepEqual(result, old)
    console.log(JSON.stringify({ spans: size, windowDays, oldMs: baselineMs, workerMs: Math.round(performance.now() - start) }))
  }

  const ready = Promise.withResolvers()
  const getOverview = storage.getOverview.bind(storage)
  storage.getOverview = (query) => {
    const pending = getOverview(query)
    ready.resolve()
    return pending
  }
  collector = await startCollector({ port: 0, storage })
  const overview = fetch(collector.url + `/api/overview?windowMs=${90 * day}`).then(async (response) => {
    assert.equal(response.status, 200)
    await response.json()
  })
  await ready.promise
  const start = performance.now()
  const health = await fetch(collector.url + '/health')
  const healthMs = Math.round(performance.now() - start)
  assert.equal(health.status, 200)
  assert.equal((await health.json()).spans, size)
  await overview
  console.log(JSON.stringify({ healthDuringOverviewMs: healthMs }))
} finally {
  await collector?.close()
  storage.close()
  await rm(directory, { recursive: true, force: true })
}
