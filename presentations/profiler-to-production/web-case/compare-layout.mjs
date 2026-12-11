// Run the six pairs declared in LAYOUT_COMPARISON_PLAN.md, once, without retries.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { platform, release, arch } from 'node:os';

const require = createRequire(new URL('../../../../performance-observability/package.json', import.meta.url));
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('.', import.meta.url));
const out = resolve(root, 'artifacts', `layout-comparison-${Date.now()}`);
const sha = data => createHash('sha256').update(data).digest('hex');
const save = (name, value) => writeFile(resolve(out, name), JSON.stringify(value, null, 2) + '\n');
const base = 'http://127.0.0.1:4350';
const orders = Array.from({ length: 6 }, (_, i) => i % 2
  ? ['batched', 'interleaved'] : ['interleaved', 'batched']);
await mkdir(resolve(out, 'frozen'), { recursive: true });
const freeze = { createdAt: new Date().toISOString(), node: process.version,
  os: { platform: platform(), release: release(), arch: arch() }, orders,
  conditions: { width: 1280, height: 800, dpr: 1, cpuRate: 4, cacheDisabled: true,
    serviceWorkerBypass: true, requestedNetworkThrottle: false, tracing: false, cpuSampling: false,
    afterMount: 'fonts.ready + two rAF + 1000ms', hoverMs: 250, observerDeliveryMs: 500 }, files: {} };
for (const name of ['compare-layout.mjs', 'LAYOUT_COMPARISON_PLAN.md', 'LayoutCase.tsx',
  'layout-client.tsx', 'render.tsx', 'server.mjs', '../graph/package.json', '../graph/package-lock.json']) {
  const data = await readFile(resolve(root, name));
  freeze.files[name] = sha(data);
  await writeFile(resolve(out, 'frozen', name.replaceAll('../', '').replaceAll('/', '__')), data);
}
const response = await fetch(base + '/layout.js');
if (!response.ok) throw Error('Cannot freeze served layout.js');
const bundle = Buffer.from(await response.arrayBuffer());
freeze.servedBundleSha256 = sha(bundle);
await writeFile(resolve(out, 'frozen/layout.js'), bundle);
await save('freeze.json', freeze);
console.log(JSON.stringify({ out, frozenBundle: freeze.servedBundleSha256, orders }));

const runs = [];
for (let pair = 0; pair < orders.length; pair++) for (const mode of orders[pair]) {
  const run = { pair: pair + 1, mode, position: runs.length + 1, startedAt: new Date().toISOString(),
    errors: [], networkFailures: [], invalid: [], observedInteractionMaxMs: null, workMatches: false };
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    run.browser = browser.version();
    if (!freeze.browser) { freeze.browser = run.browser; await save('freeze.json', freeze); }
    if (run.browser !== freeze.browser) run.invalid.push('browser-version-changed');
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.on('pageerror', error => run.errors.push(error.message));
    page.on('requestfailed', request => run.networkFailures.push({ url: request.url(), error: request.failure() }));
    await page.addInitScript(() => {
      const state = window.endpointProbe = { supported: PerformanceObserver.supportedEntryTypes.includes('event'),
        entries: [], inputs: [], loss: 0, hidden: document.visibilityState !== 'visible', overflow: false };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') state.hidden = true;
      });
      for (const name of ['pointerdown', 'pointerup', 'click']) document.addEventListener(name, event => {
        state.inputs.push({ name, timeStamp: event.timeStamp, trusted: event.isTrusted,
          targetButton: event.target instanceof Element && !!event.target.closest('button') });
      }, true);
      if (state.supported) new PerformanceObserver((list, _observer, options) => {
        state.loss += options?.droppedEntriesCount ?? 0;
        for (const entry of list.getEntries()) {
          if (state.entries.length >= 200) { state.overflow = true; continue; }
          state.entries.push({ name: entry.name, startTime: entry.startTime, duration: entry.duration,
            processingStart: entry.processingStart, processingEnd: entry.processingEnd,
            interactionId: entry.interactionId,
            targetButton: entry.target instanceof Element && !!entry.target.closest('button') });
        }
      }).observe({ type: 'event', durationThreshold: 16 });
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.setBypassServiceWorker', { bypass: true });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const served = page.waitForResponse(r => r.url() === base + '/layout.js');
    await page.goto(base + '/layout?mode=' + mode);
    run.bundleSha256 = sha(await (await served).body());
    if (run.bundleSha256 !== freeze.servedBundleSha256) run.invalid.push('served-bundle-changed');
    await page.waitForFunction(() => window.layoutDiagnostic?.renders.some(r => r.phase === 'mount'));
    run.initialCards = await page.locator('article').evaluateAll(nodes => nodes.map(n => ({
      id: n.dataset.product, text: n.textContent, width: n.getBoundingClientRect().width,
      height: n.getBoundingClientRect().height })));
    run.ready = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const settledAt = performance.now();
      await new Promise(done => setTimeout(done, 1000));
      return { settledAt, readyAt: performance.now(), fontStatus: document.fonts.status,
        dpr: devicePixelRatio, viewport: { width: innerWidth, height: innerHeight } };
    });
    const button = page.getByRole('button', { name: 'Expand cards to full width', exact: true });
    await button.hover();
    await page.waitForTimeout(250);
    run.buttonBounds = await button.boundingBox();
    await page.mouse.click(run.buttonBounds.x + run.buttonBounds.width / 2,
      run.buttonBounds.y + run.buttonBounds.height / 2);
    await page.waitForFunction(() => window.layoutDiagnostic?.completed === true);
    await page.waitForTimeout(500);
    Object.assign(run, await page.evaluate(() => ({ modeObserved: document.getElementById('layout').dataset.mode,
      probe: window.endpointProbe, completed: window.layoutDiagnostic.completed,
      renders: window.layoutDiagnostic.renders,
      marks: performance.getEntriesByType('mark').map(e => ({ name: e.name, startTime: e.startTime })),
      finalCards: [...document.querySelectorAll('article')].map(n => ({ id: n.dataset.product,
        text: n.textContent, width: n.getBoundingClientRect().width, height: n.getBoundingClientRect().height })),
      buttonText: document.querySelector('button').textContent })));
    const { probe } = run;
    if (!probe.supported || probe.loss || probe.hidden || probe.overflow) run.invalid.push('event-source-unusable');
    if (run.errors.length || run.networkFailures.length) run.invalid.push('page-or-network-error');
    const names = ['pointerdown', 'pointerup', 'click'];
    if (probe.inputs.length !== 3 || names.some(name => probe.inputs.filter(i =>
      i.name === name && i.trusted && i.targetButton).length !== 1)) run.invalid.push('ambiguous-or-untrusted-input');
    run.gestureEntries = probe.entries.filter(e => e.targetButton && e.interactionId > 0 &&
      names.includes(e.name) && probe.inputs.some(i => i.name === e.name && Math.abs(i.timeStamp - e.startTime) <= 1));
    const ids = [...new Set(run.gestureEntries.map(e => e.interactionId))];
    if (ids.length > 1) run.invalid.push('multiple-interaction-ids');
    if (ids.length === 1) run.observedInteractionMaxMs = Math.max(...run.gestureEntries.map(e => e.duration));
    run.workMatches = run.completed && run.modeObserved === mode && run.buttonText === 'Cards expanded' &&
      run.initialCards.length === 120 && run.finalCards.length === 120 && run.finalCards.every((card, i) =>
        card.id === String(i + 1) && card.id === run.initialCards[i].id &&
        card.text === run.initialCards[i].text && card.width === 720);
    if (!run.workMatches) run.invalid.push('work-mismatch');
    if (run.ready.dpr !== 1 || run.ready.viewport.width !== 1280 || run.ready.viewport.height !== 800)
      run.invalid.push('viewport-mismatch');
  } catch (error) {
    run.invalid.push('acquisition-failed');
    run.acquisitionError = String(error.stack ?? error);
  } finally {
    if (browser) await browser.close();
  }
  run.finishedAt = new Date().toISOString();
  runs.push(run);
  await save(`run-${String(run.position).padStart(2, '0')}-${mode}.json`, run);
  console.log(JSON.stringify({ pair: run.pair, mode, observedInteractionMaxMs: run.observedInteractionMaxMs,
    invalid: run.invalid, workMatches: run.workMatches }));
}
const referenceCards = runs.find(r => r.workMatches)?.finalCards;
const pairs = orders.map((order, i) => {
  const interleaved = runs.find(r => r.pair === i + 1 && r.mode === 'interleaved');
  const batched = runs.find(r => r.pair === i + 1 && r.mode === 'batched');
  const equivalentWork = [interleaved, batched].every(r => r.workMatches &&
    JSON.stringify(r.finalCards) === JSON.stringify(referenceCards));
  const observed = [interleaved, batched].every(r => r.observedInteractionMaxMs !== null);
  return { pair: i + 1, order, interleavedMs: interleaved.observedInteractionMaxMs,
    batchedMs: batched.observedInteractionMaxMs,
    differenceMs: observed ? batched.observedInteractionMaxMs - interleaved.observedInteractionMaxMs : null,
    equivalentWork, invalid: interleaved.invalid.length + batched.invalid.length };
});
const missing = runs.filter(r => r.observedInteractionMaxMs === null).length;
const invalid = runs.filter(r => r.invalid.length).length;
const equivalentWork = pairs.every(p => p.equivalentWork);
const outcome = !equivalentWork ? 'comparison-invalid' : missing || invalid ? 'inconclusive'
  : pairs.every(p => p.differenceMs < 0) ? 'local-directional-observation' : 'mixed-inconclusive';
const report = { kind: 'Six predeclared layout pairs; no retries or excluded warmups', freeze,
  completedAt: new Date().toISOString(), outcome, missing, invalid, equivalentWork, pairs, runs,
  limits: 'Observed Event Timing interaction maximum; 8ms granularity, threshold16. Lab profiling build, headless Chrome, CPU4x. Not field INP, physical presentation, a population claim or a CI budget.' };
await save('result.json', report);
await copyFile(resolve(out, 'result.json'), resolve(root, 'layout-comparison-result.json'));
console.log(JSON.stringify({ out, outcome, missing, invalid, equivalentWork, pairs }));
