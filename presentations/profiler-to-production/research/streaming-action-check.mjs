// Controlled local diagnostic. The benchmark plan is documented separately.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../graph/package.json', import.meta.url));
const pw = createRequire(new URL('../../../../performance-observability/package.json', import.meta.url));
const React = require('react');
const { renderToPipeableStream } = require('react-dom/server');
const ts = require('typescript');
const { build } = await import(require.resolve('vite'));
const { chromium } = pw('playwright');
const gateMode = process.env.STREAM_RUN === 'gate';
const monitorEnabled = process.env.EARLY_MONITOR === '1';
if (gateMode && !monitorEnabled) throw new Error('gate requires EARLY_MONITOR=1');
const monitorSource = await readFile(new URL('./early-monitor.js', import.meta.url), 'utf8');
const receivedReports = [];
const otlpRequests = [];
let outcomeCounter;
const source = await readFile(new URL('./StreamingCatalog.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
} }).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
const { Catalog } = mod.exports;
const built = await build({ configFile: false, logLevel: 'error',
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: [
    { find: /^react$/, replacement: require.resolve('react') },
    { find: /^react\/jsx-runtime$/, replacement: require.resolve('react/jsx-runtime') },
    { find: /^react-dom\/client$/, replacement: require.resolve('react-dom/client') },
  ] },
  build: { write: false, rollupOptions: { input: fileURLToPath(new URL('streaming-client.tsx', import.meta.url)) } },
});
const client = built.output.find(item => item.type === 'chunk' && item.isEntry).code;

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/v1/metrics' && req.method === 'POST') {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      try { otlpRequests.push(JSON.parse(Buffer.concat(chunks).toString())); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); }
      catch { res.writeHead(400); res.end(); }
    });
    return;
  }
  if (url.pathname === '/rum' && req.method === 'POST') {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      try {
        const report = JSON.parse(Buffer.concat(chunks).toString());
        receivedReports.push(report);
        // Gate follows the first tested attempt per page; later clicks verify functionality only.
        if (outcomeCounter && report.attemptId === 1) outcomeCounter.add(1, {
          'ui.action': report.action, 'experiment.variant': report.mode, 'lab.outcome': report.outcome,
        });
        res.writeHead(204); res.end();
      }
      catch { res.writeHead(400); res.end(); }
    });
    return;
  }
  if (url.pathname === '/client.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    return res.end(client);
  }
  if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
  const mode = url.searchParams.get('mode') === 'async' ? 'async' : 'module';
  let ready = false, release;
  const pending = new Promise(resolve => { release = resolve; });
  function Recommendations() {
    if (!ready) throw pending;
    return React.createElement('section', { id: 'recommendations' }, 'Recommendations ready');
  }
  const app = React.createElement('html', { 'data-mode': mode, ...(monitorEnabled ? { 'data-monitor': 'early' } : {}) },
    React.createElement('head', null, React.createElement('title', null, 'Streaming catalog'),
      monitorEnabled ? React.createElement('script', { dangerouslySetInnerHTML: { __html: monitorSource } }) : null,
      React.createElement('script', { type: 'module', src: '/client.js', async: mode === 'async' })),
    React.createElement('body', null, React.createElement(Catalog),
      React.createElement(React.Suspense,
        { fallback: React.createElement('p', { id: 'fallback' }, 'Loading recommendations') },
        React.createElement(Recommendations))));
  const timer = setTimeout(() => { ready = true; release(); }, 3000);
  res.on('close', () => clearTimeout(timer));
  let stream;
  stream = renderToPipeableStream(app, {
    onShellReady() { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); stream.pipe(res); },
    onShellError(error) { console.error(error); res.writeHead(500); res.end(); },
    onError(error) { console.error(error); },
  });
});

await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve); });
let provider;
const exportErrors = [];
if (gateMode) {
  const { MeterProvider, PeriodicExportingMetricReader } = pw('@opentelemetry/sdk-metrics');
  const { OTLPMetricExporter } = pw('@opentelemetry/exporter-metrics-otlp-http');
  const { resourceFromAttributes } = pw('@opentelemetry/resources');
  class CheckedExporter extends OTLPMetricExporter {
    export(data, callback) { super.export(data, result => { if (result.code !== 0) exportErrors.push(String(result.error)); callback(result); }); }
  }
  provider = new MeterProvider({ resource: resourceFromAttributes({ 'service.name': 'streaming-observability-lab', 'deployment.environment.name': 'lab' }),
    readers: [new PeriodicExportingMetricReader({ exportIntervalMillis: 60000,
      exporter: new CheckedExporter({ url: `http://127.0.0.1:${server.address().port}/v1/metrics` }) })] });
  outcomeCounter = provider.getMeter('streaming-lab').createCounter('talk.catalog.action.outcome', { unit: '{action}' });
}
let browser;
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const scenarioMode = process.env.STREAM_RUN === 'monitor-scenarios';
  if (scenarioMode && !monitorEnabled) throw new Error('monitor-scenarios requires EARLY_MONITOR=1');
  const modes = gateMode ? ['async','module','module','async','async','module'] : scenarioMode ? ['repeat', 'close', 'control'] : process.env.STREAM_RUN === 'compare'
    ? ['module','async','async','module','module','async','async','module','module','async','async','module']
    : ['module','async'];
  const results = [];
  const screenshots = new Set();
  for (const [index, scenario] of modes.entries()) {
    const mode = scenarioMode ? (scenario === 'repeat' ? 'async' : 'module') : scenario;
    const scenarioId = gateMode ? `run-${index + 1}` : scenario;
    const reportOffset = receivedReports.length;
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.probe = { entry: null, hydrateCalled: null, click: null, clickCount: 0, sorted: null,
        fallback: null, recommendations: null, recoverable: [] };
      document.addEventListener('click', e => {
        if (e.isTrusted && e.target.closest('button')) { window.probe.click = performance.now(); window.probe.clickCount++; }
      }, true);
      const observer = new MutationObserver(() => {
        if (document.querySelector('#fallback') && window.probe.fallback === null) window.probe.fallback = performance.now();
        if (document.querySelector('#recommendations') && window.probe.recommendations === null) window.probe.recommendations = performance.now();
        if (document.querySelector('[role=status]')?.textContent === 'Sorted by price' && window.probe.sorted === null) window.probe.sorted = performance.now();
      });
      observer.observe(document, { childList: true, subtree: true, characterData: true });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/?mode=${mode}&scenario=${scenarioId}`, { waitUntil: 'commit' });
    const button = page.getByRole('button', { name: 'Price: low to high' });
    await button.waitFor({ state: 'visible' });
    await page.waitForFunction(() => performance.now() >= 700);
    const before = await page.evaluate(() => ({ fallback: !!document.querySelector('#fallback'), recommendations: !!document.querySelector('#recommendations') }));
    await button.click();
    if (scenarioMode) {
      if (scenario === 'repeat') { await page.waitForTimeout(150); await button.click(); }
      const observed = await page.evaluate(() => ({ ...window.probe,
        status: document.querySelector('[role=status]')?.textContent }));
      if (scenario === 'close') { await page.close(); await new Promise(resolve => setTimeout(resolve, 1500)); }
      else { await page.waitForTimeout(1500); await page.close(); }
      results.push({ scenario, mode, before, observed, reports: receivedReports.slice(reportOffset).filter(report => report.scenario === scenario), errors });
      continue;
    }
    await page.waitForTimeout(100);
    const early = await page.evaluate(() => ({ status: document.querySelector('[role=status]')?.textContent,
      order: [...document.querySelectorAll('[data-product]')].map(el => el.getAttribute('data-product')),
      recommendations: !!document.querySelector('#recommendations') }));
    if (process.env.STREAM_RUN === 'compare' && !screenshots.has(mode)) {
      await mkdir(new URL('./figures/', import.meta.url), { recursive: true });
      await page.screenshot({ path: fileURLToPath(new URL(`./figures/streaming-${mode}.png`, import.meta.url)) });
      screenshots.add(mode);
    }
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
    const first = await page.evaluate(() => ({ ...window.probe, status: document.querySelector('[role=status]')?.textContent,
      order: [...document.querySelectorAll('[data-product]')].map(el => el.getAttribute('data-product')) }));
    // If the early click was lost, check that a later click still produces the same correct result.
    if (first.status !== 'Sorted by price') await button.click();
    await page.waitForFunction(() => document.querySelector('[role=status]')?.textContent === 'Sorted by price');
    const finalOrder = await page.locator('[data-product]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-product')));
    results.push({ mode, scenario: scenarioId, before, early, first, finalOrder, errors });
    await page.close();
  }
  if (provider) await provider.shutdown();
  const gate = gateMode ? evaluateGate(results, receivedReports, otlpRequests, exportErrors) : undefined;
  const output = JSON.stringify({ chrome: browser.version(), delayMs: 3000, targetClickMs: 700,
    clientSha256: createHash('sha256').update(client).digest('hex'), clientBytes: Buffer.byteLength(client),
    run: gateMode ? 'gate' : scenarioMode ? 'monitor-scenarios' : process.env.STREAM_RUN === 'compare' ? 'comparison' : 'pilot', monitorEnabled, receivedReports, results, gate, otlpRequests: gateMode ? otlpRequests : undefined }, null, 2);
  await writeFile(new URL(gateMode ? './streaming-gate-result.json' : scenarioMode ? './streaming-monitor-scenarios-after.json' : monitorEnabled ? './streaming-monitor-pilot-after.json' : process.env.STREAM_RUN === 'compare' ? './streaming-action-comparison-after.json' : './streaming-action-pilot-after.json', import.meta.url), output + '\n');
  console.log(output);
  if (gateMode && !gate.demonstrated) process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}

function evaluateGate(results, reports, requests, errors) {
  const expectedOrder = 'notebook,mug,lamp';
  const cases = results.map(r => {
    const events = reports.filter(p => p.scenario === r.scenario && p.attemptId === 1);
    const starts = events.filter(p => p.outcome === 'attempt');
    const ends = events.filter(p => p.outcome === 'observed_success' || p.outcome === 'no_success_within_window');
    const valid = r.before.fallback && !r.before.recommendations && r.first.click !== null &&
      r.first.recommendations !== null && r.first.click < r.first.recommendations &&
      r.finalOrder.join(',') === expectedOrder && !r.first.recoverable.length && !r.errors.length &&
      starts.length === 1 && ends.length === 1 && events.length === 2;
    return { scenario: r.scenario, variant: r.mode, valid, result: valid ? ends[0].outcome : 'unknown' };
  });
  const counts = {};
  for (const p of reports.filter(p => p.attemptId === 1)) {
    const key = `${p.mode}|${p.outcome}`; counts[key] = (counts[key] ?? 0) + 1;
  }
  const metrics = requests.flatMap(r => r.resourceMetrics ?? []).flatMap(r => r.scopeMetrics ?? []).flatMap(s => s.metrics ?? []);
  const metric = metrics.find(m => m.name === 'talk.catalog.action.outcome');
  const points = metric?.sum?.dataPoints ?? [];
  const received = {};
  for (const p of points) {
    const attrs = Object.fromEntries(p.attributes.map(a => [a.key, a.value.stringValue]));
    received[`${attrs['experiment.variant']}|${attrs['lab.outcome']}`] = Number(p.asInt ?? p.asDouble);
  }
  const otlpMatches = requests.length === 1 && errors.length === 0 &&
    Object.keys(counts).length === Object.keys(received).length && Object.entries(counts).every(([key, value]) => received[key] === value);
  const verdict = variant => {
    const group = cases.filter(c => c.variant === variant);
    if (group.length !== 3 || group.some(c => !c.valid)) return 'inconclusive';
    return group.every(c => c.result === 'observed_success') ? 'pass' : 'regression';
  };
  const baseline = verdict('async'), changed = verdict('module');
  return { cases, baseline, changed, counts, received, otlpMatches, exportErrors: errors,
    demonstrated: baseline === 'pass' && changed === 'regression' && otlpMatches };
}
