// Feasibility only: capture a React server stream in memory; no browser or client hydration.
import { createRequire } from 'node:module';
import { PassThrough } from 'node:stream';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';

const require = createRequire(new URL('../graph/package.json', import.meta.url));
const React = require('react');
const { renderToPipeableStream } = require('react-dom/server');
const ts = require('typescript');
const source = await readFile(new URL('../web-case/Catalog.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
} }).outputText;
// Transform this known local fixture without opening an HTTP server or installing dependencies.
const module = { exports: {} };
new Function('require', 'module', 'exports', code)(require, module, module.exports);
const { Catalog } = module.exports;

{
  let ready = false;
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  function Recommendations() {
    if (!ready) throw delayed;
    return React.createElement('section', null, 'Recommendations ready');
  }
  const app = React.createElement('html', null,
    React.createElement('head', null, React.createElement('title', null, 'Streaming catalog')),
    React.createElement('body', null, React.createElement(Catalog),
    React.createElement(React.Suspense,
      { fallback: React.createElement('p', null, 'Loading recommendations') },
      React.createElement(Recommendations))));
  const start = performance.now();
  const chunks = [];
  const output = new PassThrough();
  output.on('data', chunk => chunks.push({ atMs: Math.round(performance.now() - start), html: chunk.toString() }));
  const finished = new Promise((resolve, reject) => {
    output.on('end', resolve);
    output.on('error', reject);
  });
  let stream;
  let shellReadyMs;
  stream = renderToPipeableStream(app, {
    bootstrapScripts: ['/client.js'],
    onShellReady() { shellReadyMs = Math.round(performance.now() - start); stream.pipe(output); },
    onShellError(error) { output.destroy(error); },
    onError(error) { console.error(error); },
  });
  setTimeout(() => { ready = true; release(); }, 3000);
  await finished;
  const first = chunks[0]?.html ?? '';
  const later = chunks.slice(1).map(chunk => chunk.html).join('');
  const result = {
    shellReadyMs,
    chunkTimesMs: chunks.map(chunk => chunk.atMs),
    initialHasCatalogButton: first.includes('Price: low to high'),
    initialHasFallback: first.includes('Loading recommendations'),
    initialHasRecommendations: first.includes('Recommendations ready'),
    laterHasRecommendations: later.includes('Recommendations ready'),
  };
  console.log(JSON.stringify(result, null, 2));
  if (!result.initialHasCatalogButton || !result.initialHasFallback || result.initialHasRecommendations || !result.laterHasRecommendations) process.exitCode = 1;
}
