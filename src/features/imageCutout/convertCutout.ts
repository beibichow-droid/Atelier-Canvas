import { beginModelDownload } from '../../services/modelDownloadProgress';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { persistExtractedFrameForInputImage } from '../../utils/videoFrameExtract';
import { loadOriginCleanImageBlob } from '../../utils/originCleanImage';
import {
    ensureCutoutSourceBlob,
    formatProgress,
    getCutoutWorkerConfig,
    progressPercent,
    refineEdges,
    type CutoutSettings,
} from './cutoutCore';
import { describeCutoutFailure, withImglyModelFetch } from './imglyModelFetch';

export type CutoutProgress = { percent: number; text: string };
export type CutoutDevice = 'gpu' | 'cpu';

const CUTOUT_MODEL_READY_KEY = 'canvas_image_cutout_model_ready';

export function markCutoutModelReady() {
    try {
        localStorage.setItem(CUTOUT_MODEL_READY_KEY, '1');
    } catch {
        /* ignore */
    }
}

export async function hasCachedCutoutModel(): Promise<boolean> {
    try {
        if (localStorage.getItem(CUTOUT_MODEL_READY_KEY) === '1') return true;
    } catch {
        /* ignore */
    }
    try {
        if (typeof caches === 'undefined') return false;
        const names = await caches.keys();
        for (const name of names) {
            if (/imgly|background-removal|isnet/i.test(name)) return true;
            const cache = await caches.open(name);
            const keys = await cache.keys();
            if (keys.some((req) => /imgly|background-removal|isnet/i.test(req.url))) return true;
        }
    } catch {
        /* ignore */
    }
    return false;
}

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消抠图');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

export async function pickCutoutDevice(): Promise<CutoutDevice> {
    const gpu = typeof navigator !== 'undefined' ? navigator.gpu : undefined;
    if (!gpu) return 'cpu';
    try {
        const adapter = await gpu.requestAdapter();
        return adapter ? 'gpu' : 'cpu';
    } catch {
        return 'cpu';
    }
}

async function loadSourceBlob(url: string): Promise<Blob> {
    try {
        return await loadOriginCleanImageBlob(url);
    } catch (error) {
        if (error instanceof Error && /无法读取源图片|源图片为空/.test(error.message)) throw error;
        throw new Error(describeCutoutFailure(error, '源图片读取失败，请检查网络后重试'));
    }
}

async function refinePngBlob(blob: Blob, settings: CutoutSettings): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const w = bitmap.width;
    const h = bitmap.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
        bitmap.close();
        throw new Error('无法创建抠图画布');
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const image = ctx.getImageData(0, 0, w, h);
    refineEdges(image.data, w, h, settings);
    ctx.putImageData(image, 0, 0);
    const out = await new Promise<Blob | null>((resolve) => {
        if (typeof canvas.toBlob === 'function') {
            canvas.toBlob((next) => resolve(next), 'image/png');
            return;
        }
        resolve(null);
    });
    if (out?.size) return out;
    const dataUrl = canvas.toDataURL('image/png');
    const fallback = await (await fetch(dataUrl)).blob();
    if (!fallback.size) throw new Error('抠图导出失败');
    return fallback;
}

function mapImglyProgress(key: string, current: number, total: number): CutoutProgress {
    const pct = total > 0 ? Math.round((current / total) * 100) : 0;
    const text = formatProgress(key, current, total);
    if (String(key).includes('fetch')) return { percent: progressPercent('fetch', pct), text };
    if (key === 'compute:decode') return { percent: progressPercent('decode', pct), text };
    if (key === 'compute:inference') return { percent: progressPercent('inference', pct), text };
    if (key === 'compute:refine') return { percent: progressPercent('refine'), text };
    if (key === 'compute:mask') return { percent: progressPercent('inference', Math.min(100, pct + 8)), text };
    if (key === 'compute:encode') return { percent: progressPercent('save'), text };
    return { percent: progressPercent('inference', pct), text };
}

/**
 * 本地抠图核心：输入原图 Blob，输出透明 PNG（按设置做边缘优化）。
 * 画布节点和项目工作台共用；保存位置由调用方决定。
 */
export async function removeImageBackground(sourceBlob: Blob, opts: {
    settings: CutoutSettings;
    signal?: AbortSignal;
    onProgress?: (progress: CutoutProgress) => void;
    onDevice?: (device: CutoutDevice) => void;
}): Promise<{ blob: Blob; refined: boolean }> {
    const device = await pickCutoutDevice();
    opts.onDevice?.(device);
    opts.onProgress?.({
        percent: progressPercent('fetch', 0),
        text: device === 'gpu' ? '正在初始化 GPU 抠图...' : '正在初始化本地抠图...',
    });

    if (typeof crossOriginIsolated === 'undefined' || !crossOriginIsolated) {
        try {
            const ort = await import('onnxruntime-web');
            ort.env.wasm.numThreads = 1;
        } catch { /* 环境不支持多线程时保持单线程 */ }
    }
    const imgly = await import('@imgly/background-removal');
    const removeBackground = imgly.removeBackground ?? imgly.default;
    if (typeof removeBackground !== 'function') {
        throw new Error('本地抠图引擎加载失败');
    }
    assertAlive(opts.signal);
    const download = beginModelDownload('本地抠图模型');
    const imageBlob = await ensureCutoutSourceBlob(sourceBlob);
    let cutBlob: Blob;
    try { cutBlob = await withImglyModelFetch(() => removeBackground(imageBlob, {
        device,
        model: 'isnet_fp16',
        proxyToWorker: false,
        output: { format: 'image/png', quality: 1 },
        progress: (key, current, total) => {
            if (String(key).includes('fetch')) download.update({ phase: 'downloading', message: String(key).replace(/^fetch:/, ''), receivedBytes: current, totalBytes: total });
            else download.close();
            if (opts.signal?.aborted) return;
            const next = mapImglyProgress(String(key || ''), Number(current) || 0, Number(total) || 0);
            if (String(key).includes('fetch') && Number(total) > 0 && Number(current) >= Number(total)) {
                markCutoutModelReady();
            }
            opts.onProgress?.(next);
        },
    })); } finally { download.close(); }
    markCutoutModelReady();
    assertAlive(opts.signal);
    if (!cutBlob?.size) throw new Error('抠图结果为空');

    const refine = Boolean(getCutoutWorkerConfig(opts.settings).edgeRefine);
    let outBlob = cutBlob;
    if (refine) {
        opts.onProgress?.({ percent: progressPercent('refine'), text: '优化边缘...' });
        outBlob = await refinePngBlob(cutBlob, { ...opts.settings, enabled: true });
        assertAlive(opts.signal);
    }

    return { blob: outBlob, refined: refine };
}

export async function runImageCutoutToNode(opts: {
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    settings: CutoutSettings;
    signal?: AbortSignal;
    onProgress?: (progress: CutoutProgress) => void;
    onDevice?: (device: CutoutDevice) => void;
}): Promise<string> {
    const { resolveInputImageNodeContentForCrop } = await import('../../utils/globalOssMaterial');
    opts.onProgress?.({ percent: progressPercent('prepare'), text: '正在准备本地抠图...' });
    const imageUrl = (await resolveInputImageNodeContentForCrop(opts.sourceNode)).trim();
    if (!imageUrl) throw new Error('无法解析图片地址');
    assertAlive(opts.signal);

    opts.onProgress?.({ percent: progressPercent('prepare'), text: '正在读取源图片...' });
    const sourceBlob = await loadSourceBlob(imageUrl);
    assertAlive(opts.signal);

    const { blob: outBlob, refined: refine } = await removeImageBackground(sourceBlob, opts);

    opts.onProgress?.({ percent: progressPercent('save'), text: '正在保存抠图...' });
    const persisted = await persistExtractedFrameForInputImage(outBlob, 'cutout', {
        sourceNodeId: opts.sourceNode.id,
    });
    persisted.settings = {
        ...persisted.settings,
        mediaType: 'image',
        source: 'image_cutout',
        cutoutPreset: refine ? undefined : 'raw',
    };

    const bitmap = await createImageBitmap(outBlob);
    const outW = bitmap.width;
    const outH = bitmap.height;
    bitmap.close();
    const display = calcInputImageNodeDisplaySize(outW, outH);
    const nodeW = opts.sourceNode.width ?? 300;
    const nodeH = opts.sourceNode.height ?? 200;
    const id = opts.generateId();
    const created = createNode(
        id,
        'input-image',
        (opts.sourceNode.x ?? 0) + nodeW + 24,
        opts.sourceNode.y ?? 0,
        '抠图',
        persisted.settings,
        opts.nodes || [],
    );
    opts.setNodes((prev) => [
        ...prev,
        {
            ...created,
            content: persisted.content,
            width: display.width || nodeW,
            height: display.height || nodeH,
            settings: {
                ...created.settings,
                ...persisted.settings,
                mediaType: 'image',
            },
        },
    ]);
    opts.setSelectedNodeId?.(id);
    return id;
}
