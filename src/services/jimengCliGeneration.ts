import type { CanvasNode } from '../types';
import type { ThreeDGenerationRequest, ThreedMeta } from '../features/threeD/threeDModel';
import { getJimeng3DModel, getJimengCanvasBackground, getJimengCanvasModel, getJimengCanvasQuality } from '../utils/jimengCanvasModels';
import { getJimengCliAudioModel } from '../utils/jimengCliAudio';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import { mergeConnectedReferenceUrls, referenceStripIdentityKey } from '../utils/connectedReferenceStripUtils';
import { PROMPT_REFERENCE_TOKEN_REGEX, parsePromptReferenceTokenPosition } from '../utils/referenceStripAtTag';
import {
    ensureJimengCliProxy,
    isJimengCliImageModel,
    isJimengCliVideoModel,
    jimengCliModelVersion,
    queryJimengCliMedia,
    resolveJimengCliMediaUrl,
    JIMENG_CLI_BUILTIN_PROXY_URL,
    type JimengCliQueryResult,
} from '../utils/jimengCliUrl';

const JIMENG_POLL_INTERVAL_MS = 10_000;
const JIMENG_POLL_MAX = 720;

export const JIMENG_CLI_UPSCALE_RESOLUTIONS = ['2K', '4K', '8K'] as const;
export const JIMENG_CLI_VIDEO_UPSCALE_RESOLUTIONS = ['2K', '4K'] as const;
export const JIMENG_VIDEO_UPSCALE_MODELS = [
    { id: '', label: '即梦智能超清' },
    { id: 'video_upscale_mediakit_fast', label: '火山 · 快速' },
    { id: 'video_upscale_mediakit_standard', label: '火山 · 标准' },
    { id: 'video_upscale_mediakit_professional', label: '火山 · 专业' },
    { id: 'video_upscale_mediakit_generative', label: '火山 · 生成式' },
];
export function jimengVideoUpscaleResolutions(model?: string): readonly string[] {
    return model && JIMENG_VIDEO_UPSCALE_MODELS.some(item => item.id === model)
        ? ['1080P', '2K', '4K', '6K', '8K'] : JIMENG_CLI_VIDEO_UPSCALE_RESOLUTIONS;
}

interface CanvasGenerationResponse extends Omit<JimengCliQueryResult, 'status'> {
    status: 'pending' | 'succeeded' | 'failed' | 'confirmation_required';
    node_id?: string;
    credit_ceiling?: number;
    output_count?: number;
    model?: string;
    resolution?: string;
    jimeng_pending?: boolean;
    detail?: string;
}

const creditWaits = new Map<string, Promise<CanvasGenerationResponse>>();
const creditKey = (id: string) => `jimeng-canvas-confirmation:${id}`;

export async function resumeJimengCliConfirmation(submitId: string): Promise<JimengCliQueryResult | null> {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(creditKey(submitId)) : null;
    if (!saved) return null;
    const data = JSON.parse(saved) as CanvasGenerationResponse;
    if (data.submit_id !== submitId) throw new Error('积分确认任务身份不一致');
    return await confirmCanvasCredits(data) as JimengCliQueryResult;
}

async function confirmCanvasCredits(data: CanvasGenerationResponse, onSubmitted?: (id: string) => void, onProgress?: (message: string) => void): Promise<CanvasGenerationResponse> {
    if (data.submit_id) onSubmitted?.(data.submit_id);
    if (data.status !== 'confirmation_required') return data;
    if (!(data.submit_id?.startsWith('canvas-generation:') || data.submit_id?.startsWith('canvas-upscale:') || data.submit_id?.startsWith('canvas-video-upscale:')) || !data.node_id?.startsWith('node_')) throw new Error('即梦画布未返回有效任务身份');
    if (typeof data.credit_ceiling !== 'number' || !Number.isSafeInteger(data.credit_ceiling) || data.credit_ceiling < 0) throw new Error('即梦画布未返回有效积分报价');
    const active = creditWaits.get(data.submit_id);
    if (active) return active;
    // Save public recovery data before showing the dialog; never store approval tokens.
    if (typeof localStorage !== 'undefined') localStorage.setItem(creditKey(data.submit_id), JSON.stringify(data));
    onProgress?.(`等待积分确认 · 最多 ${data.credit_ceiling} 积分，尚未提交生成`);
    const pending = requestCanvasCredits(data);
    creditWaits.set(data.submit_id, pending);
    try { return await pending; }
    finally { creditWaits.delete(data.submit_id); }
}

async function requestCanvasCredits(data: CanvasGenerationResponse): Promise<CanvasGenerationResponse> {
    const { ask } = await import('@tauri-apps/plugin-dialog');
    const outputs = data.kind === 'image' && Number.isSafeInteger(data.output_count) && data.output_count! > 1
        ? `将生成 ${data.output_count} 张图片，` : data.kind === 'audio' ? '生成音频' : '生成';
    const accepted = await ask(`本次即梦画布${outputs}最多消耗 ${data.credit_ceiling} 积分，是否继续？`, {
        title: '即梦生成积分确认', kind: 'info', okLabel: '确认生成', cancelLabel: '取消',
    });
    if (!accepted) {
        const error = '已取消生成，未提交扣费任务';
        if (typeof localStorage !== 'undefined') localStorage.setItem(creditKey(data.submit_id!), JSON.stringify({ status: 'failed', submit_id: data.submit_id, error }));
        throw new Error(error);
    }
    // From here the outcome may be ambiguous: query this identity, never approve/run again automatically.
    if (typeof localStorage !== 'undefined') localStorage.removeItem(creditKey(data.submit_id!));
    const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/canvas/confirm`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submit_id: data.submit_id, node_id: data.node_id, credit_ceiling: data.credit_ceiling, resolution: data.resolution, model: data.model }),
    }).catch(() => { throw new JimengCliPendingError({ submitId: data.submit_id || '', kind: data.kind, message: '积分确认后连接中断，请刷新原任务查询，避免重复提交' }); });
    const result = await res.json().catch(() => { throw new JimengCliPendingError({ submitId: data.submit_id!, kind: data.kind, message: '积分确认结果无法读取，请刷新原任务查询' }); });
    if (!res.ok) throw new Error(result.detail || result.error || '积分确认失败');
    return result;
}

type JimengReferenceMeta = { type: 'image' | 'video' | 'audio'; assetId?: string };

function referenceMetadata(url: string, metadata: Map<string, JimengReferenceMeta>): JimengReferenceMeta {
    const identity = referenceStripIdentityKey(url);
    const declared = metadata.get(url) || [...metadata].find(([key]) => referenceStripIdentityKey(key) === identity)?.[1];
    if (declared) return declared;
    return { type: /\.(mp4|mov|webm)(?:[?#]|$)|^data:video\//i.test(url) ? 'video'
        : /\.(mp3|wav|m4a|aac|ogg|flac)(?:[?#]|$)|^data:audio\//i.test(url) ? 'audio' : 'image' };
}

export function collectJimengCliReferences(
    urls: string[],
    metadata: Map<string, JimengReferenceMeta>,
    frames?: { first?: string | null; last?: string | null },
): { images: Array<{ url: string; role?: string }>; videos: string[]; audios: string[] } {
    if (frames) {
        if (!frames.first) throw new Error('首尾帧模式请先连接首帧');
        return { images: [{ url: frames.first, role: 'first_frame' },
            ...(frames.last ? [{ url: frames.last, role: 'last_frame' }] : [])], videos: [], audios: [] };
    }
    const images: Array<{ url: string }> = [], videos: string[] = [], audios: string[] = [];
    // Metadata describes the visible slots; it must not append hidden/mirrored inputs.
    for (const url of urls) {
        const { type } = referenceMetadata(url, metadata);
        if (type === 'video') videos.push(url);
        else if (type === 'audio') audios.push(url);
        else images.push({ url });
    }
    return { images, videos, audios };
}

/** Freeze the same ordered references used by the canvas strip before resolving local/OSS originals. */
export function prepareJimengCliReferenceInput(params: {
    node: CanvasNode;
    modelId: string;
    connectedUrls: string[];
    metadata: Map<string, JimengReferenceMeta>;
    prompt: string;
    frames?: { first?: string | null; last?: string | null };
}) {
    const { node, modelId, metadata, frames } = params;
    const isImage = isJimengCliImageModel(modelId);
    const visible = (url: string) => !isImage || referenceMetadata(url, metadata).type === 'image';
    const fromConnections = params.connectedUrls.filter(visible);
    const ordered = frames ? [frames.first, frames.last].filter((url): url is string => Boolean(url))
        : mergeConnectedReferenceUrls({
            fromConnections,
            fromSettings: ((node.settings?.referenceImages as string[] | undefined) || []).filter(visible),
            order: node.settings?.inputImageOrder as string[] | undefined,
            connectionAssetIds: fromConnections.map((url) => referenceMetadata(url, metadata).assetId),
        });
    const refs = collectJimengCliReferences(ordered, metadata, frames);
    const model = getJimengCanvasModel(modelId);
    if (!model) throw new Error('此旧型号未在官方画布 CLI 当前目录中提供，请重新选择即梦模型');
    if (model.model === 'dreamina_vidu_q4' && !refs.images.length) throw new Error('Vidu Q4 至少需要 1 张参考图');
    const limits = model.limits;
    const counts = [refs.images.length, refs.videos.length, refs.audios.length];
    if (counts.some((count, i) => count > limits[i]) || counts.reduce((sum, count) => sum + count, 0) > limits[3]) {
        throw new Error(isImage ? `即梦生图最多支持 ${limits[0]} 张参考图`
            : `此模型最多支持 ${limits[0]} 张图、${limits[1]} 段视频、${limits[2]} 段音频，总计 ${limits[3]} 个素材`);
    }
    const indices = { image: 0, video: 0, audio: 0 };
    const labels = ordered.map((url) => {
        const type = frames ? 'image' : referenceMetadata(url, metadata).type;
        const index = ++indices[type];
        // CLI has no structured @ binding. Use textual references to each media type's upload order.
        return type === 'image' ? `图片${index}` : `第${index}段参考${type === 'video' ? '视频' : '音频'}`;
    });
    const prompt = params.prompt.replace(PROMPT_REFERENCE_TOKEN_REGEX, (token) => {
        const position = parsePromptReferenceTokenPosition(token, ordered.map((url, index) => ({
            position1Based: index + 1, mediaType: frames ? 'image' : referenceMetadata(url, metadata).type,
        })));
        if (!position || !labels[position - 1]) throw new Error(`参考标签 ${token} 没有对应素材，请重新选择参考图片或视频`);
        return labels[position - 1];
    });
    const referenceAssetIds = new Map<string, string>();
    for (const url of ordered) {
        const assetId = referenceMetadata(url, metadata).assetId;
        if (assetId) referenceAssetIds.set(url, assetId);
    }
    return { ...refs, prompt, referenceAssetIds };
}

export class JimengCliPendingError extends Error {
    jimengPending = true;
    submitId: string;
    kind: 'image' | 'video' | 'audio' | 'model3d';
    queueInfo: Record<string, unknown>;

    constructor(info: { submitId: string; kind?: string; queueInfo?: Record<string, unknown>; message?: string }) {
        super(info.message || '即梦任务排队中，可继续等待或手动查询');
        this.submitId = info.submitId;
        this.kind = info.kind === 'model3d' || info.kind === 'video' || info.kind === 'audio' ? info.kind : 'image';
        this.queueInfo = info.queueInfo || {};
    }
}

function parseAspectRatio(value: string | undefined): number | null {
    const match = String(value || '').trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    return width > 0 && height > 0 ? width / height : null;
}

async function placeImageInAspectRatio(blob: Blob, aspectRatio?: string): Promise<Blob> {
    const targetRatio = parseAspectRatio(aspectRatio);
    if (!targetRatio) return blob;

    const imageUrl = URL.createObjectURL(blob);
    try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
            const element = new Image();
            element.onload = () => resolve(element);
            element.onerror = () => reject(new Error('无法读取即梦参考图'));
            element.src = imageUrl;
        });
        const sourceRatio = image.naturalWidth / image.naturalHeight;
        if (Math.abs(sourceRatio - targetRatio) < 0.005) return blob;

        const maxEdge = 2048;
        let width = Math.max(image.naturalWidth, Math.round(image.naturalHeight * targetRatio));
        let height = Math.round(width / targetRatio);
        if (Math.max(width, height) > maxEdge) {
            const scale = maxEdge / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return blob;
        context.fillStyle = '#000';
        context.fillRect(0, 0, width, height);
        const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
        const drawWidth = Math.round(image.naturalWidth * scale);
        const drawHeight = Math.round(image.naturalHeight * scale);
        context.drawImage(image, Math.round((width - drawWidth) / 2), Math.round((height - drawHeight) / 2), drawWidth, drawHeight);
        return await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('即梦参考图画幅处理失败'))), 'image/png'),
        );
    } finally {
        URL.revokeObjectURL(imageUrl);
    }
}

export async function refUrlToSendable(
    url: string,
    kind: 'image' | 'video' | 'audio' | 'model3d',
    temporaryFiles: string[],
    assetId?: string,
    aspectRatio?: string,
): Promise<string> {
    const u = String(url || '').trim();
    if (!u) return u;
    let blob: Blob;
    if (kind === 'model3d') {
        blob = await getBlobFromUrl(u, { compressForApi: false });
    } else {
        const { prepareAssetForModel, materializePreparedAssetBlob } = await import('../utils/modelAssetTransport');
        const { resolveGlobalOssThumbnailToOriginalUrl } = await import('../utils/globalOssMaterial');
        const { stripOssImageProcessParams } = await import('../utils/ossThumbLodUrl');
        const originalRef = /^https?:\/\//i.test(u)
            ? stripOssImageProcessParams(resolveGlobalOssThumbnailToOriginalUrl(u) || u) : u;
        try {
            const prepared = await prepareAssetForModel({
                assetRef: originalRef,
                assetId,
                modelId: 'jimeng-cli',
                purpose: `${kind}-reference`,
                requestedTransportMode: 'direct-file',
                allowReadVideoBlob: true,
            });
            if (!aspectRatio && prepared.type === 'local-file') return prepared.absolutePath;
            if (!aspectRatio && prepared.type === 'url') return prepared.url;
            blob = await materializePreparedAssetBlob(prepared, { allowReadVideoBlob: true });
        } catch {
            blob = await getBlobFromUrl(originalRef, { compressForApi: false });
        }
        if (aspectRatio && kind === 'image') blob = await placeImageInAspectRatio(blob, aspectRatio);
    }
    // Blob-only edits are written once as binary; JSON carries only a path, never a large Base64 copy.
    const { tempDir, join } = await import('@tauri-apps/api/path');
    const { writeBlobToFile } = await import('../utils/tauriBinaryIpc');
    const suffix = kind === 'model3d' ? 'glb' : ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/webm': 'webm',
        'video/quicktime': 'mov', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a',
        'audio/ogg': 'ogg', 'audio/flac': 'flac' } as Record<string, string>)[blob.type]
        || (kind === 'image' ? 'png' : kind === 'video' ? 'mp4' : 'mp3');
    const path = await join(await tempDir(), `jimeng_canvas_ref_${crypto.randomUUID()}.${suffix}`);
    temporaryFiles.push(path);
    await writeBlobToFile(path, blob);
    return path;
}

async function cleanupReferences(paths: string[]): Promise<void> {
    if (!paths.length) return;
    const { remove } = await import('@tauri-apps/plugin-fs');
    await Promise.allSettled(paths.map((path) => remove(path)));
}

async function pollUntilDone(
    submitId: string,
    kind: 'image' | 'video' | 'audio' | 'model3d',
    onProgress?: (msg: string) => void,
): Promise<string[]> {
    for (let i = 0; i < JIMENG_POLL_MAX; i++) {
        let result: JimengCliQueryResult;
        try { result = await queryJimengCliMedia(submitId, kind); }
        catch (error) {
            const message = `即梦任务已提交，查询暂时失败，可手动查询：${error instanceof Error ? error.message : String(error)}`;
            onProgress?.(message);
            throw new JimengCliPendingError({ submitId, kind, message });
        }
        if (result.status === 'succeeded' && result.urls?.length) {
            return result.urls.map(resolveJimengCliMediaUrl);
        }
        if (result.status === 'failed') {
            throw new Error(result.error || '即梦任务失败');
        }
        const qi = result.queue_info || {};
        const idx = qi.queue_idx as number | undefined;
        const len = qi.queue_length as number | undefined;
        const msg =
            idx != null && len != null
                ? `即梦云端排队中（第 ${idx}/${len} 位）`
                : result.message || '即梦云端生成中';
        onProgress?.(msg);
        await new Promise((r) => setTimeout(r, JIMENG_POLL_INTERVAL_MS));
    }
    throw new JimengCliPendingError({
        submitId,
        kind,
        message: '即梦任务仍在排队，可稍后手动查询',
    });
}

function parseJimengCliResolution(node: CanvasNode): string | undefined {
    const res = String(node.settings?.resolution || '').trim();
    if (!res || /^auto$/i.test(res)) return undefined;
    return res;
}

export async function runJimengCliImageGeneration(params: {
    node: CanvasNode;
    modelId: string;
    prompt: string;
    referenceImages: string[];
    onProgress?: (msg: string) => void;
    onSubmitted?: (submitId: string) => void;
    referenceAssetIds?: Map<string, string>;
    /** 扩图：按请求宽高出图，不要用参考图自适应尺寸覆盖画框 */
    forceSize?: boolean;
}): Promise<string[]> {
    const { node, modelId, prompt, referenceImages, onProgress, onSubmitted, referenceAssetIds, forceSize } = params;
    const model = jimengCliModelVersion(modelId);
    if (forceSize) throw new Error('画布 CLI 不支持自定义扩图尺寸，请选择其他渠道的模型');
    await ensureJimengCliProxy();
    const temporaryFiles: string[] = [];
    try {
        const maxImages = getJimengCanvasModel(modelId)?.limits[0] ?? 10;
        if (referenceImages.length > maxImages) throw new Error(`即梦生图最多支持 ${maxImages} 张参考图`);
        const refs: string[] = [];
        for (const url of referenceImages) refs.push(await refUrlToSendable(url, 'image', temporaryFiles, referenceAssetIds?.get(url)));
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/generate/image`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt,
                model,
                aspect_ratio: node.settings?.ratio,
                resolution: parseJimengCliResolution(node),
                reference_images: refs.filter(Boolean),
                quality: getJimengCanvasQuality(modelId, node.settings?.gptImageQuality),
                background: getJimengCanvasBackground(modelId, node.settings?.jimengBackground),
            }),
        });
        const data = (await confirmCanvasCredits(await res.json(), onSubmitted, onProgress)) as {
            status?: string;
            urls?: string[];
            submit_id?: string;
            jimeng_pending?: boolean;
            submitId?: string;
            queue_info?: Record<string, unknown>;
            message?: string;
            error?: string;
            detail?: string;
        };
        if (!res.ok && res.status !== 202) {
            throw new Error(String(data.detail || data.error || `即梦文生图失败 HTTP ${res.status}`));
        }
        const submitId = String(data.submit_id || data.submitId || '').trim();
        if (data.status === 'succeeded' && data.urls?.length) {
            return data.urls.map(resolveJimengCliMediaUrl);
        }
        if (data.jimeng_pending || res.status === 202 || data.status === 'pending') {
            if (!submitId) {
                throw new Error(data.message || '即梦任务排队中但未返回 submit_id');
            }
            return pollUntilDone(submitId, 'image', onProgress);
        }
        throw new Error(data.message || data.error || '即梦 CLI 未返回图片');
    } finally { await cleanupReferences(temporaryFiles); }
}

export async function runJimengCliImageUpscale(params: {
    image: string;
    assetId?: string;
    resolution: string;
    onProgress?: (message: string) => void;
    onSubmitted?: (submitId: string) => void;
}): Promise<string[]> {
    return runJimengCliUpscale({ ...params, source: params.image }, 'image');
}

export async function runJimengCliVideoUpscale(params: {
    video: string;
    model?: string;
    assetId?: string;
    resolution: string;
    onProgress?: (message: string) => void;
    onSubmitted?: (submitId: string) => void;
}): Promise<string[]> {
    return runJimengCliUpscale({ ...params, source: params.video }, 'video');
}

async function runJimengCliUpscale(params: {
    source: string; assetId?: string; resolution: string; model?: string;
    onProgress?: (message: string) => void; onSubmitted?: (submitId: string) => void;
}, kind: 'image' | 'video'): Promise<string[]> {
    const resolution = params.resolution.trim().toUpperCase();
    const resolutions = kind === 'video' ? jimengVideoUpscaleResolutions(params.model) : JIMENG_CLI_UPSCALE_RESOLUTIONS;
    if (!resolutions.some((value) => value === resolution)) {
        throw new Error(`即梦${kind === 'video' ? '视频' : ''}超清仅支持 ${resolutions.join('、')}`);
    }
    if (!params.source.trim()) throw new Error(kind === 'video' ? '请先连接输入视频' : '请先连接输入图片');
    await ensureJimengCliProxy();
    const temporaryFiles: string[] = [];
    try {
        const source = await refUrlToSendable(params.source, kind, temporaryFiles, params.assetId);
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/upscale/${kind}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ [kind]: source, resolution: resolution.toLowerCase(), model: params.model || undefined }),
        });
        const data = await confirmCanvasCredits(await res.json(), params.onSubmitted, params.onProgress) as { status?: string; urls?: string[]; submit_id?: string;
            jimeng_pending?: boolean; detail?: string; error?: string; message?: string };
        if (!res.ok && res.status !== 202) {
            throw new Error(data.detail || data.error || `即梦超清失败 HTTP ${res.status}`);
        }
        const submitId = String(data.submit_id || '').trim();
        if (data.status === 'succeeded' && data.urls?.length) return data.urls.map(resolveJimengCliMediaUrl);
        if (data.jimeng_pending || res.status === 202 || data.status === 'pending') {
            if (!submitId) throw new Error('即梦超清任务未返回 submit_id');
            return pollUntilDone(submitId, kind, params.onProgress);
        }
        throw new Error(data.message || data.error || '即梦 CLI 未返回超清结果');
    } finally { await cleanupReferences(temporaryFiles); }
}

export async function runJimengCliVideoGeneration(params: {
    node: CanvasNode;
    modelId: string;
    prompt: string;
    referenceImages: Array<{ url: string; role?: string }>;
    videoUrls?: string[];
    audioUrls?: string[];
    duration?: string;
    aspectRatio?: string;
    resolution?: string;
    onProgress?: (msg: string) => void;
    onSubmitted?: (submitId: string) => void;
    referenceAssetIds?: Map<string, string>;
}): Promise<string[]> {
    const {
        node,
        modelId,
        prompt,
        referenceImages,
        videoUrls = [],
        audioUrls = [],
        duration,
        aspectRatio,
        resolution,
        onProgress,
        onSubmitted,
        referenceAssetIds,
    } = params;
    const model = jimengCliModelVersion(modelId);
    const resolutions = getJimengCanvasModel(modelId)!.resolutions;
    const isSampleModel = model === 'canvas:seedance_2.5_draft' || model === 'canvas:dreamina_kling_45_preview_draft';
    const sampleTitle = model === 'canvas:dreamina_kling_45_preview_draft' ? 'Kling 4.5 Preview 样片' : 'Seedance 2.5 样片';
    if (isSampleModel) {
        const { message } = await import('@tauri-apps/plugin-dialog');
        await message('样片最长存储 14 天，过期后不可再生成正片，具体截止时间以服务端为准。生成完成后，可在视频节点上方工具栏点击「样片转正」。', { title: sampleTitle, kind: 'info' });
    }
    const deliver = async (urls: string[]) => {
        if (isSampleModel) {
            const { message } = await import('@tauri-apps/plugin-dialog');
            await message('样片已生成。样片最长存储 14 天，过期后不可转正，具体截止时间以服务端为准；请在有效期内点击视频节点上方工具栏的「样片转正」。', { title: '样片已完成', kind: 'info' });
        }
        return urls;
    };
    await ensureJimengCliProxy();
    const temporaryFiles: string[] = [];
    try {
        const requestedRatio = aspectRatio || (node.settings?.ratio as string | undefined);
        // 旧模型比例须匹配首帧；保留既有画幅处理。2.5 首尾帧按官方规则跟随首图。
        const bakedReferenceRatio =
            getJimengCanvasModel(modelId)?.model === 'seedance_pro_fast' ? requestedRatio : undefined;
        const images: Array<{ url: string; role?: string }> = [];
        for (const r of referenceImages) {
            images.push({ url: await refUrlToSendable(r.url, 'image', temporaryFiles, referenceAssetIds?.get(r.url), bakedReferenceRatio), role: r.role });
        }
        const videos: string[] = [], audios: string[] = [];
        for (const url of videoUrls) videos.push(await refUrlToSendable(url, 'video', temporaryFiles, referenceAssetIds?.get(url)));
        for (const url of audioUrls) audios.push(await refUrlToSendable(url, 'audio', temporaryFiles, referenceAssetIds?.get(url)));
        const durSec = parseInt(String(duration || node.settings?.duration || '5').replace(/s$/i, ''), 10);
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/generate/video`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt,
                model,
                duration: Number.isFinite(durSec) ? durSec : 5,
                aspect_ratio: requestedRatio || '16:9',
                resolution: resolution || node.settings?.resolution || (resolutions.includes('720P') ? '720P' : resolutions[0]),
                images,
                videos,
                audios,
            }),
        });
        const data = (await confirmCanvasCredits(await res.json(), onSubmitted, onProgress)) as {
            status?: string;
            urls?: string[];
            submit_id?: string;
            jimeng_pending?: boolean;
            submitId?: string;
            message?: string;
            error?: string;
            detail?: string;
        };
        if (!res.ok && res.status !== 202) {
            throw new Error(String(data.detail || data.error || `即梦视频生成失败 HTTP ${res.status}`));
        }
        const submitId = String(data.submit_id || data.submitId || '').trim();
        if (data.status === 'succeeded' && data.urls?.length) {
            return deliver(data.urls.map(resolveJimengCliMediaUrl));
        }
        if (data.jimeng_pending || res.status === 202 || data.status === 'pending') {
            if (!submitId) {
                throw new Error(data.message || '即梦视频任务排队中但未返回 submit_id');
            }
            return deliver(await pollUntilDone(submitId, 'video', onProgress));
        }
        throw new Error(data.message || data.error || '即梦 CLI 未返回视频');
    } finally { await cleanupReferences(temporaryFiles); }
}

async function jimeng3DResult(url: string, prompt: string): Promise<ThreedMeta> {
    const source = resolveJimengCliMediaUrl(url);
    const meta: ThreedMeta = { asset_source: 'generated', imported_asset_kind: 'object', source_format: 'glb',
        source_url: source, display_name: prompt.slice(0, 48) || '即梦 3D', caption: prompt || undefined };
    // The local proxy serves temporary downloads. Keep a durable copy for reopening the project.
    const { assetStore } = await import('../utils/assetStore');
    const assetId = 'jimeng_3d_' + crypto.randomUUID();
    if (await assetStore.saveAsset(assetId, source)) meta.source_asset_id = assetId;
    return meta;
}

export async function refreshJimeng3D(submitId: string, prompt: string): Promise<ThreedMeta> {
    if (!submitId.startsWith('canvas-generation:model3d:')) throw new Error('缺少有效的即梦 3D 任务 ID');
    const [url] = await pollUntilDone(submitId, 'model3d');
    return jimeng3DResult(url, prompt);
}

export async function runJimeng3D(request: ThreeDGenerationRequest, onSubmitted: (id: string) => void): Promise<ThreedMeta> {
    const model = getJimeng3DModel(request.model);
    if (!model) throw new Error('请选择即梦 3D 模型');
    const prompt = [request.prompt, ...request.textContents].filter(Boolean).join('\n').trim();
    await ensureJimengCliProxy();
    const temporaryFiles: string[] = [];
    try {
        const images: string[] = [];
        for (const url of request.imageUrls) images.push(await refUrlToSendable(url, 'image', temporaryFiles));
        let sourceModelUrl: string | undefined;
        if (request.jimengMode === 'add_texture') {
            if (request.sourceAssetId) {
                const { assetStore } = await import('../utils/assetStore');
                const blob = await assetStore.getAssetBlob(request.sourceAssetId);
                if (blob) {
                    const { tempDir, join } = await import('@tauri-apps/api/path');
                    const { writeBlobToFile } = await import('../utils/tauriBinaryIpc');
                    const path = await join(await tempDir(), `jimeng_canvas_ref_${crypto.randomUUID()}.glb`);
                    temporaryFiles.push(path);
                    await writeBlobToFile(path, blob);
                    sourceModelUrl = path;
                }
            }
            if (!sourceModelUrl && request.sourceFileUrl) {
                sourceModelUrl = await refUrlToSendable(request.sourceFileUrl, 'model3d', temporaryFiles);
            }
            if (!sourceModelUrl) throw new Error('添加纹理需要先生成一个 3D GLB 模型');
        }
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/generate/model3d`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: model.model, prompt, images, quality: request.jimengQuality || 'medium',
                texture: request.material === 'geometry' ? 'none' : request.material === 'pbr' ? 'detailed' : 'standard',
                ...(request.jimengMode ? { mode: request.jimengMode } : {}),
                ...(request.jimengSmoothness ? { smoothness: request.jimengSmoothness } : {}),
                ...(request.jimengViewSlots?.length ? { view_slots: request.jimengViewSlots } : {}),
                ...(sourceModelUrl ? { source_model_url: sourceModelUrl } : {}) }),
        });
        const data = await confirmCanvasCredits(await res.json(), onSubmitted);
        if (!res.ok || data.status === 'failed') throw new Error(data.detail || data.error || '即梦 3D 生成失败');
        if (data.status === 'succeeded' && data.urls?.length) return jimeng3DResult(data.urls[0], prompt);
        return await refreshJimeng3D(data.submit_id || '', prompt);
    } finally { await cleanupReferences(temporaryFiles); }
}

export type JimengCliVoice = { voiceName: string; voiceId: string; tags?: Record<string, string> };
const voiceCache = new Map<string, Promise<JimengCliVoice[]>>();

/** Live public voice catalog of one CLI audio model; cached per session, refetched after a failure. */
export function listJimengCliVoices(modelId: string): Promise<JimengCliVoice[]> {
    const model = getJimengCliAudioModel(modelId);
    if (!model || model.type === 'Music') return Promise.resolve([]);
    const cached = voiceCache.get(model.model);
    if (cached) return cached;
    const request = (async () => {
        await ensureJimengCliProxy();
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/voices/${encodeURIComponent(model.model)}`);
        const data = await res.json().catch(() => ({})) as { voices?: JimengCliVoice[]; detail?: string; error?: string };
        if (!res.ok) throw new Error(data.detail || data.error || '即梦音色列表读取失败');
        return (data.voices || []).filter((voice) => voice.voiceName && voice.voiceId);
    })();
    voiceCache.set(model.model, request);
    request.catch(() => voiceCache.delete(model.model));
    return request;
}

export async function runJimengCliAudioGeneration(params: {
    modelId: string;
    prompt: string;
    scenario?: string;
    voiceName?: string;
    voiceId?: string;
    durationSec?: number;
    imageUrls?: string[];
    audioUrls?: string[];
    videoUrls?: string[];
    onProgress?: (msg: string) => void;
    onSubmitted?: (submitId: string) => void;
}): Promise<string[]> {
    const model = getJimengCliAudioModel(params.modelId);
    if (!model) throw new Error('此音频模型未在官方画布 CLI 当前目录中提供，请重新选择即梦模型');
    let voiceId = model.type === 'Speech' ? params.voiceId : undefined;
    if (model.type === 'Speech' && params.voiceName && !voiceId) {
        const matches = (await listJimengCliVoices(params.modelId)).filter(voice => voice.voiceName === params.voiceName);
        if (matches.length !== 1) throw new Error('旧音色无法唯一匹配，请重新选择音色');
        voiceId = matches[0].voiceId;
    }
    await ensureJimengCliProxy();
    const temporaryFiles: string[] = [];
    try {
        const images: string[] = [], audios: string[] = [], videos: string[] = [];
        for (const url of params.videoUrls || []) videos.push(await refUrlToSendable(url, 'video', temporaryFiles));
        for (const url of params.imageUrls || []) images.push(await refUrlToSendable(url, 'image', temporaryFiles));
        for (const url of params.audioUrls || []) audios.push(await refUrlToSendable(url, 'audio', temporaryFiles));
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/generate/audio`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt: params.prompt,
                model: `canvas:${model.model}`,
                scenario: params.scenario,
                voice_id: voiceId || undefined,
                duration: params.durationSec,
                videos: videos.length ? videos : undefined,
                images,
                audios,
            }),
        });
        const data = await confirmCanvasCredits(await res.json(), params.onSubmitted, params.onProgress) as {
            status?: string; urls?: string[]; submit_id?: string; jimeng_pending?: boolean; message?: string; error?: string; detail?: string;
        };
        if (!res.ok && res.status !== 202) throw new Error(String(data.detail || data.error || `即梦音频生成失败 HTTP ${res.status}`));
        const submitId = String(data.submit_id || '').trim();
        if (data.status === 'succeeded' && data.urls?.length) return data.urls.map(resolveJimengCliMediaUrl);
        if (data.jimeng_pending || res.status === 202 || data.status === 'pending') {
            if (!submitId) throw new Error(data.message || '即梦音频任务排队中但未返回 submit_id');
            return pollUntilDone(submitId, 'audio', params.onProgress);
        }
        throw new Error(data.message || data.error || '即梦 CLI 未返回音频');
    } finally { await cleanupReferences(temporaryFiles); }
}

export { isJimengCliImageModel, isJimengCliVideoModel };
