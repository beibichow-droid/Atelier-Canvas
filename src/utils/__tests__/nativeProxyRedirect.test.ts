import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { proxyFetchRaw } = require('../../../electron/native-invoke.cjs');

it('returns the actual Electron upstream URL after a local HTTP redirect', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/start') {
      response.writeHead(302, { Location: '/docs/final' });
      response.end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/plain', 'X-Source': 'redirect-target' });
    response.end('redirected content');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture server did not bind');
    const origin = `http://127.0.0.1:${address.port}`;
    const raw = await proxyFetchRaw({ args: { url: `${origin}/start`, useEnvProxy: false } });
    expect(raw).toMatchObject({ status: 200, body: 'redirected content', finalURL: `${origin}/docs/final` });
    expect(raw.headers['x-source']).toBe('redirect-target');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
