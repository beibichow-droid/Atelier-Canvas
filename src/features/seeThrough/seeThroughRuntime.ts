import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import { blobToDataURL, getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { localComfyResponse, localModelCommand } from '../../services/localModels';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import { readMotionAssetFile, motionHistoryAsset } from '../../app/studioShell/studioMotionAssets';
import { createHistoryTimeFields } from '../../utils/historySort';
import { addDeletedHistoryIds, persistHistoryToStorage } from '../../utils/historyPersistence';
import { characterPartLabel, type CharacterLayer, type SeeThroughOptions } from './seeThrough';

export type CharacterInstallProgress = { phase: string; message: string; receivedBytes: number; totalBytes: number; root: string };
export function deleteCharacterHistory(items: HistoryItem[], groupId: string): Set<string> {
    const ids = new Set(items.filter(item => item.studioTool === 'see-through' && item.layerSplitGroupId === groupId).map(item => item.id));
    addDeletedHistoryIds(ids);
    return ids;
}

export async function prepareCharacterLocal(options: SeeThroughOptions, stopped: () => boolean, onProgress: (progress: CharacterInstallProgress) => void) {
    let polling = false, active = true;
    const timer = setInterval(() => {
        if (stopped()) { void localModelCommand('see_through_install_cancel').catch(() => {}); return; }
        if (polling) return;
        polling = true;
        void localModelCommand<CharacterInstallProgress>('see_through_install_status').then(value => {
            if (active && !stopped()) onProgress(value);
        }).catch(() => {}).finally(() => { polling = false; });
    }, 400);
    try {
        if (stopped()) throw new Error('已停止模型下载。');
        await localModelCommand('see_through_install', { options });
        if (stopped()) throw new Error('已停止，已下载文件保留在当前缓存。');
    } finally { active = false; clearInterval(timer); }
}

export async function layerPixels(blob: Blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) { bitmap.close(); throw new Error('无法创建图层画布'); }
    ctx.drawImage(bitmap, 0, 0); bitmap.close();
    return { canvas, ctx, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

export async function runCharacterLocal(config: ApiConfig, file: Blob, options: SeeThroughOptions, task: {
    taskId: string; nodeId: string; isCurrent: () => boolean; onProgress: (progress: number, message?: string) => void;
}): Promise<{ blob: Blob; name: string }[]> {
    if (config.localComfy?.model !== 'see-through') throw new Error('请选择已配置的本地 See-through 接入');
    const response = await localComfyResponse(config, { images: [await blobToDataURL(file)], seeThrough: options }, task);
    const json = await response.json() as { data?: { url?: string; name?: string }[] };
    if (!Array.isArray(json.data) || !json.data.length || json.data.length > 96) throw new Error('本地模型没有返回角色图层');
    const layers = [];
    for (const layer of json.data) {
        if (!layer.url?.startsWith('data:image/png;base64,') || !layer.name?.trim()) throw new Error('本地模型返回的图层无效');
        layers.push({ blob: await getBlobFromUrl(layer.url, { compressForApi: false }), name: characterPartLabel(layer.name) });
    }
    return layers;
}

export async function saveCharacterLayer(blob: Blob, name: string, groupId: string, index: number, modelName: string): Promise<CharacterLayer> {
    const bitmap = await createImageBitmap(blob), width = bitmap.width, height = bitmap.height; bitmap.close();
    const id = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [name], id);
    const history = { id, type: 'image' as const, status: 'completed' as const, progress: 100, modelName,
        ...createHistoryTimeFields(Date.now()), prompt: `角色分层 · ${name}`, studioTool: 'see-through' as const,
        layerSplitGroupId: groupId, layerSplitIndex: index, width, height,
        url: saved.layerUrls[0], originalUrl: saved.remoteUrls[0], _assetId: saved.assetIds[0] || undefined,
        ...(saved.usedOss ? { _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: saved.remoteUrls[0], _ossThumbnailUrl: saved.layerUrls[0] } : {}),
    };
    await persistHistoryToStorage([history], { force: true });
    return { id, name, width, height, url: saved.remoteUrls[0], assetId: saved.assetIds[0] || undefined, visible: true, history };
}

export async function exportCharacterPsd(layers: CharacterLayer[]): Promise<Blob> {
    if (!layers.length) throw new Error('请先生成图层');
    const { width, height } = layers[0];
    if (width * height * layers.length > 64 * 1024 * 1024) throw new Error('图层总像素过大，请先导出全部 PNG，或使用较小原图分层后导出 PSD。');
    const composite = document.createElement('canvas'); composite.width = width; composite.height = height;
    const ctx = composite.getContext('2d'); if (!ctx) throw new Error('无法创建 PSD');
    const records = [];
    for (const layer of layers) {
        const { canvas, pixels } = await layerPixels(await readMotionAssetFile(motionHistoryAsset(layer.history)));
        if (canvas.width !== width || canvas.height !== height) throw new Error('图层尺寸不一致，不能导出 PSD');
        records.push({ name: layer.name, pixels, opacity: 1, visible: layer.visible, canvas });
    }
    for (const layer of [...records].reverse()) if (layer.visible) ctx.drawImage(layer.canvas, 0, 0);
    return encodeLayeredPsd(width, height, records, ctx.getImageData(0, 0, width, height).data);
}
