// In-memory StorageAdapter: zero setup for `next-observer dev` and tests. Oldest spans are evicted past maxSpans.
import type {
  NormalizedSpan,
  OperationFilter,
  OperationStats,
  SeriesFilter,
  SeriesPoint,
  ServiceInfo,
  SpanFilter,
  StorageAdapter,
  TraceFilter,
  TraceSummary,
} from './types.js'
import { isFrameworkSpan } from './framework.js'
import { firstRequestKey, nameMatches, operationKey, operationStats, seriesOf, summarize, waterfall } from './span-aggregates.js'

export { percentile } from './span-aggregates.js'

export interface MemoryStorageOptions {
  /** Default 100_000. */
  maxSpans?: number
}

export class MemoryStorage implements StorageAdapter {
  private readonly spans: NormalizedSpan[] = []
  private readonly byId = new Set<string>()
  private readonly byTrace = new Map<string, NormalizedSpan[]>()
  // Earliest server span per (service, instance, route). Kept after eviction so a later request never becomes "cold".
  private readonly firstRequests = new Map<string, NormalizedSpan>()
  private readonly maxSpans: number
  private evicted = false

  constructor(options: MemoryStorageOptions = {}) {
    this.maxSpans = options.maxSpans ?? 100_000
  }

  async insertSpans(spans: NormalizedSpan[]): Promise<void> {
    await this.insertSpansOnce(spans)
  }

  /** First completed observation wins while retained. No await between identity check and insert. */
  async insertSpansOnce(spans: NormalizedSpan[]): Promise<NormalizedSpan[]> {
    const inserted: NormalizedSpan[] = []
    for (const span of spans) {
      const identity = `${span.traceId}\u0000${span.spanId}`
      if (this.byId.has(identity)) continue
      this.byId.add(identity)
      inserted.push(span)
      this.spans.push(span)
      const key = firstRequestKey(span)
      if (key) {
        const first = this.firstRequests.get(key)
        // Batches arrive out of order: an earlier request replaces the one seen first.
        if (!first || span.startTimeMs < first.startTimeMs) this.firstRequests.set(key, span)
      }
      const trace = this.byTrace.get(span.traceId)
      if (trace) trace.push(span)
      else this.byTrace.set(span.traceId, [span])
    }
    while (this.spans.length > this.maxSpans) {
      this.evicted = true
      const evicted = this.spans.shift()!
      this.byId.delete(`${evicted.traceId}\u0000${evicted.spanId}`)
      const trace = this.byTrace.get(evicted.traceId)!
      trace.splice(trace.indexOf(evicted), 1)
      if (trace.length === 0) this.byTrace.delete(evicted.traceId)
    }
    return inserted
  }

  async queryTraces(filter: TraceFilter = {}): Promise<TraceSummary[]> {
    const result: TraceSummary[] = []
    for (const [traceId, spans] of this.byTrace) {
      if (filter.keep && !filter.keep(traceId)) continue
      if (filter.service && !spans.some((s) => s.service === filter.service)) continue
      if (filter.operation && !spans.some((s) => (filter.exactOperation ? s.name === filter.operation : nameMatches(s.name, filter.operation!)))) continue
      const summary = summarize(traceId, spans)
      if (spans.some((s) => this.isColdStart(s))) summary.coldStart = true
      if (filter.hasError !== undefined && summary.errorCount > 0 !== filter.hasError) continue
      if (filter.minDurationMs !== undefined && summary.durationMs < filter.minDurationMs) continue
      if (filter.fromMs !== undefined && summary.startTimeMs < filter.fromMs) continue
      if (filter.toMs !== undefined && summary.startTimeMs > filter.toMs) continue
      if (filter.before && (summary.startTimeMs > filter.before.startTimeMs ||
        (summary.startTimeMs === filter.before.startTimeMs && traceId >= filter.before.traceId))) continue
      result.push(summary)
    }
    return result.sort((a, b) => b.startTimeMs - a.startTimeMs || (b.traceId > a.traceId ? 1 : -1)).slice(0, filter.limit ?? 50)
  }

  async getTrace(traceId: string): Promise<NormalizedSpan[]> {
    return waterfall(this.byTrace.get(traceId) ?? [])
  }

  async getOperationStats(filter: OperationFilter = {}): Promise<OperationStats[]> {
    const groups = new Map<string, NormalizedSpan[]>()
    for (const s of this.spans) {
      if (filter.service && s.service !== filter.service) continue
      if (filter.operation && !nameMatches(s.name, filter.operation)) continue
      if (filter.hideFramework && isFrameworkSpan(s)) continue
      if (filter.fromMs !== undefined && s.startTimeMs < filter.fromMs) continue
      if (filter.toMs !== undefined && s.startTimeMs > filter.toMs) continue
      const key = operationKey(s, filter.byVersion)
      const group = groups.get(key)
      if (group) group.push(s)
      else groups.set(key, [s])
    }
    return operationStats(groups.values(), filter, (s) => this.isColdStart(s))
  }

  async getOperationSeries(filter: SeriesFilter): Promise<SeriesPoint[]> {
    return seriesOf(this.spans.filter((s) => s.name === filter.operation && (!filter.service || s.service === filter.service)
      && s.startTimeMs >= filter.fromMs && s.startTimeMs < filter.toMs), filter)
  }

  async querySpans(filter: SpanFilter = {}): Promise<NormalizedSpan[]> {
    const result: NormalizedSpan[] = []
    const limit = filter.limit ?? 100
    for (let i = this.spans.length - 1; i >= 0 && result.length < limit; i--) {
      const s = this.spans[i]
      if (filter.service && s.service !== filter.service) continue
      if (filter.operation && !nameMatches(s.name, filter.operation)) continue
      if (filter.hideFramework && isFrameworkSpan(s)) continue
      if (filter.kind !== undefined && s.kind !== filter.kind) continue
      if (filter.status && s.status !== filter.status) continue
      if (filter.fromMs !== undefined && s.startTimeMs < filter.fromMs) continue
      if (filter.toMs !== undefined && s.startTimeMs > filter.toMs) continue
      result.push(s)
    }
    return result
  }

  isHistoryComplete(): boolean {
    return !this.evicted
  }

  isColdStart(span: NormalizedSpan): boolean {
    const key = firstRequestKey(span)
    return key !== undefined && this.firstRequests.get(key) === span
  }

  async getServices(): Promise<ServiceInfo[]> {
    const services = new Map<string, ServiceInfo>()
    for (const s of this.spans) {
      const info = services.get(s.service) ?? { name: s.service, versions: [], spanCount: 0, lastSeenMs: 0, versionLastSeenMs: {} }
      info.spanCount++
      info.lastSeenMs = Math.max(info.lastSeenMs, s.startTimeMs)
      if (s.serviceVersion) {
        if (!info.versions.includes(s.serviceVersion)) info.versions.push(s.serviceVersion)
        info.versionLastSeenMs[s.serviceVersion] = Math.max(info.versionLastSeenMs[s.serviceVersion] ?? 0, s.startTimeMs)
      }
      services.set(s.service, info)
    }
    return [...services.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async count(): Promise<number> {
    return this.spans.length
  }
}
