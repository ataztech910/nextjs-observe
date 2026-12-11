import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Reuse this presentation's installed dependencies; no workshop dependency or modification.
const require = createRequire(new URL('../graph/package.json', import.meta.url));
const { build } = await import(require.resolve('vite'));
const shared = {
  configFile: false,
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: [
    { find: /^react$/, replacement: require.resolve('react') },
    { find: /^react\/jsx-runtime$/, replacement: require.resolve('react/jsx-runtime') },
    { find: /^react-dom\/client$/, replacement: require.resolve('react-dom/client') },
    { find: /^react-dom\/server$/, replacement: require.resolve('react-dom/server') },
  ] },
};
await build({
  ...shared,
  build: { outDir: 'dist', rollupOptions: {
    input: fileURLToPath(new URL('client.tsx', import.meta.url)),
    output: { entryFileNames: 'client.js' },
  } },
});
await build({
  ...shared,
  // Readable React diagnostics; this separate bundle is not for performance measurements.
  define: { 'process.env.NODE_ENV': JSON.stringify('development') },
  build: { outDir: 'dist/recovery', minify: false, rollupOptions: {
    input: fileURLToPath(new URL('recovery-client.tsx', import.meta.url)),
    output: { entryFileNames: 'recovery.js' },
  } },
});
await build({
  ...shared,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: { outDir: 'dist/recovery-production', rollupOptions: {
    input: fileURLToPath(new URL('recovery-client.tsx', import.meta.url)),
    output: { entryFileNames: 'recovery-production.js' },
  } },
});
await build({
  ...shared,
  resolve: { alias: shared.resolve.alias.map(alias => alias.find.test('react-dom/client')
    ? { ...alias, replacement: require.resolve('react-dom/profiling') } : alias) },
  build: { outDir: 'dist/layout', sourcemap: true, rollupOptions: {
    input: fileURLToPath(new URL('layout-client.tsx', import.meta.url)),
    output: { entryFileNames: 'layout.js' },
  } },
});
await build({
  ...shared,
  ssr: { noExternal: true },
  build: { outDir: 'dist/server', ssr: fileURLToPath(new URL('render.tsx', import.meta.url)),
    rollupOptions: { output: { entryFileNames: 'render.mjs' } } },
});
const { renderCatalog, renderRecovery, renderLayout } = await import('./dist/server/render.mjs');
const client = await readFile(new URL('dist/client.js', import.meta.url));
const recoveryClient = await readFile(new URL('dist/recovery/recovery.js', import.meta.url));
const recoveryProduction = await readFile(new URL('dist/recovery-production/recovery-production.js', import.meta.url));
const layoutClient = await readFile(new URL('dist/layout/layout.js', import.meta.url));
const layoutMap = await readFile(new URL('dist/layout/layout.js.map', import.meta.url));
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:4350');
  if (url.pathname === '/layout.js' || url.pathname === '/layout.js.map') {
    res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.map') ? 'application/json' : 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(url.pathname.endsWith('.map') ? layoutMap : layoutClient);
  }
  if (url.pathname === '/layout') {
    const mode = url.searchParams.get('mode') === 'batched' ? 'batched' : 'interleaved';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <link rel="icon" href="data:,"><title>Layout diagnostic</title>
      <style>body{font:18px system-ui;max-width:900px;margin:32px auto;padding:0 24px}
      button{font:inherit;padding:12px}.layout-cards{width:720px;margin-top:24px}
      article{box-sizing:border-box;width:65%;padding:12px;border:1px solid #ccd2da;margin-bottom:8px}
      h2{font-size:20px;margin:0 0 8px}article p{margin:0}</style></head><body>
      <div id="layout" data-mode="${mode}">${renderLayout(mode)}</div>
      <script type="module" src="/layout.js"></script></body></html>`);
  }
  if (url.pathname === '/recovery-production.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(recoveryProduction);
  }
  if (url.pathname === '/recovery.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(recoveryClient);
  }
  if (url.pathname === '/recovery') {
    const mode = url.searchParams.get('mode') === 'mismatch' ? 'mismatch' : 'match';
    const production = url.searchParams.get('build') === 'production';
    const script = production ? '/recovery-production.js' : '/recovery.js';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <link rel="icon" href="data:,"><title>Hydration recovery diagnostic</title>
      <style>body{font:20px system-ui;max-width:900px;margin:48px auto;padding:0 24px}
      button{font:inherit;padding:12px}li{padding:8px}</style></head><body>
      <p id="outside">Outside the hydrated root · ${mode} · ${production ? 'production' : 'development'} client · diagnostic only</p>
      <div id="recovery" data-mode="${mode}">${renderRecovery()}</div>
      <script type="module" src="${script}"></script></body></html>`);
  }
  if (req.url === '/client.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(client);
  }
  if (req.url !== '/') {
    res.writeHead(404);
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="icon" href="data:,"><title>SSR catalog — exploratory case</title>
    <style>body{font:20px system-ui;max-width:720px;margin:64px auto;padding:0 24px;color:#182332}
    button{font:inherit;padding:12px 20px;cursor:pointer}li{padding:12px 0}</style></head>
    <body><div id="catalog">${renderCatalog()}</div>
    <script type="module" src="/client.js"></script></body></html>`);
});
server.listen(4350, '127.0.0.1', () => console.log('SSR catalog: http://127.0.0.1:4350/'));
