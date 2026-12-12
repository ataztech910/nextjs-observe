// The question the trace page hands to the observer's agents ("Investigate"). Unlike "Copy prompt", which carries the
// facts to a coding agent outside, the agents here read the trace themselves: the question names it and says what to
// look for — why it failed, or where the time went.
import type { NormalizedSpan } from '../../../src/collector/types.js'
import { spanLabel } from '../../../src/collector/span-label.js'
import { isFrameworkSpan } from '../../../src/collector/framework.js'
import { rootSpan, timeByOperation } from './trace-analysis.js'
import { formatDuration } from './waterfall.js'

/** At most this many failed operations are named; the agents find the rest in the trace. */
const NAMED_FAILURES = 3

export function traceQuestion(traceId: string, spans: NormalizedSpan[]): string {
  const root = rootSpan(spans)
  if (!root) return `Look into trace ${traceId}: what happened in it?`
  const start = Math.min(...spans.map((s) => s.startTimeMs))
  const end = Math.max(...spans.map((s) => s.startTimeMs + s.durationMs))
  const facts = [`${spanLabel(root)}, ${formatDuration(end - start)}, ${spans.length} ${spans.length === 1 ? 'span' : 'spans'}`]
  // The app's own failures first: a failed request marks Next's wrapping spans failed too.
  const failed = spans.filter((s) => s.status === 'error')
  const own = failed.filter((s) => !isFrameworkSpan(s))
  const names = [...new Set((own.length > 0 ? own : failed).map((s) => spanLabel(s)))]
  if (names.length > 0) {
    const shown = names.slice(0, NAMED_FAILURES).join(', ')
    const more = names.length > NAMED_FAILURES ? ` and ${names.length - NAMED_FAILURES} more` : ''
    facts.push(`failed: ${shown}${more}`)
    return `Look into trace ${traceId} (${facts.join('; ')}). Why did it fail? Name the span that failed first and its code file, and say whether other requests fail the same way.`
  }
  const slowest = timeByOperation(spans).find((op) => !spans.some((s) => s.name === op.name && s.service === op.service && isFrameworkSpan(s)))
  if (slowest) facts.push(`most own time: ${slowest.name} (${formatDuration(slowest.selfMs)})`)
  return `Look into trace ${traceId} (${facts.join('; ')}). Where did the time go? Name the span and its code file, and say whether this request is usually this slow.`
}
