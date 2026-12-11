import React, { Suspense } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { Catalog } from './StreamingCatalog';
import monitor from './early-monitor.js?raw';

function Recommendations() {
  return <section id="recommendations">Recommendations ready</section>;
}

const mode = document.documentElement.dataset.mode;
(window as any).probe.entry = performance.now();
hydrateRoot(document, <html data-mode={mode} data-monitor={document.documentElement.dataset.monitor}><head><title>Streaming catalog</title>
  {document.documentElement.dataset.monitor === 'early' && <script dangerouslySetInnerHTML={{ __html: monitor }} />}
  <script type="module" src="/client.js" async={mode === 'async'} />
</head><body><Catalog /><Suspense fallback={<p id="fallback">Loading recommendations</p>}>
  <Recommendations />
</Suspense></body></html>, {
  onRecoverableError(error) { (window as any).probe.recoverable.push(String(error)); },
});
(window as any).probe.hydrateCalled = performance.now();
