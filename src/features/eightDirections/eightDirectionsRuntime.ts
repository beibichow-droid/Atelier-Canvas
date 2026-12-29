import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage, localImageBlob } from '../localEdit/localEditRuntime';
import type { LocalMedia } from '../localEdit/localEdit';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { buildListPreviewFileFromBlob, persistHistoryListThumbnailLocal } from '../../utils/globalOssMaterial';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { blobToDataURL } from '../../hooks/useGeneration/helpers';
import type { DirectionMedia } from './eightDirections';
import { clearDirectionBackground, directionCellRect, directionInputProblem, directionPixelBounds, directionPrompt, DIRECTION_CELLS, DIAGONALS, VIEW_KEYS, type DirectionDraft, type DirectionId, type ViewKey } from './eightDirections';

function canvas(width: number, height = width) {
    const result = document.createElement('canvas'); result.width = width; result.height = height; return result;
}

/** Persist originals by asset id; previews never need to open those files. */
export async function saveDirectionMedia(image: HTMLCanvasElement, name: string, id: string, maxPreviewEdge = 256): Promise<DirectionMedia> {
    const blob = await localImageBlob(image);
    const stored = await storeLayerSplitBlobs([blob], [name], id, { resolveLocalUrls: false });
    if (stored.usedOss) return { url: stored.remoteUrls[0], thumbnailUrl: stored.thumbnailUrls[0], name };
    const assetId = stored.assetIds[0];
    const preview = await buildListPreviewFileFromBlob(blob, `direction-${id}`, maxPreviewEdge);
    await persistHistoryListThumbnailLocal(assetId, preview);
    const thumbnailUrl = await readLocalPreviewThumbnailAsUrl(assetId) || await blobToDataURL(preview);
    return { url: '', assetId, thumbnailUrl, name };
}
function backgroundRgb(source: HTMLCanvasElement, color?: string) {
    if (color) return [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
    const ctx = source.getContext('2d')!;
    const corners = [[0, 0], [source.width - 1, 0], [0, source.height - 1], [source.width - 1, source.height - 1]]
        .map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3));
    return corners.sort((a, b) => corners.filter(c => c.every((n, i) => Math.abs(n - b[i]) < 24)).length - corners.filter(c => c.every((n, i) => Math.abs(n - a[i]) < 24)).length)[0];
}
function subject(source: HTMLCanvasElement, draft: DirectionDraft, generated: boolean) {
    const copy = canvas(source.width, source.height), ctx = copy.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(source, 0, 0);
    const pixels = ctx.getImageData(0, 0, copy.width, copy.height);
    if (draft.background !== 'keep') {
        clearDirectionBackground(pixels.data, copy.width, copy.height, backgroundRgb(copy, generated ? draft.color : undefined)); ctx.putImageData(pixels, 0, 0);
    }
    return { canvas: copy, bounds: directionPixelBounds(pixels.data, copy.width, copy.height) };
}
type Subject = ReturnType<typeof subject>;
function fitSubject(source: Subject, draft: DirectionDraft, height?: number) {
    const size = draft.cellSize, out = canvas(size), ctx = out.getContext('2d')!, bounds = source.bounds;
    if (draft.background === 'keep') {
        const [r, g, b] = backgroundRgb(source.canvas); ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(0, 0, size, size);
        const scale = Math.min(size / source.canvas.width, size / source.canvas.height), w = Math.round(source.canvas.width * scale), h = Math.round(source.canvas.height * scale);
        ctx.imageSmoothingEnabled = draft.style !== 'pixel'; ctx.drawImage(source.canvas, Math.round((size - w) / 2), size - h, w, h); return out;
    }
    if (draft.background === 'color') { ctx.fillStyle = draft.color; ctx.fillRect(0, 0, size, size); }
    if (!bounds) return out;
    const limit = size * .84, naturalScale = Math.min(1, limit / bounds.width, limit / bounds.height);
    const scale = height ? Math.min(height / bounds.height, limit / bounds.width, limit / bounds.height) : naturalScale;
    const width = Math.max(1, Math.round(bounds.width * scale)), h = Math.max(1, Math.round(bounds.height * scale));
    const x = Math.round((size - width) / 2), y = size - Math.round(size * .08) - h;
    ctx.imageSmoothingEnabled = draft.style !== 'pixel'; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source.canvas, bounds.x, bounds.y, bounds.width, bounds.height, x, y, width, h);
    return out;
}
export type DirectionPreview = { views: Partial<Record<ViewKey, HTMLCanvasElement>>; warnings: string[]; height: number };
export async function prepareDirectionViews(draft: DirectionDraft, valid: () => boolean): Promise<DirectionPreview> {
    const sources: Partial<Record<ViewKey, Subject>> = {};
    for (const key of (draft.mode === 'complete' ? VIEW_KEYS : ['front'] as const)) {
        if (draft.views[key]) sources[key] = subject(await loadLocalImage(draft.views[key]!), draft, false);
        if (!valid()) throw new Error('工具已关闭，已停止处理。');
        if (sources[key] && !sources[key]!.bounds) throw new Error(`${key} 参考图没有可见角色，请检查背景或更换原图。`);
    }
    const warnings: string[] = [], front = sources.front?.bounds, size = draft.cellSize;
    const height = front ? Math.min(front.height, size * .84, front.height * size * .84 / front.width) : size * .8;
    const views: DirectionPreview['views'] = {};
    for (const key of VIEW_KEYS) if (sources[key]) {
        if (front && Math.abs(sources[key]!.bounds!.height / front.height - 1) > .1) warnings.push(`${key} 与正面原始身高差超过 10%。`);
        // Preserve the source scale in pixels mode; height mode explicitly opts into rescaling.
        views[key] = fitSubject(sources[key]!, draft, draft.alignment === 'height' && key !== 'front' ? height : undefined);
    }
    if (draft.mode === 'complete' && draft.symmetry) for (const key of ['left', 'right'] as const) {
        if (!views[key]) {
            const other = views[key === 'left' ? 'right' : 'left'];
            if (other) { const mirrored = canvas(size), ctx = mirrored.getContext('2d')!; ctx.translate(size, 0); ctx.scale(-1, 1); ctx.drawImage(other, 0, 0); views[key] = mirrored; }
        }
    }
    return { views, warnings, height };
}
export async function generateDirectionSheet(draft: DirectionDraft, config: ApiConfig, run: EditImageRunner, valid: () => boolean,
    onProgress: (value: number) => void, onTaskId: (value: string) => void) {
    const problem = directionInputProblem(draft); if (problem) throw new Error(problem);
    const preview = await prepareDirectionViews(draft, valid), refs: string[] = [];
    for (const key of (draft.mode === 'complete' ? VIEW_KEYS : ['front'] as const)) {
        // Only send supplied references: prompt order remains exactly the same as the actual request.
        if (draft.views[key] && preview.views[key]) {
            const view = preview.views[key]!, reference = canvas(Math.max(512, view.width)), ctx = reference.getContext('2d')!;
            // API references must exceed the 300px minimum; export cells keep the selected size.
            ctx.imageSmoothingEnabled = draft.style !== 'pixel';
            ctx.drawImage(view, 0, 0, reference.width, reference.height);
            refs.push(reference.toDataURL('image/png'));
        }
    }
    const prompt = directionPrompt(draft), blank = canvas(draft.cellSize * 3);
    if (!refs.length) { const ctx = blank.getContext('2d')!; ctx.fillStyle = draft.color; ctx.fillRect(0, 0, blank.width, blank.height); }
    if (!valid()) throw new Error('工具已关闭，已停止处理。');
    let receivingProgress = true, urls: string[] | null;
    try {
        urls = await run(refs[0] || blank.toDataURL('image/png'), prompt, { ...config }, '1:1', draft.resolution, {
            rawPrompt: true, refImages: refs.slice(1), platformGroup: draft.group, savedApiKeyId: draft.savedApiKeyId || undefined, onRemoteTaskId: onTaskId,
            sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' },
            onProgress: value => { if (receivingProgress && valid()) onProgress(Math.max(5, Math.min(88, Math.round(value * .88)))); },
        });
    } finally { receivingProgress = false; }
    if (!valid()) throw new Error('工具已关闭，已停止处理。');
    if (!urls?.[0]) throw new Error('模型未返回图片，当前设置与上一版结果已保留。');
    const image = await loadLocalImage({ url: urls[0] });
    if (!valid()) throw new Error('工具已关闭，已停止处理。');
    const grid = draft.mode === 'complete' ? 2 : 3, warnings = [...preview.warnings];
    if (Math.abs(image.width / image.height - 1) > .03) throw new Error('模型未返回方形方向图，已停止切格；请检查模型比例支持后重试。');
    const cells: Partial<Record<DirectionId, HTMLCanvasElement>> = {};
    const heights: number[] = [];
    const ids = draft.mode === 'complete' ? [...DIAGONALS] : DIRECTION_CELLS.map(cell => cell.id);
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i]; if (draft.mode === 'complete' && !draft.targets.includes(id as typeof DIAGONALS[number])) continue;
        const rect = directionCellRect(image.width, image.height, i, grid), cell = canvas(rect.width, rect.height);
        cell.getContext('2d')!.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
        const cut = subject(cell, draft, true);
        if (!cut.bounds || cut.bounds.count / (cell.width * cell.height) < .004) throw new Error(`「${DIRECTION_CELLS.find(c => c.id === id)!.label}」格为空或主体过少，已保留上一版结果，请调整提示后重试。`);
        if (draft.background !== 'keep' && (cut.bounds.x < 2 || cut.bounds.y < 2 || cut.bounds.x + cut.bounds.width > cell.width - 2 || cut.bounds.y + cut.bounds.height > cell.height - 2)) warnings.push(`${DIRECTION_CELLS.find(c => c.id === id)!.label}可能碰到格边，请检查完整性。`);
        heights.push(cut.bounds.height / cell.height);
        cells[id] = fitSubject(cut, draft, draft.alignment === 'height' && draft.background !== 'keep' ? preview.height : undefined);
        onProgress(89 + Math.round(i / ids.length * 6));
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!valid()) throw new Error('工具已关闭，已停止处理。');
    }
    if (Math.max(...heights) / Math.min(...heights) > 1.18) warnings.push('部分方向的原始身高差较大，请检查角色比例。');
    if (draft.mode === 'complete') for (const key of VIEW_KEYS) if (preview.views[key]) cells[key] = preview.views[key];
    if (preview.views.front) cells.center = preview.views.front;
    const sheet = canvas(draft.cellSize * 3), ctx = sheet.getContext('2d')!;
    for (let i = 0; i < DIRECTION_CELLS.length; i++) {
        const cell = cells[DIRECTION_CELLS[i].id]; if (cell) ctx.drawImage(cell, i % 3 * draft.cellSize, Math.floor(i / 3) * draft.cellSize);
    }
    return { sheet, cells, prompt, warnings: [...new Set(warnings)] };
}
export async function directionMediaBlob(media: LocalMedia) { return localImageBlob(await loadLocalImage(media)); }
export { loadLocalImage, localImageBlob };
