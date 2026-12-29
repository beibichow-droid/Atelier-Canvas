/** Vite policy: pin dependency leaves only; business chunks follow the real import graph. */
export function selectManualChunk(id: string): string | undefined {
    const path = id.replace(/\\/g, '/');
    // Shared CommonJS glue cannot import the application during vendor initialization.
    if (path.includes('commonjsHelpers.js')) return 'vendor-common';
    if (path.endsWith('/src/utils/ossNodeSettingsKeys.ts')) return 'canvas-contracts';
    // React DOM calls scheduler synchronously at module initialization.
    if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(path)) return 'react-vendor';
    if (path.includes('/node_modules/@tauri-apps/')) return 'tauri-api';
    if (path.includes('/node_modules/lucide-react/')) return 'icons';
    if (path.includes('/node_modules/jszip/')) return 'jszip';
    if (path.includes('/node_modules/marked/')) return 'marked';
    if (path.includes('/node_modules/three/')) return 'three-vendor';
    // Source grouping by filenames creates circular initialization across chunks.
    // Keep React.lazy / import() boundaries; decouple source imports before forcing more groups.
    return undefined;
}
