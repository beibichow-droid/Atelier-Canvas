export const ATELIER_EMBEDDED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('embed') === 'atelier';
const CHANNEL = 'atelier-procedural-terrain-v1';
const pending = new Map();
const send = message => window.parent.postMessage({ channel: CHANNEL, ...message }, location.origin);

if (ATELIER_EMBEDDED && typeof window !== 'undefined') {
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin || event.data?.channel !== CHANNEL || event.data.action !== 'resource-result') return;
    const item = pending.get(event.data.id);
    if (item) event.data.error ? item.reject(new Error(event.data.error)) : item.resolve(event.data.blob);
  });
}

export async function terrainFetch(url, { signal } = {}) {
  if (typeof globalThis.__atelierResourceFetch === 'function') return globalThis.__atelierResourceFetch(String(url), { signal });
  if (!ATELIER_EMBEDDED || typeof window === 'undefined') return fetch(url, { signal });
  signal?.throwIfAborted();
  const id = crypto.randomUUID();
  const abort = () => { send({ type: 'resource-cancel', id }); pending.get(id)?.reject(new DOMException('Aborted', 'AbortError')); };
  let timeout;
  try {
    const blob = await new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      timeout = setTimeout(() => { send({ type: 'resource-cancel', id }); reject(new Error('地图加载超时，请重试。')); }, 22000);
      signal?.addEventListener('abort', abort, { once: true });
      send({ type: 'resource', id, url: String(url) });
    });
    return new Response(blob);
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); pending.delete(id); }
}
