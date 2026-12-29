// Finds or fetches the mock API and starts it. FIXTURES and PORT pass straight through.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function mockDir() {
  const dir = path.resolve(root, process.env.MOCK_DIR ?? '.mock');
  if (!existsSync(path.join(dir, 'server.js'))) {
    execFileSync('git', ['clone', '--depth', '1',
      'https://github.com/simplify-money/track-api-mock.git', dir], { stdio: 'inherit' });
  }
  return dir;
}

export const startMock = (env = {}, stdio = 'inherit') =>
  spawn(process.execPath, [path.join(mockDir(), 'server.js')], { env: { ...process.env, ...env }, stdio });
