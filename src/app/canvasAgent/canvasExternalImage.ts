import type { CanvasNode } from '../../types';
import { resolveCanvasBridgeVisionAssets } from './canvasBridgeVisionAssets';
import { resolveOriginalImageBlobForGenApi, sniffAcceptedImageMime } from '../../utils/agentAliyunOssMedia';
import { isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';

/** Agents look at images to judge them; a capped long edge keeps each read small and fast. */
export const EXTERNAL_IMAGE_DEFAULT_MAX_EDGE = 1024;

const WORKER_IDLE_TTL_MS = 15_000;
let sharedShrinkWorker: Worker | null = null;
let sharedShrinkIdleTimer: ReturnType<typeof setTimeout> | null = null;
let shrinkQueue: Promise<unknown> = Promise.resolve();

function disposeSharedShrinkWorker() {
    if (sharedShrinkIdleTimer !== null) {
        clearTimeout(sharedShrinkIdleTimer);
        sharedShrinkIdleTimer = null;
    }
    if (sharedShrinkWorker) {
        sharedShrinkWorker.onmessage = null;
        sharedShrinkWorker.onerror = null;
        sharedShrinkWorker.onmessageerror = null;
        sharedShrinkWorker.terminate();
        sharedShrinkWorker = null;
    }
}

function scheduleSharedShrinkWorkerIdleDispose() {
    if (sharedShrinkIdleTimer !== null) clearTimeout(sharedShrinkIdleTimer);
    sharedShrinkIdleTimer = setTimeout(() => {
        sharedShrinkIdleTimer = null;
        disposeSharedShrinkWorker();
    }, WORKER_IDLE_TTL_MS);
}

function getSharedShrinkWorker(): Worker {
    if (sharedShrinkIdleTimer !== null) {
        clearTimeout(sharedShrinkIdleTimer);
        sharedShrinkIdleTimer = null;
    }
    if (!sharedShrinkWorker) {
        sharedShrinkWorker = new Worker(new URL('./canvasExternalImage.worker.ts', import.meta.url), { type: 'module' });
    }
    return sharedShrinkWorker;
}

async function shrinkImage(blob: Blob, maxEdge: number): Promise<Blob> {
    if (maxEdge === 0) {
        const mime = await sniffAcceptedImageMime(blob);
        if (!mime) throw new Error('unsupported_image_type: 文件不是可读取的图片');
        return blob.slice(0, blob.size, mime);
    }
    const run = async (): Promise<Blob> => {
        const worker = getSharedShrinkWorker();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let failed = false;
        try {
            return await new Promise<Blob>((resolve, reject) => {
                timer = setTimeout(() => { failed = true; reject(new Error('image_preview_timeout')); }, 15000);
                worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.blob);
                worker.onerror = () => { failed = true; reject(new Error('image_preview_failed: 后台图片处理失败')); };
                worker.onmessageerror = () => { failed = true; reject(new Error('image_preview_failed: 后台图片返回失败')); };
                worker.postMessage({ blob, maxEdge });
            });
        } finally {
            clearTimeout(timer);
            if (failed) {
                disposeSharedShrinkWorker();
            } else if (sharedShrinkWorker === worker) {
                worker.onmessage = null;
                worker.onerror = null;
                worker.onmessageerror = null;
                scheduleSharedShrinkWorkerIdleDispose();
            }
        }
    };
    const result = shrinkQueue.then(run, run);
    shrinkQueue = result.then(() => {}, () => {});
    return result;
}

/** The image the canvas already shows; enough for an agent to judge the picture. */
async function fetchDisplayedImage(url: string): Promise<Blob | null> {
    try {
        if (/^https?:\/\//i.test(url) && !isTauriAssetProtocolUrl(url)) {
            const { downloadWithFallback } = await import('../../utils/tauriDownloader');
            return await downloadWithFallback(url, 15000, { cacheResult: false });
        }
        const res = await fetch(url);
        return res.ok ? await res.blob() : null;
    } catch { return null; }
}

/** maxEdge 0 returns the original file (for saving); otherwise a downscaled preview. */
export async function readCanvasExternalImage(nodeId: string, nodes: CanvasNode[], maxEdge = EXTERNAL_IMAGE_DEFAULT_MAX_EDGE) {
    if (!Number.isInteger(maxEdge) || maxEdge < 0 || maxEdge > 4096) throw new Error('invalid_max_edge');
    const { assets } = resolveCanvasBridgeVisionAssets([nodeId], nodes);
    if (!assets[0]) throw new Error('image_unavailable: 节点没有可读取的图片');
    const { url, assetId } = assets[0];
    // The node lets the resolver map OSS thumbnails and compact previews to their originals.
    const sourceNode = nodes.find(node => node.id === nodeId) ?? null;
    // A normal read needs no generation-reference checks, original upgrade, or permanent Blob cache.
    if (maxEdge > 0) {
        const displayed = await fetchDisplayedImage(url);
        if (displayed?.size) {
            try { return await encodeImage(await shrinkImage(displayed, maxEdge)); }
            catch { /* Try the node's durable original if its displayed bytes are stale or invalid. */ }
        }
    }
    let original: Blob | null = null;
    let originalError: unknown;
    try { original = await resolveOriginalImageBlobForGenApi(url, { assetId, sourceNode, nodes }); }
    catch (error) { originalError = error; }
    if (!original) {
        const reason = originalError instanceof Error ? originalError.message : String(originalError ?? '');
        throw new Error(`original_unavailable: 节点图片已在画布上，但取不到原图（${reason}）。` +
            '请不要扫描磁盘或缓存目录查找；查看画面时用默认 maxEdge 读取画布显示图，需要原图时请用户在画布中下载。');
    }
    const blob = await shrinkImage(original, maxEdge);
    return encodeImage(blob);
}

async function encodeImage(blob: Blob) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(blob.type)) throw new Error('unsupported_image_type');
    if (blob.size > 12 * 1024 * 1024) throw new Error('image_too_large: 图片超过 12 MiB，请先缩小后读取');
    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('image_read_failed'));
        reader.readAsDataURL(blob);
    });
    return { data: dataUrl.slice(dataUrl.indexOf(',') + 1), mimeType: blob.type };
}
