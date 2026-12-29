import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { assetStore } from '../../utils/assetStore';
import { isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import { designNeedsReference, interiorProblem, interiorPrompt, type InteriorDraft, type InteriorMedia, type InteriorToolId } from './interiorDesign';

export async function interiorMediaUrl(media: InteriorMedia): Promise<string> {
    if (media.assetId) {
        await assetStore.init();
        const url = await assetStore.getAssetUrl(media.assetId);
        if (url) return url;
        throw new Error('原始图片缓存不可用，请重新添加图片。');
    }
    if (!media.url) throw new Error('图片地址为空，请重新添加图片。');
    return media.url;
}

export async function importInteriorImage(file: File): Promise<InteriorMedia> {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('请使用 PNG、JPG 或 WebP 图片。');
    if (file.size > 10 * 1024 * 1024) throw new Error('图片超过 10 MB，请缩小后再添加。');
    const bitmap = await createImageBitmap(file);
    try {
        if (bitmap.width * bitmap.height > 16_777_216) throw new Error('图片超过 1600 万像素，请缩小后再添加。');
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法读取图片，请重试。');
        ctx.drawImage(bitmap, 0, 0);
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('图片转换失败')), 'image/png'));
        const stored = await storeLayerSplitBlobs([blob], [file.name], `interior-input-${crypto.randomUUID()}`);
        return { name: file.name, width: bitmap.width, height: bitmap.height,
            url: stored.usedOss ? stored.remoteUrls[0] : '', assetId: stored.usedOss ? undefined : stored.assetIds[0] };
    } finally { bitmap.close(); }
}

export async function runInteriorDesign(tool: InteriorToolId, draft: InteriorDraft, config: ApiConfig, run: EditImageRunner,
    onProgress: (value: number) => void, onRemoteTaskId: (id: string) => void) {
    const snapshot = structuredClone(draft), model = { ...config }, problem = interiorProblem(tool, snapshot);
    if (problem) throw new Error(problem);
    const prompt = interiorPrompt(tool, snapshot), source = await interiorMediaUrl(snapshot.source!);
    const refImages = designNeedsReference(tool) ? [await interiorMediaUrl(snapshot.reference!)] : [];
    let receiving = true;
    try {
        const urls = await run(source, prompt, model, snapshot.ratio, snapshot.resolution, {
            rawPrompt: true, preserveImageDimensions: true, refImages, platformGroup: snapshot.platformGroup,
            genUseAliyunOss: isGlobalOssUploadEnabled(),
            sourceSettings: { ratio: snapshot.ratio, resolution: snapshot.resolution,
                gptImage2AspectRatio: snapshot.ratio, gptImage2Resolution: snapshot.resolution },
            onProgress: value => { if (receiving) onProgress(value); }, onRemoteTaskId,
        });
        if (!urls?.[0]) throw new Error('模型未返回图片，可调整参数后手动重试。');
        return { url: urls[0], prompt };
    } finally { receiving = false; }
}

export async function storeInteriorResult(url: string, name: string, id: string, size?: { width: number; height: number }): Promise<Partial<HistoryItem>> {
    let blob = await getBlobFromUrl(url, { compressForApi: false });
    const bitmap = await createImageBitmap(blob);
    const { width, height } = size || bitmap;
    try {
        if (size && (width !== bitmap.width || height !== bitmap.height)) {
            const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
            const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法调整输出尺寸，请重试。');
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bitmap, 0, 0, width, height);
            blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('放大结果保存失败')), 'image/png'));
        }
    } finally { bitmap.close(); }
    const stored = await storeLayerSplitBlobs([blob], [name], id);
    return { url: stored.layerUrls[0], originalUrl: stored.usedOss ? stored.remoteUrls[0] : undefined, width, height,
        ...(stored.usedOss ? { _ossRemoteUrl: stored.remoteUrls[0], _ossThumbnailUrl: stored.thumbnailUrls[0],
            _globalOssUrlOnly: true, ossUploaded: true } : { _assetId: stored.assetIds[0] }) };
}
