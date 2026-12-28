import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SemanticStore } from '../dist/collector/semantic.js'
import { SqliteStorage } from '../dist/collector/sqlite-storage.js'
import { migrateSqliteTracesTo } from '../dist/collector/migrate-traces.js'
import { decodeOtlpMetrics } from '../dist/collector/metric-decode.js'
import { startCollector } from '../dist/collector/index.js'

export async function exerciseExternalStorage(engine, connect) {
  const directory = await mkdtemp(join(tmpdir(), 'observe-ch-test-'))
  const nowMs = Date.now()
  const day = 86_400_000
  const sqlitePath = join(directory, 'spans.sqlite')
  const semantic = new SemanticStore(join(directory, 'sessions.sqlite'))
  const sqlite = new SqliteStorage(sqlitePath, { now: () => nowMs, retentionDays: 180 })
  let target
  let collector

  try {
    const size = Number(process.env.OBSERVE_OVERVIEW_BENCHMARK_SPANS ?? 2000)
    for (let offset = 0; offset < size; offset += 1000) {
      await sqlite.insertSpans(Array.from({ length: Math.min(1000, size - offset) }, (_, n) => {
        const index = offset + n
        const traceId = (Math.floor(index / 3) + 1).toString(16).padStart(32, '0')
        const spanId = (index + 1).toString(16).padStart(16, '0')
        return {
          traceId, spanId, parentSpanId: index % 3 ? (index - index % 3 + 1).toString(16).padStart(16, '0') : null,
          service: index % 2 ? 'web' : 'worker', serviceVersion: index % 2 ? 'v2' : 'v1',
          name: `GET /route-${index % 10}`, kind: index % 3 ? 'internal' : 'server',
          startTimeMs: nowMs - (Math.floor(index / 3) % 100) * day - (index % 11) * 100,
          durationMs: index % 500 + 0.125, status: index % 7 === 0 ? 'error' : 'unset', statusMessage: null,
          attributes: { 'http.response.status_code': [200, '404', 500, true, 'unknown', null][index % 6] },
          resource: { 'service.instance.id': `process-${index % 17}` }, scope: 'test', events: [],
        }
      }))
    }
    assert.deepEqual(await migrateSqliteTracesTo(sqlitePath, 180, connect), { read: size, copied: size })
    target = await connect()
    assert.equal(await target.count(), size)
    if (size <= 2000) assert.deepEqual(await migrateSqliteTracesTo(sqlitePath, 180, connect), { read: size, copied: 0 })
    const filter = { service: 'web', operation: '/ROUTE-', limit: 50 }
    assert.deepEqual(await target.queryTraces(filter), await sqlite.queryTraces(filter))
    const [trace] = await target.queryTraces({ ...filter, hasError: true, minDurationMs: 200 })
    assert.ok(trace)
    assert.deepEqual(await target.getTrace(trace.traceId), await sqlite.getTrace(trace.traceId))
    assert.deepEqual(await target.getOperationStats({ byVersion: true, hideColdStarts: true }),
      await sqlite.getOperationStats({ byVersion: true, hideColdStarts: true }))

    for (const windowDays of [30, 90]) {
      const query = { nowMs, windowMs: windowDays * day, buckets: 60, service: 'web', endExclusive: true }
      const before = performance.now()
      const result = await target.getOverview(query)
      const backendMs = Math.round(performance.now() - before)
      assert.deepEqual(result, await sqlite.getOverview(query))
      console.log(JSON.stringify({ engine, spans: size, windowDays, backendMs }))
    }
    const rawMetrics = { resourceMetrics: [{
      resource: { attributes: [{ key: 'service.name', value: { stringValue: 'web' } }] },
      scopeMetrics: [{ metrics: [{ name: 'active', gauge: { dataPoints: [{ timeUnixNano: String(BigInt(nowMs) * 1_000_000n), asInt: '9007199254740993' }] } }] }],
    }] }
    const metrics = decodeOtlpMetrics(rawMetrics)
    await target.metrics.insertMetrics(metrics)
    await target.metrics.insertMetrics(metrics)
    const conflicting = structuredClone(rawMetrics)
    conflicting.resourceMetrics[0].scopeMetrics[0].metrics[0].gauge.dataPoints[0].asInt = '7'
    await assert.rejects(target.metrics.insertMetrics(decodeOtlpMetrics(conflicting)), /conflicting metric point/)
    await target.close()
    target = await connect()
    const metric = await target.metrics.queryMetrics({ name: 'active', service: 'web', fromMs: nowMs - 1 })
    assert.equal(metric.total, 1)
    assert.equal(metric.points[0].point.asInt, '9007199254740993')
    const candidate = (await target.queryTraces({ limit: 1 }))[0]
    await semantic.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'web', appVersion: 'v1', sessionId: 'demo-visit', id: 'demo-start',
      previousId: null, sequence: 1, timestamp: nowMs - 1000, reason: 'initial',
      state: { route: '/complete', components: [] }, traceId: candidate.traceId,
    }))
    const goal = await semantic.goals.create({ app: 'web', kind: 'page', name: 'Completed', conditions: [{ on: 'route', op: 'equals', value: '/complete' }] })
    collector = await startCollector({ port: 0, storage: target, metricStorage: target.metrics, semantic })
    const started = performance.now()
    const [overview, health] = await Promise.all([
      fetch(collector.url + `/api/overview?windowMs=${90 * day}`).then(async (response) => {
        assert.equal(response.status, 200)
        return response.json()
      }),
      fetch(collector.url + '/health').then(async (response) => {
        const elapsedMs = Math.round(performance.now() - started)
        assert.equal(response.status, 200)
        return { ...(await response.json()), elapsedMs }
      }),
    ])
    assert.ok(overview.requests.total)
    assert.equal(health.spans, size)
    const linked = await fetch(collector.url + `/api/analytics/goals/${goal.id}/traces?fromMs=${nowMs - day}&toMs=${nowMs}`)
    assert.equal(linked.status, 200)
    const { cohorts } = await linked.json()
    assert.equal(cohorts.find((cohort) => cohort.cohort === 'unknown').sessions, 0)
    console.log(JSON.stringify({ engine, healthDuringOverviewMs: health.elapsedMs, migratedSpans: size, paginatedTraces: true }))
  } finally {
    await collector?.close()
    await target?.close()
    sqlite.close()
    semantic.close()
    await rm(directory, { recursive: true, force: true })
  }
}
