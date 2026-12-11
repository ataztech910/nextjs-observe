import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { LayoutCase } from './LayoutCase';

const container = document.getElementById('layout')!;
const mode = container.dataset.mode === 'batched' ? 'batched' : 'interleaved';
window.layoutDiagnostic = { renders: [], completed: false };
hydrateRoot(container, <LayoutCase mode={mode} />);
