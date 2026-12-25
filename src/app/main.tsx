import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { startAutoUpdate } from './auto-update';
import { followStatusBar } from '../lib/status-bar';
import { Root } from './root';
import './styles.css';

startAutoUpdate();
followStatusBar(document.querySelector('.status-tint')!);

const root = document.getElementById('root')!;
const app = (
  <StrictMode>
    <Root />
  </StrictMode>
);
if (root.hasChildNodes()) hydrateRoot(root, app);
else createRoot(root).render(app);
