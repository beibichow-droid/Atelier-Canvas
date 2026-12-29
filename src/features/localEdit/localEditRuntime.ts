import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { assetStore } from '../../utils/assetStore';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { loadChatApiProtocol } from '../../utils/webSearchChat';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { buildLocalEditPlan, localRecognitionPrompt, parseLocalRecognition, type LocalEditProject, type LocalMedia } from './localEdit';
import { createMaterialRenderer } from './materialPreview';

export async function localMediaUrl(media: LocalMedia): Promise<string> {
    if (media.assetId) { await assetStore.init(); const url = await assetStore.getAssetUrl(media.assetId); if (url) return url; throw new Error('本地图片不可用，请重新导入。'); }
    if (!media.url) throw new Error('图片地址为空，请重新导入。');
    return media.url;
}

export async function loadLocalImage(media: LocalMedia) {
    const bitmap = await createImageBitmap(await getBlobFromUrl(await localMediaUrl(media), { compressForApi: false }));
    try {
        if (bitmap.width * bitmap.height > 16_777_216) throw new Error('图片超过 1600 万像素，请缩小后导入。');
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('图片读取失败'); ctx.drawImage(bitmap, 0, 0); return canvas;
    } finally { bitmap.close(); }
}

export function localImageBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片保存失败')), 'image/png'));
}

export async function saveLocalMedia(canvas: HTMLCanvasElement, name: string, id: string): Promise<LocalMedia> {
    const stored = await storeLayerSplitBlobs([await localImageBlob(canvas)], [name], id);
    return stored.usedOss ? { url: stored.remoteUrls[0], name } : { url: '', assetId: stored.assetIds[0], name };
}

export function localMarkedImage(source: HTMLCanvasElement, project: LocalEditProject, marked: boolean): string {
    const scale = Math.min(1, 1280 / Math.max(source.width, source.height)), canvas = document.createElement('canvas');
    canvas.width = Math.round(source.width * scale); canvas.height = Math.round(source.height * scale);
    const ctx = canvas.getContext('2d')!; ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (marked) for (const mark of project.marks) {
        const radius = Math.max(12, canvas.width * .014), x = mark.point.x * canvas.width, y = mark.point.y * canvas.height;
        ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fillStyle = '#171719'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = `600 ${radius * 1.25}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(mark.id, x, y);
    }
    return canvas.toDataURL('image/png');
}

export async function recognizeLocalMarks(project: LocalEditProject, config: ApiConfig, signal: AbortSignal) {
    const source = await loadLocalImage(project.source); signal.throwIfAborted();
    const images = [false, true].map(marked => localMarkedImage(source, project, marked));
    const accountText = await requestCanvasAccountVision(config, localRecognitionPrompt(project.marks), images, signal);
    if (accountText !== null) {
        signal.throwIfAborted();
        return parseLocalRecognition(accountText, project.marks);
    }
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id);
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), config.savedApiKeyId,
        { platformGroup: project.chatGroup, modelId: config.id, modelName: config.modelName, baseUrl, modelSavedApiKeyId: config.savedApiKeyId });
    if (!baseUrl || (!apiKey && !config.localNoAuth)) throw new Error('请先配置支持图片输入的看图模型。');
    const apiProtocol = config.chatProtocol || loadChatApiProtocol();
    const response = await postAgentChatRequest({ format: 'openai', apiProtocol, baseUrl, apiKey,
        modelId: config.id, modelName: config.modelName || config.id, stream: true, maxTokens: 6000, temperature: .2, signal,
        messages: [{ role: 'user', content: [{ type: 'text', text: localRecognitionPrompt(project.marks) },
            ...images.map(url => ({ type: 'image_url' as const, image_url: { url } }))] }] });
    if (!response.ok) throw new Error(`识别请求失败（HTTP ${response.status}），请检查看图模型配置。`);
    const text = await readAgentChatStream({ response, format: apiProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai', onDelta: () => {} });
    signal.throwIfAborted(); return parseLocalRecognition(text, project.marks);
}

/** Capture source, target order and material parameters before asynchronous preparation. */
export async function runLocalEdit(project: LocalEditProject, config: ApiConfig, run: EditImageRunner, onProgress: (n: number) => void) {
    const snapshot = structuredClone(project), model = { ...config }, plan = buildLocalEditPlan(snapshot);
    const source = await loadLocalImage(snapshot.source), references: string[] = [];
    for (const ref of plan.references) {
        const mark = snapshot.marks.find(m => m.id === ref.markId)!;
        if (ref.mode === 'replaceImage') references.push((await loadLocalImage(mark.replacement!)).toDataURL('image/png'));
        else {
            const texture = mark.texture ? await loadLocalImage(mark.texture) : undefined;
            const renderer = createMaterialRenderer(640);
            try { references.push(renderer.render(mark.material, texture).toDataURL('image/png')); }
            finally { renderer.dispose(); }
        }
    }
    let receivingProgress = true;
    let urls: string[] | null;
    try {
        urls = await run(source.toDataURL('image/png'), plan.prompt, model, 'Auto', snapshot.resolution, {
            rawPrompt: true, preserveImageDimensions: true, refImages: references, platformGroup: snapshot.imageGroup,
            sourceSettings: { gptImageOutputFormat: 'png' }, onProgress: value => { if (receivingProgress) onProgress(value); },
        });
    } finally { receivingProgress = false; }
    if (!urls?.[0]) throw new Error('模型没有返回图片，请重试。');
    return { url: urls[0], prompt: plan.prompt };
}
