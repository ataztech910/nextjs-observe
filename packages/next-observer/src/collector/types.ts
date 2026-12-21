import type { Overview, OverviewQuery } from './overview.js'
import type { OtlpSpanData } from './otlp-types.js'

export type AttributeValue = string | number | boolean | null | AttributeValue[] | { [key: string]: AttributeValue }
export type Attributes = Record<string, AttributeValue>

export type SpanKindName = 'unspecified' | 'internal' | 'server' | 'client' | 'producer' | 'consumer'
export type SpanStatusName = 'unset' | 'ok' | 'error'

export interface SpanLink {
  traceId: string
  spanId: string
  traceState: string
  flags: number
  attributes: Attributes
  droppedAttributesCount: number
}

export interface SpanEvent {
  name: string
  timeMs: number
  attributes: Attributes
}

/** Storage-independent span shape — every storage adapter and every agent tool speaks this. */
export interface NormalizedSpan {
  traceId: string
  spanId: string
  parentSpanId: string | null
  name: string
  kind: SpanKindName
  service: string
  serviceVersion: string | null
  scope: string | null
  /** Unix epoch, milliseconds (fractional). */
  startTimeMs: number
  durationMs: number
  status: SpanStatusName
  statusMessage: string | null
  attributes: Attributes
  resource: Attributes
  events: SpanEvent[]
  /** Exact source timestamps, independent of the legacy epoch-ms projection. */
  startTimeUnixNano?: string
  endTimeUnixNano?: string
  links?: SpanLink[]
  /** Typed supported OTLP fields, including scope/schema, dropped counts, flags and int64/bytes tags. */
  otlp?: OtlpSpanData
}

export type TraceCursor = Pick<TraceSummary, 'traceId' | 'startTimeMs'>
export interface TracePage { traces: TraceSummary[]; nextCursor: string | null }

export interface TraceFilter {
  /** Open the next page, descending by start time and trace id. */
  before?: TraceCursor
  service?: string
  /** Case-insensitive substring match on any span name in the trace. */
  operation?: string
  /** Match `operation` as the exact span name instead — "GET /api/products" must not bring "GET /api/products/[id]". */
  exactOperation?: boolean
  /** Minimum duration of the whole trace. */
  minDurationMs?: number
  hasError?: boolean
  fromMs?: number
  toMs?: number
  /** Default 50. */
  limit?: number
  /** Only traces this accepts (e.g. not the observer's own checks). */
  keep?: (traceId: string) => boolean
}

export interface TraceSummary {
  traceId: string
  rootName: string
  rootService: string
  services: string[]
  startTimeMs: number
  durationMs: number
  spanCount: number
  errorCount: number
  /** A request in this trace is a route's first one after a server start (StorageAdapter.isColdStart). */
  coldStart?: boolean
  /** Started by one of the observer's checks (its name): synthetic traffic, not a user. Set by the API. */
  check?: string
}

/** A span as /api/traces/:id returns it. */
export type TraceSpan = NormalizedSpan & { coldStart?: boolean }

export interface OperationFilter {
  service?: string
  operation?: string
  fromMs?: number
  toMs?: number
  /** Split stats per service.version — the basis for "which deployment introduced the regression". */
  byVersion?: boolean
  /** Skip Next.js internal spans (see isFrameworkSpan). */
  hideFramework?: boolean
  /** Skip each route's first request in a fresh process (StorageAdapter.isColdStart); counted in `coldStarts`. */
  hideColdStarts?: boolean
}

export interface OperationStats {
  service: string
  /** Set only when stats were requested with byVersion. */
  serviceVersion?: string | null
  operation: string
  count: number
  errorCount: number
  errorRate: number
  avgMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
  /** With hideColdStarts: how many cold-start requests were left out. */
  coldStarts?: number
  /** With hideColdStarts: every request was a cold start, so they are kept — these numbers include compile time. */
  onlyColdStarts?: boolean
}

/** One operation over time. */
export interface SeriesFilter {
  /** Exact span name. */
  operation: string
  service?: string
  fromMs: number
  toMs: number
  bucketMs: number
  /** A line per service.version: where a deployment changed it. */
  byVersion?: boolean
}

/** One bucket of a series. Buckets without calls are left out: no calls is not 0 ms. */
export interface SeriesPoint {
  /** Start of the bucket. */
  t: number
  version?: string | null
  count: number
  errors: number
  p50Ms: number
  p95Ms: number
}

export interface SpanFilter {
  kind?: SpanKindName
  service?: string
  /** Case-insensitive substring match on the span name. */
  operation?: string
  status?: SpanStatusName
  fromMs?: number
  toMs?: number
  /** Default 100. */
  limit?: number
  /** Skip Next.js internal spans (see isFrameworkSpan). */
  hideFramework?: boolean
}

export interface ServiceInfo {
  name: string
  /** In order of first appearance — i.e. deploy order. */
  versions: string[]
  spanCount: number
  lastSeenMs: number
  /** Latest span time per version — the previous version stops sending after a deploy. */
  versionLastSeenMs: Record<string, number>
}

export interface StorageAdapter {
  insertSpans(spans: NormalizedSpan[]): Promise<void>
  /** Optional atomic deduplicating insert; returns only newly accepted spans for detector input. */
  insertSpansOnce?(spans: NormalizedSpan[]): Promise<NormalizedSpan[]>
  queryTraces(filter?: TraceFilter): Promise<TraceSummary[]>
  getTrace(traceId: string): Promise<NormalizedSpan[]>
  getOperationStats(filter?: OperationFilter): Promise<OperationStats[]>
  /**
   * One operation (exact name) over time: a point per bucket, per version when asked — for line and bar charts. Optional:
   * an adapter without it is served from querySpans (operationSeries in span-aggregates.ts).
   */
  getOperationSeries?(filter: SeriesFilter): Promise<SeriesPoint[]>
  /** Dashboard summaries may use an aggregate query specific to the storage engine. */
  getOverview?(query: OverviewQuery): Promise<Overview>
  /** Most recently received first. */
  querySpans(filter?: SpanFilter): Promise<NormalizedSpan[]>
  getServices(): Promise<ServiceInfo[]>
  count(): Promise<number>
  /**
   * True for the first server span of a route in a process (resource `service.instance.id`, sent by next-observe): in
   * `next dev` that request includes compiling the route, so it is not representative latency. False without an id.
   */
  isColdStart(span: NormalizedSpan): boolean
  /** False once old spans have been dropped to make room: "never seen before" can then only mean "not seen in what is left". */
  isHistoryComplete(): boolean
}
