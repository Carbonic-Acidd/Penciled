import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { startAutoUpdate } from './auto-update';
import { followStatusBar } from '../lib/status-bar';
import { watchItemTaps } from '../lib/sheet-origin';
import './styles.css';

startAutoUpdate();
followStatusBar(document.querySelector('.status-tint')!);
watchItemTaps();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
