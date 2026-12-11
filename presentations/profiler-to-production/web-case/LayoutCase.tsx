import React, { Profiler, useLayoutEffect, useRef, useState } from 'react';

export type LayoutMode = 'interleaved' | 'batched';
declare global {
  interface Window {
    layoutDiagnostic?: {
      renders: { phase: string; actualDuration: number }[];
      completed: boolean;
    };
  }
}

const products = Array.from({ length: 120 }, (_, i) => ({
  id: i + 1,
  name: `Product ${i + 1}`,
  description: 'Reusable travel accessories with repairable parts and recyclable packaging.',
}));

function Cards({ mode }: { mode: LayoutMode }) {
  const box = useRef<HTMLDivElement>(null);
  const [aligned, setAligned] = useState(false);

  useLayoutEffect(() => {
    if (!aligned) return;
    const container = box.current!;
    const rows = [...container.querySelectorAll<HTMLElement>('article')];
    performance.mark('layout:effect-start');
    if (mode === 'interleaved') {
      for (const row of rows) {
        row.style.width = `${container.offsetWidth}px`;
      }
    } else {
      const width = container.offsetWidth;
      for (const row of rows) row.style.width = `${width}px`;
    }
    performance.mark('layout:effect-end');
    if (window.layoutDiagnostic) window.layoutDiagnostic.completed = true;
  }, [aligned, mode]);

  return (
    <main>
      <h1>Catalog layout diagnostic</h1>
      <p>120 cards · same content and final widths · {mode}</p>
      <button type="button" onClick={() => {
        performance.mark('layout:handler');
        setAligned(true);
      }}>{aligned ? 'Cards expanded' : 'Expand cards to full width'}</button>
      <div ref={box} className="layout-cards">
        {products.map(product => (
          <article key={product.id} data-product={product.id}>
            <h2>{product.name}</h2><p>{product.description}</p>
          </article>
        ))}
      </div>
    </main>
  );
}

export function LayoutCase({ mode }: { mode: LayoutMode }) {
  return <Profiler id="Cards" onRender={(_id, phase, actualDuration) => {
    window.layoutDiagnostic?.renders.push({ phase, actualDuration });
    performance.mark(`layout:profiler-${phase}`);
  }}><Cards mode={mode} /></Profiler>;
}
