import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { Catalog } from './Catalog';

hydrateRoot(document.getElementById('catalog')!, <Catalog />);
