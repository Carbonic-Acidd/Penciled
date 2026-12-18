import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { startAutoUpdate } from './auto-update';
import { followStatusBar } from '../lib/status-bar';
import './styles.css';

startAutoUpdate();
followStatusBar(document.querySelector('.status-tint')!);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
