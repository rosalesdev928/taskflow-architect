import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startSession } from './session';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

startSession();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
