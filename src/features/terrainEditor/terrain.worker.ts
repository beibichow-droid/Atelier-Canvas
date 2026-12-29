import JSZip from 'jszip';
import { erodeTerrain, generateTerrain, packTerrain, terrainPixels, type TerrainDocument, type TerrainSettings, type TerrainView } from './terrain';
import { heightPng16, heightRaw16, terrainGlb, terrainObj, terrainReadme } from './terrainExport';

export type TerrainExportKind = TerrainView | 'glb' | 'obj' | 'json' | 'raw' | 'zip';
export type TerrainRequest = { mode: 'generate'; settings: TerrainSettings } | { mode: 'erode'; document: TerrainDocument; rain: number; thermal: number } | { mode: 'export'; document: TerrainDocument; kind: TerrainExportKind };
export type TerrainFile = { blob: Blob; name: string };
async function png(doc: TerrainDocument, view: TerrainView) {
    const n = doc.settings.resolution, canvas = new OffscreenCanvas(n, n), context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建地形贴图。');
    context.putImageData(new ImageData(new Uint8ClampedArray(terrainPixels(doc, view)), n, n), 0, 0); return canvas.convertToBlob({ type: 'image/png' });
}
async function file(doc: TerrainDocument, kind: TerrainExportKind): Promise<TerrainFile> {
    if (kind === 'height') return { blob: new Blob([new Uint8Array(heightPng16(doc))], { type: 'image/png' }), name: 'heightmap.png' };
    if (kind === 'raw') return { blob: new Blob([heightRaw16(doc)]), name: 'heightmap.r16' };
    if (kind === 'glb') return { blob: new Blob([terrainGlb(doc)], { type: 'model/gltf-binary' }), name: 'terrain.glb' };
    if (kind === 'obj') return { blob: new Blob([terrainObj(doc)], { type: 'text/plain' }), name: 'terrain.obj' };
    if (kind === 'json') return { blob: new Blob([JSON.stringify(packTerrain(doc))], { type: 'application/json' }), name: 'terrain.json' };
    if (kind !== 'zip') return { blob: await png(doc, kind), name: `${kind}.png` };
    const zip = new JSZip(), kinds: TerrainExportKind[] = ['height', 'raw', 'normal', 'splat', 'color', 'glb', 'obj', 'json'];
    for (const [i, part] of kinds.entries()) { const output = await file(doc, part); zip.file(output.name, await output.blob.arrayBuffer()); self.postMessage({ progress: 10 + i / kinds.length * 85 }); }
    zip.file('导入说明.txt', terrainReadme(doc));
    return { blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } }), name: 'Atelier-地形资源.zip' };
}
self.onmessage = async (event: MessageEvent<TerrainRequest>) => {
    try {
        const request = event.data; self.postMessage({ progress: 5 });
        if (request.mode === 'generate') { const doc = generateTerrain(request.settings); self.postMessage({ document: doc }, { transfer: [doc.heights.buffer] }); }
        else if (request.mode === 'erode') { erodeTerrain(request.document, request.rain, request.thermal); self.postMessage({ document: request.document }, { transfer: [request.document.heights.buffer] }); }
        else self.postMessage(await file(request.document, request.kind));
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
