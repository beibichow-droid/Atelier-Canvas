import manifest from '../../../../src-tauri/resources/terrain/manifest.json';

// Both render paths use the user's disk cache in Tauri; web previews use pinned public assets.
const inWorker = typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope;
export const ATELIER_RESOURCE_CACHE = inWorker
  ? globalThis.name === 'atelier-resource-cache'
  : new URLSearchParams(globalThis.location?.search || '').get('resourceCache') === '1';
export const ATELIER_ASSET_BASE = ATELIER_RESOURCE_CACHE
  ? `http://127.0.0.1:41600/terrain-resources/${manifest.commit}/`
  : manifest.source;

if (!inWorker && typeof document !== 'undefined') {
  for (const [key, file] of Object.entries({ default: 'pointer', pointer: 'link', text: 'beam', 'not-allowed': 'unavailable', crosshair: 'precision', move: 'move', grab: 'move', grabbing: 'move', help: 'help' })) {
    document.documentElement.style.setProperty(`--cursor-${key}`, `url("${ATELIER_ASSET_BASE}cursors/windows-11-light-theme/${file}.cur"), ${key}`);
  }
}
