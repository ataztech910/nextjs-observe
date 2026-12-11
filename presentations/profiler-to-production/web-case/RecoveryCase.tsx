import React, { useEffect } from 'react';
import { Catalog } from './Catalog';

declare global {
  interface Window {
    recoveryDiagnostic?: {
      committed: boolean;
      errors: { message: string; componentStack: string | null | undefined }[];
    };
  }
}

export function RecoveryCase({ viewers }: { viewers: number }) {
  useEffect(() => {
    performance.mark('recovery:effect');
    if (window.recoveryDiagnostic) window.recoveryDiagnostic.committed = true;
  }, []);

  return (
    <section>
      <h1 data-probe="heading">Hydration recovery diagnostic</h1>
      <p data-probe="viewers">{viewers} people are looking at this right now</p>
      <Catalog />
    </section>
  );
}
