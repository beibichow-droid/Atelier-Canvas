import Zip from 'jszip';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { tileMapManifest, tileProblem, tileProject, tileShapes, type TileDraft } from './tileAdjust';
import { drawTileAtlas, drawTileMap, type TileImage } from './tileAdjustRender';

export type TileOutput = { blob: Blob; thumbnail: Blob; width: number; height: number };
export type TileArchiveOutput = TileOutput & { map: Blob };
type Request = { draft: TileDraft; sources: (Blob | null)[]; mode: 'map' | 'zip' };
const png = (canvas: OffscreenCanvas) => { const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height); return encodeDualAlphaPng(pixels.data, canvas.width, canvas.height); };
export async function renderTileAdjust(input: Request, progress: (n: number) => void = () => {}): Promise<TileOutput | TileArchiveOutput> {
    const { draft } = input, problem = tileProblem(draft); if (problem) throw new Error(problem);
    const bitmaps: (ImageBitmap | null)[] = [];
    try {
        for (const [i, terrain] of draft.terrains.entries()) { const source = input.sources[i], bitmap = source ? await createImageBitmap(source) : null; bitmaps.push(bitmap); const metadata = terrain.source; if (bitmap && (!metadata || bitmap.width !== metadata.width || bitmap.height !== metadata.height)) throw new Error('图集原图与记录尺寸不符，请重新导入。'); if (metadata && !bitmap) throw new Error('缺少图集原图，请重新导入。'); } progress(15);
        const width = draft.width * draft.tileSize, height = draft.height * draft.tileSize, canvas = new OffscreenCanvas(width, height); drawTileMap(canvas.getContext('2d')!, draft, bitmaps as (TileImage | null)[], width, height); const blob = await png(canvas); progress(50);
        const scale = Math.min(1, 512 / Math.max(width, height)), thumbnail = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))), context = thumbnail.getContext('2d')!; context.imageSmoothingEnabled = false; context.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height); const preview = await png(thumbnail);
        if (input.mode === 'map') return { blob, thumbnail: preview, width, height };
        const zip = new Zip(), files: (string | undefined)[] = []; zip.file('map.png', blob); zip.file('map.json', JSON.stringify(tileMapManifest(draft), null, 2));
        for (const [i, terrain] of draft.terrains.entries()) {
            const columns = draft.relation === 'blob' ? 8 : 4, atlas = new OffscreenCanvas(columns * draft.tileSize, Math.ceil(tileShapes(draft.relation).length / columns) * draft.tileSize); drawTileAtlas(atlas.getContext('2d')!, draft, i, bitmaps[i] as TileImage | null, draft.tileSize); zip.file(`atlas/${i}.png`, await png(atlas));
            if (terrain.source) { const source = input.sources[i]!, name = `sources/${i}.${source.type.includes('jpeg') ? 'jpg' : source.type.includes('webp') ? 'webp' : 'png'}`; files[i] = name; zip.file(name, source); } progress(60 + i * 15);
        }
        zip.file('project.json', JSON.stringify(tileProject(draft, files), null, 2)); return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }), map: blob, thumbnail: preview, width, height };
    } finally { bitmaps.forEach(bitmap => bitmap?.close()); }
}
if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<Request>) => { try { self.postMessage(await renderTileAdjust(event.data, progress => self.postMessage({ progress }))); } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); } };
