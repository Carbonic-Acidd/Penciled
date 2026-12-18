// Runs the Playwright CLI with browsers kept in node_modules (PLAYWRIGHT_BROWSERS_PATH=0), on any OS.
// Extra arguments pass through: npm run test:e2e -- -g "coursework form"
import { spawnSync } from 'node:child_process';

const { status } = spawnSync('npx', ['playwright', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' },
});
process.exit(status ?? 1);
