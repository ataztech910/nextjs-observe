import React from 'react';
import { renderToString } from 'react-dom/server';
import { Catalog } from './Catalog';
import { RecoveryCase } from './RecoveryCase';
import { LayoutCase, type LayoutMode } from './LayoutCase';

export function renderCatalog() {
  return renderToString(<Catalog />);
}

export function renderRecovery() {
  return renderToString(<RecoveryCase viewers={7} />);
}

export function renderLayout(mode: LayoutMode) {
  return renderToString(<LayoutCase mode={mode} />);
}
