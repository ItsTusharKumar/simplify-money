// npm run demo: the mock server and the app, already pointed at each other.
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { startMock } from './mock.mjs';

const port = process.env.PORT ?? '4010';
const lan = Object.values(networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address)
  .sort((a, b) => Number(b.startsWith('192.168.')) - Number(a.startsWith('192.168.')))[0];
// The Wi-Fi address works from a real phone and from an emulator alike.
const api = process.env.EXPO_PUBLIC_API_URL ?? `http://${lan ?? 'localhost'}:${port}`;

const server = startMock({ PORT: port });
console.log(`\nThe app will talk to ${api}\n`);
const { PORT, ...env } = process.env;
const app = spawn('npx expo start', process.argv.slice(2), {
  shell: true, stdio: 'inherit', env: { ...env, EXPO_PUBLIC_API_URL: api },
});
const stop = () => { server.kill(); app.kill(); };
app.on('exit', (code) => { server.kill(); process.exit(code ?? 0); });
server.on('exit', (code) => { if (code) { console.error('The mock server stopped.'); stop(); } });
process.on('SIGINT', stop);
