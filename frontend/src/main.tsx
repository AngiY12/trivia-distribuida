import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createTriviaController } from './infrastructure/compositionRoot';
import './styles.css';

const controller = createTriviaController();
const container = document.getElementById('root');
if (!container) throw new Error('No se encontró #root');

createRoot(container).render(
  <React.StrictMode>
    <App controller={controller} />
  </React.StrictMode>,
);
