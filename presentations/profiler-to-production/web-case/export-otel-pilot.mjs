// OTLP delivery proof using retained browser observations, not live production RUM.
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

// Reuse the installed experiment dependencies; no new SDK dependency in the presentation viewer.
const require = createRequire(new URL('../../../../performance-observability/package.json', import.meta.url));
const { MeterProvider, PeriodicExportingMetricReader, AggregationType } = require('@opentelemetry/sdk-metrics');
const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
const { resourceFromAttributes } = require('@opentelemetry/resources');
const endpoint = process.env.OTEL_DEMO_ENDPOINT ?? 'http://127.0.0.1:4351';
const runId = `otel-pilot-${Date.now()}`;
const output = new URL(`artifacts/${runId}/`, import.meta.url);
const input = await readFile(new URL('layout-endpoint-pilot.json', import.meta.url));
const observations = JSON.parse(input).results;
assert.deepEqual(observations.map(row => row.mode), ['interleaved', 'batched']);
for (const row of observations) {
  assert(row.probe.supported && !row.probe.hidden && !row.probe.overflow && row.probe.loss === 0);
  assert(row.gestureEntries.length > 0 && row.gestureEntries.every(e => e.interactionId > 0));
  assert.equal(new Set(row.gestureEntries.map(e => e.interactionId)).size, 1);
  assert.equal(row.observedInteractionMaxMs, Math.max(...row.gestureEntries.map(e => e.duration)));
}
await mkdir(output, { recursive: true });
async function api(path, options) {
  const response = await fetch(endpoint + path, options);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
  return response.json();
}
await api('/api/performance/runs', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ runId, metadata: {
    experiment: 'layout-otel-delivery', variant: 'retained-pilot-replay', platform: 'react-web',
    labels: { purpose: 'OTLP delivery proof; not a new timing run or production monitoring' },
    artifacts: [{ name: 'layout-endpoint-pilot.json', sizeBytes: input.length,
      sha256: createHash('sha256').update(input).digest('hex'), mediaType: 'application/json' }],
  } }) });
const exportErrors = [];
class CheckedExporter extends OTLPMetricExporter {
  export(data, callback) {
    super.export(data, result => {
      if (result.code !== 0) exportErrors.push(String(result.error ?? 'OTLP export failed'));
      callback(result);
    });
  }
}
const name = 'talk.ui.interaction.duration'; // Custom metric, not an OTel semantic convention.
const provider = new MeterProvider({
  resource: resourceFromAttributes({ 'service.name': 'talk-layout-observations',
    'service.version': 'pilot-export-v1', 'deployment.environment.name': 'lab',
    'talk.observation.mode': 'retained-pilot-replay', 'talk.source.platform': 'react-web' }),
  readers: [new PeriodicExportingMetricReader({ exportIntervalMillis: 60_000,
    exporter: new CheckedExporter({ url: endpoint + '/v1/metrics', headers: { 'x-observe-run-id': runId } }) })],
  views: [{ instrumentName: name, aggregation: { type: AggregationType.EXPLICIT_BUCKET_HISTOGRAM,
    options: { boundaries: [0.016, 0.032, 0.064, 0.1, 0.15, 0.25, 0.5, 1] } } }],
});
const histogram = provider.getMeter('talk-layout', '1').createHistogram(name, { unit: 's',
  description: 'Retained lab gesture Event Timing maximum; replayed at export time, not field INP.' });
for (const row of observations) histogram.record(row.observedInteractionMaxMs / 1000, {
  'ui.action': 'catalog.expand', 'measurement.source': 'browser-event-timing', 'experiment.variant': row.mode,
});
await provider.shutdown();
assert.deepEqual(exportErrors, []);
// Tagged OTLP requests are archived per run; they intentionally bypass live storage/detectors.
const received = await api(`/api/performance/runs/${runId}/metrics`);
assert.equal(received.total, 2);
for (const row of observations) {
  const point = received.observations.find(p => p.point.attributes.some(a => a.key === 'experiment.variant' && a.value.stringValue === row.mode));
  assert(point && point.name === name && point.type === 'histogram' && point.unit === 's');
  assert(point.resource.attributes.some(a => a.key === 'service.name' && a.value.stringValue === 'talk-layout-observations'));
  assert.equal(point.point.count, '1');
  assert.equal(point.point.sum, row.observedInteractionMaxMs / 1000);
}
const manifest = await api(`/api/performance/runs/${runId}/finalize`, { method: 'POST' });
assert.equal(manifest.counts.metricPoints, 2);
await writeFile(new URL('received.json', output), JSON.stringify(received, null, 2) + '\n');
await writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(new URL('input.json', output), input);
await writeFile(new URL('artifacts/latest-otel-proof.json', import.meta.url), JSON.stringify({ runId, endpoint,
  metricName: name, scope: 'Retained-pilot replay through real OTel SDK/OTLP HTTP; not live RUM or release comparison',
  output: output.pathname, counts: manifest.counts }, null, 2) + '\n');
console.log(JSON.stringify({ runId, endpoint, receivedPoints: received.total,
  counts: manifest.counts, output: output.pathname, scope: 'retained-pilot-replay' }));
