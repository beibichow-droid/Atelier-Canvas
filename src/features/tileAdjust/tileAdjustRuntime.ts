import { loadLocalImage } from '../localEdit/localEditRuntime';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { readBoundedZipBlob } from '../layerComposer/layerComposerRuntime';
import { parseTileDraft, type TileDraft } from './tileAdjust';
import type { TileOutput } from './tileAdjust.worker';

export async function tilePreviewImages(draft: TileDraft) {
    const images: (HTMLCanvasElement | null)[] = [];
    try {
        for (const terrain of draft.terrains) {
            if (!terrain.source) { images.push(null); continue; }
            const media = terrain.source, url = (media.assetId ? await readLocalPreviewThumbnailAsUrl(media.assetId).catch(() => null) : '') || media.thumbnailUrl;
            if (!url || url === media.url) throw new Error('图集缩略图不可用，请重新导入图集。');
            images.push(await loadLocalImage({ url }));
        }
        return images;
    } catch (error) { images.forEach(image => { if (image) image.width = image.height = 1; }); throw error; }
}
export async function runTileAdjust<T = TileOutput>(draft: TileDraft, mode: 'map' | 'zip', signal: AbortSignal, progress: (n: number) => void = () => {}): Promise<T> {
    signal.throwIfAborted(); const sources: (Blob | null)[] = [];
    for (const terrain of draft.terrains) { sources.push(terrain.source ? await matteOriginalBlob(terrain.source) : null); signal.throwIfAborted(); }
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./tileAdjust.worker.ts', import.meta.url), { type: 'module' });
        const dispose = () => { worker.terminate(); signal.removeEventListener('abort', cancel); }, cancel = () => { dispose(); reject(new DOMException('已停止瓦片导出。', 'AbortError')); };
        signal.addEventListener('abort', cancel, { once: true }); worker.onerror = () => { dispose(); reject(new Error('瓦片本地导出失败，请检查图集和输出尺寸。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress); return; } dispose(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); }; worker.postMessage({ draft, mode, sources });
    });
}
export async function importTileProject(file: File, signal: AbortSignal): Promise<TileDraft> {
    signal.throwIfAborted(); if (!file.size || file.size > 100 * 1024 * 1024) throw new Error('请选择小于 100 MB 的瓦片工程 ZIP。');
    const { default: Zip } = await import('jszip'), zip = await Zip.loadAsync(await file.arrayBuffer()), entry = zip.file('project.json'); if (!entry) throw new Error('瓦片工程中缺少 project.json。');
    const manifest = JSON.parse(await (await readBoundedZipBlob(entry, 2 * 1024 * 1024, () => !signal.aborted)).text());
    if (manifest.format !== 'atelier-tile-adjust' || manifest.version !== 1 || !manifest.draft) throw new Error('请选择本工具导出的瓦片工程。');
    const raw = manifest.draft, decoded = [];
    if (!['blob', 'wang'].includes(raw.relation) || !Array.isArray(raw.cells) || !Number.isInteger(raw.width) || !Number.isInteger(raw.height) || raw.width < 2 || raw.height < 2 || raw.width > 64 || raw.height > 64 || raw.cells.length !== raw.width * raw.height || raw.cells.some((cell: unknown) => cell !== -1 && cell !== 0 && cell !== 1) || !Array.isArray(raw.terrains) || raw.terrains.length !== 2) throw new Error('工程的地图数据不完整。');
    for (const [i, terrain] of raw.terrains.entries()) {
        terrain.source = undefined; if (!terrain.file) { decoded.push(null); continue; }
        const path = terrain.file; if (typeof path !== 'string' || !new RegExp(`^sources/${i}\\.(png|jpg|webp)$`).test(path)) throw new Error('图集文件路径无效。');
        const image = zip.file(path); if (!image) throw new Error(`缺少图集 ${path}。`);
        const bytes = await readBoundedZipBlob(image, 36 * 1024 * 1024, () => !signal.aborted), blob = new Blob([bytes], { type: path.endsWith('jpg') ? 'image/jpeg' : path.endsWith('webp') ? 'image/webp' : 'image/png' }), bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        if (width * height > 16777216 || width !== terrain.sourceWidth || height !== terrain.sourceHeight) throw new Error('图集尺寸与工程记录不符。'); decoded.push({ blob, width, height, name: path.split('/').pop()! });
    }
    const draft = parseTileDraft(JSON.stringify(raw));
    for (const [i, source] of decoded.entries()) { signal.throwIfAborted(); if (source) draft.terrains[i].source = await storeMatteMedia(source.blob, source.name, crypto.randomUUID(), source.width, source.height); }
    signal.throwIfAborted(); return { ...draft, resultId: '' };
}
