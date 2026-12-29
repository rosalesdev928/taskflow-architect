import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startSession } from './session';
import '@fontsource-variable/inter-tight';
import '@fontsource-variable/space-grotesk';
import './styles/base.css';
import './styles/auth.css';
import './styles/shell.css';
import './styles/tasks.css';
import './styles/overview.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

startSession();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
