// Replay the lab receiver's two observations through OTel SDK to a local OTLP/HTTP receiver.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const require = createRequire(new URL('../../../../performance-observability/package.json', import.meta.url));
const { MeterProvider, PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics');
const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
const { resourceFromAttributes } = require('@opentelemetry/resources');
const input = JSON.parse(await readFile(new URL('./streaming-monitor-pilot.json', import.meta.url), 'utf8'));
assert.deepEqual(input.receivedReports.map(r => [r.mode, r.outcome]), [
  ['module', 'no_success_within_window'], ['async', 'observed_success'],
]);
const requests = [];
const server = createServer((req, res) => {
  if (req.url !== '/v1/metrics' || req.method !== 'POST') { res.writeHead(404); return res.end(); }
  const chunks = [];
  req.on('data', chunk => chunks.push(chunk));
  req.on('end', () => {
    try { requests.push(JSON.parse(Buffer.concat(chunks).toString())); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); }
    catch { res.writeHead(400); res.end(); }
  });
});
await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve); });
try {
  const exportErrors = [];
  class CheckedExporter extends OTLPMetricExporter {
    export(data, callback) { super.export(data, result => { if (result.code !== 0) exportErrors.push(String(result.error)); callback(result); }); }
  }
  const provider = new MeterProvider({
    resource: resourceFromAttributes({ 'service.name': 'streaming-observability-lab', 'deployment.environment.name': 'lab' }),
    readers: [new PeriodicExportingMetricReader({ exportIntervalMillis: 60000,
      exporter: new CheckedExporter({ url: `http://127.0.0.1:${server.address().port}/v1/metrics` }) })],
  });
  const counter = provider.getMeter('streaming-lab').createCounter('talk.catalog.action.outcome',
    { description: 'Lab action outcomes in a 1200ms observation window', unit: '{action}' });
  for (const report of input.receivedReports) counter.add(1, {
    'ui.action': report.action, 'experiment.variant': report.mode, 'lab.outcome': report.outcome,
  });
  await provider.shutdown();
  assert.deepEqual(exportErrors, []);
  assert.equal(requests.length, 1);
  const metrics = requests.flatMap(r => r.resourceMetrics ?? []).flatMap(r => r.scopeMetrics ?? []).flatMap(s => s.metrics ?? []);
  const metric = metrics.find(m => m.name === 'talk.catalog.action.outcome');
  assert(metric?.sum?.dataPoints?.length === 2);
  for (const report of input.receivedReports) {
    const point = metric.sum.dataPoints.find(p => p.attributes.some(a => a.key === 'experiment.variant' && a.value.stringValue === report.mode));
    assert(point && point.attributes.some(a => a.key === 'lab.outcome' && a.value.stringValue === report.outcome));
    assert.equal(Number(point.asInt ?? point.asDouble), 1);
  }
  const result = { source: 'replay of streaming-monitor-pilot.json', scope: 'lab receiver -> Node OTel SDK -> local OTLP/HTTP receiver; not direct browser OTLP or production', requests };
  await writeFile(new URL('./streaming-otel-result.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ receivedRequests: requests.length, metric: metric.name, dataPoints: metric.sum.dataPoints.length, scope: result.scope }, null, 2));
} finally {
  await new Promise(resolve => server.close(resolve));
}
