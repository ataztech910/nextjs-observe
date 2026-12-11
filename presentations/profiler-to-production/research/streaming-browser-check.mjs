// Browser feasibility: same React stream and module, change only the module's async attribute.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';

const require = createRequire(new URL('../graph/package.json', import.meta.url));
const playwrightRequire = createRequire(new URL('../../../../performance-observability/package.json', import.meta.url));
const React = require('react');
const { renderToPipeableStream } = require('react-dom/server');
const ts = require('typescript');
const { chromium } = playwrightRequire('playwright');
const source = await readFile(new URL('../web-case/Catalog.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
} }).outputText;
const module = { exports: {} };
new Function('require', 'module', 'exports', code)(require, module, module.exports);
const { Catalog } = module.exports;

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/entry.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    return res.end('window.probe.entry = performance.now();');
  }
  if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
  let ready = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  function Recommendations() {
    if (!ready) throw pending;
    return React.createElement('section', { id: 'recommendations' }, 'Recommendations ready');
  }
  const asyncModule = url.searchParams.get('mode') === 'async';
  const app = React.createElement('html', null,
    React.createElement('head', null,
      React.createElement('title', null, 'Streaming diagnostic'),
      React.createElement('script', { type: 'module', src: '/entry.js', async: asyncModule })),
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
let browser;
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const results = [];
  for (const mode of ['module', 'async']) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.probe = { entry: null, fallback: null, recommendations: null, domContentLoaded: null };
      document.addEventListener('DOMContentLoaded', () => { window.probe.domContentLoaded = performance.now(); });
      const observer = new MutationObserver(() => {
        if (document.querySelector('#fallback') && window.probe.fallback === null) window.probe.fallback = performance.now();
        if (document.querySelector('#recommendations') && window.probe.recommendations === null) window.probe.recommendations = performance.now();
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/?mode=${mode}`, { waitUntil: 'load' });
    const observation = await page.evaluate(() => ({ ...window.probe, buttonPresent: !!document.querySelector('button') }));
    results.push({ mode, ...observation, errors });
    await page.close();
  }
  const output = JSON.stringify({ chromiumVersion: browser.version(), delayMs: 3000, results }, null, 2);
  await writeFile(new URL('./streaming-browser-result.json', import.meta.url), output + '\n');
  console.log(output);
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
