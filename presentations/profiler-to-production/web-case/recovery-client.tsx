import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { RecoveryCase } from './RecoveryCase';

const container = document.getElementById('recovery')!;
// Deterministic diagnostic control for independently computed server/client values.
const viewers = container.dataset.mode === 'mismatch' ? 8 : 7;
window.recoveryDiagnostic = { committed: false, errors: [] };
// Diagnostic phase markers, not an isolated hydration-duration measurement.
performance.mark('recovery:client-entry');
hydrateRoot(container, <RecoveryCase viewers={viewers} />, {
  onRecoverableError(error, info) {
    performance.mark('recovery:recoverable-error');
    const message = error instanceof Error ? error.message : String(error);
    window.recoveryDiagnostic!.errors.push({ message, componentStack: info.componentStack });
    console.warn('Recovery diagnostic:', message);
  },
});
performance.mark('recovery:hydrateRoot-return');
