import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env['PORT'] || 3000);
const host = process.env['HOST'] || '127.0.0.1';
console.warn('WARNING: Staff login uses a public test link. Never expose this server publicly.');
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be between 1 and 65535.');
const app = createApp({
  dataDir: path.resolve(process.env['DATA_DIR'] || path.join(root, 'data')),
  staticDir: path.join(root, 'dist', 'ufc-oscar', 'browser'),
  secureCookies: process.env['COOKIE_SECURE'] === 'true',
});
await app.initialize();
app.server.listen(port, host, () =>
  console.log(`Oscar ballot server listening on ${host}:${port}`),
);
