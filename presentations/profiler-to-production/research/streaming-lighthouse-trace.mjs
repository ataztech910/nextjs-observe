// Lighthouse and a Chrome performance trace for the same streaming page as streaming-action-check.mjs.
// Question: does the load report look good on the variant where the early click is lost?
// Lighthouse never clicks — it scores the load. The trace records one early click (700 ms), the same as the comparison,
// so it can be opened in Chrome DevTools → Performance (drag the .json file in).
//
//   node streaming-lighthouse-trace.mjs     (from research/, Node 24, deps of ../graph and ../../../../performance-observability)
//
// Writes: streaming-lighthouse-result.json (summary), ../artifacts/lighthouse-<mode>.html, ../artifacts/trace-<mode>.json
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../graph/package.json', import.meta.url));
const perfRoot = new URL('../../../../performance-observability/', import.meta.url);
const pw = createRequire(new URL('package.json', perfRoot));
const React = require('react');
const { renderToPipeableStream } = require('react-dom/server');
const ts = require('typescript');
const { build } = await import(require.resolve('vite'));
const { chromium } = pw('playwright');
const { default: lighthouse } = await import(pw.resolve('lighthouse'));
const chromeLauncher = await import(pw.resolve('chrome-launcher'));

// The same page as the comparison: catalog in the first chunk, recommendations 3000 ms later.
const source = await readFile(new URL('./StreamingCatalog.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
const { Catalog } = mod.exports;
const built = await build({ configFile: false, logLevel: 'error', root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: [
    { find: /^react$/, replacement: require.resolve('react') },
    { find: /^react\/jsx-runtime$/, replacement: require.resolve('react/jsx-runtime') },
    { find: /^react-dom\/client$/, replacement: require.resolve('react-dom/client') },
  ] },
  build: { write: false, rollupOptions: { input: fileURLToPath(new URL('streaming-client.tsx', import.meta.url)) } },
});
const client = built.output.find((item) => item.type === 'chunk' && item.isEntry).code;

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/client.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); return res.end(client); }
  if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
  const mode = url.searchParams.get('mode') === 'async' ? 'async' : 'module';
  let ready = false, release;
  const pending = new Promise((resolve) => { release = resolve; });
  function Recommendations() {
    if (!ready) throw pending;
    return React.createElement('section', { id: 'recommendations' }, 'Recommendations ready');
  }
  const app = React.createElement('html', { 'data-mode': mode, lang: 'en' },
    React.createElement('head', null, React.createElement('title', null, 'Streaming catalog'),
      React.createElement('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
      React.createElement('script', { type: 'module', src: '/client.js', async: mode === 'async' })),
    React.createElement('body', null, React.createElement(Catalog),
      React.createElement(React.Suspense, { fallback: React.createElement('p', { id: 'fallback' }, 'Loading recommendations') },
        React.createElement(Recommendations))));
  const timer = setTimeout(() => { ready = true; release(); }, 3000);
  res.on('close', () => clearTimeout(timer));
  const stream = renderToPipeableStream(app, {
    onShellReady() { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); stream.pipe(res); },
    onShellError(error) { console.error(error); res.writeHead(500); res.end(); },
    onError(error) { console.error(error); },
  });
});
await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}/`;
const artifacts = new URL('../artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });

const summary = { lighthouse: pw('lighthouse/package.json').version, delayMs: 3000, targetClickMs: 700, runs: [] };
let chrome, browser;
try {
  // 1. Lighthouse, desktop preset, both variants. Lighthouse loads the page and scores the load; it does not click.
  chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-sandbox'] });
  for (const mode of ['module', 'async']) {
    const result = await lighthouse(`${base}?mode=${mode}`, { port: chrome.port, output: 'html', onlyCategories: ['performance'], preset: 'desktop', logLevel: 'error' },
      (await import(pw.resolve('lighthouse/core/config/desktop-config.js'))).default);
    const lhr = result.lhr;
    summary.chrome = lhr.environment?.hostUserAgent;
    const audit = (id) => ({ ms: Math.round(lhr.audits[id]?.numericValue ?? NaN), score: lhr.audits[id]?.score });
    await writeFile(new URL(`lighthouse-${mode}.html`, artifacts), result.report);
    summary.runs.push({ mode, tool: 'lighthouse', score: Math.round(lhr.categories.performance.score * 100),
      fcp: audit('first-contentful-paint'), lcp: audit('largest-contentful-paint'), tbt: audit('total-blocking-time'), cls: lhr.audits['cumulative-layout-shift']?.numericValue,
      si: audit('speed-index'), runtimeError: lhr.runtimeError?.message, warnings: lhr.runWarnings });
  }
  await chrome.kill(); chrome = undefined;

  // 2. A Chrome trace of one early click per variant — the file DevTools → Performance opens.
  browser = await chromium.launch({ headless: true, channel: 'chrome' }); // the same Chrome as the comparison
  for (const mode of ['module', 'async']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    // The same probe as the comparison: when the button click, the sorted status and the recommendations happen.
    await page.addInitScript(() => {
      window.probe = { click: null, sorted: null, recommendations: null };
      document.addEventListener('click', (e) => { if (e.isTrusted && e.target.closest('button') && window.probe.click === null) window.probe.click = performance.now(); }, true);
      new MutationObserver(() => {
        if (document.querySelector('#recommendations') && window.probe.recommendations === null) window.probe.recommendations = performance.now();
        if (document.querySelector('[role=status]')?.textContent === 'Sorted by price' && window.probe.sorted === null) window.probe.sorted = performance.now();
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await browser.startTracing(page, { screenshots: true, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'disabled-by-default-devtools.screenshot', 'blink.user_timing', 'loading', 'latencyInfo', 'v8.execute', 'disabled-by-default-v8.cpu_profiler'] });
    await page.goto(`${base}?mode=${mode}`, { waitUntil: 'commit' });
    const button = page.getByRole('button', { name: 'Price: low to high' });
    await button.waitFor({ state: 'visible' });
    await page.waitForFunction(() => performance.now() >= 700);
    await button.click();
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);
    const trace = await browser.stopTracing();
    const probe = await page.evaluate(() => ({ ...window.probe, status: document.querySelector('[role=status]')?.textContent }));
    await writeFile(new URL(`trace-${mode}.json`, artifacts), trace);
    const ms = (v) => (v === null ? null : Math.round(v));
    summary.runs.push({ mode, tool: 'trace', clickMs: ms(probe.click), sortedMs: ms(probe.sorted), recommendationsMs: ms(probe.recommendations),
      earlyClickWorked: probe.sorted !== null && probe.sorted < probe.recommendations, statusAtEnd: probe.status, traceBytes: trace.length });
    await page.close();
  }
} finally {
  if (chrome) await chrome.kill();
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
await writeFile(new URL('./streaming-lighthouse-result.json', import.meta.url), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
