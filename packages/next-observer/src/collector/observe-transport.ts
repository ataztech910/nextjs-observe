import type { NormalizedSpan } from './types.js'

const ownPath = /(?:\/__observe\/v1\/traces|\/api\/next-observe)(?=[/?#]|$)/

// Browser uploads and the server's proxy request are telemetry transport, not application requests.
// A browser may share its trace ID with other requests, so only discard the matching span and its descendants.
export function withoutObserveTransport(spans: NormalizedSpan[]): NormalizedSpan[] {
  const key = (span: NormalizedSpan, id = span.spanId) => `${span.traceId}:${id}`
  const excluded = new Set<string>()
  const children = new Map<string, NormalizedSpan[]>()
  for (const span of spans) {
    const paths = [span.name, ...['http.url', 'url.full', 'url.path', 'http.target', 'next.route', 'http.route'].map(name => span.attributes[name])]
    if (paths.some(value => typeof value === 'string' && ownPath.test(value))) excluded.add(key(span))
    if (span.parentSpanId) {
      const parent = key(span, span.parentSpanId)
      const list = children.get(parent)
      if (list) list.push(span)
      else children.set(parent, [span])
    }
  }
  if (!excluded.size) return spans
  for (const parent of excluded) for (const child of children.get(parent) ?? []) excluded.add(key(child))
  return spans.filter(span => !excluded.has(key(span)))
}
