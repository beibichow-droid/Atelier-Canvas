import { beginModelDownload } from '../../services/modelDownloadProgress';
import { downloadModelBytes } from '../../services/downloadModelBytes';
type DepthConvertProgress = { percent: number; text: string };

const MODEL_FILES = {
    webgpu: 'model_fp16.onnx',
    wasm: 'model_quantized.onnx',
} as const;

const MODEL_BASES = [
    'https://hf-mirror.com/onnx-community/depth-anything-v2-small/resolve/main/onnx/',
    'https://neoai-online.neodomain.cn/agent/depth-anything-v2-small/',
    'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/',
];

const CACHE_IDS = {
    webgpu: 'depth_anything_v2_small_fp16',
    wasm: 'depth_anything_v2_small_quant',
} as const;

export type DepthBackend = keyof typeof MODEL_FILES;

const memoryCache = new Map<DepthBackend, Uint8Array<ArrayBuffer>>();

export async function pickDepthBackend(): Promise<DepthBackend> {
    const gpu = typeof navigator !== 'undefined' ? navigator.gpu : undefined;
    if (!gpu) return 'wasm';
    try {
        const adapter = await gpu.requestAdapter();
        return !adapter || !adapter.features?.has?.('shader-f16') ? 'wasm' : 'webgpu';
    } catch {
        return 'wasm';
    }
}

async function readLocalModel(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
    try {
        const { assetStore } = await import('../../utils/assetStore');
        await assetStore.init();
        const blob = await assetStore.getAssetBlob(id);
        if (blob?.size) return new Uint8Array(await blob.arrayBuffer());
    } catch {
        /* ignore */
    }
    try {
        const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
        if (!isCanvasLocalCacheMode()) return null;
        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        const result = await localCacheManager.readAsset(id);
        if (result?.blob?.size) return new Uint8Array(await result.blob.arrayBuffer());
    } catch {
        /* ignore */
    }
    return null;
}

async function writeLocalModel(id: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    try {
        const { assetStore } = await import('../../utils/assetStore');
        await assetStore.init();
        await assetStore.saveBlobAsset(id, blob, `file://depth-model/${id}`, 'local');
    } catch {
        /* ignore */
    }
    try {
        const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
        if (!isCanvasLocalCacheMode()) return;
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../../hooks/useCacheDirectory');
        await ensureCacheRootReadyForWrite();
        if (localCacheManager.isAvailable()) {
            await localCacheManager.saveAsset(id, blob, 'application/octet-stream', `file://depth-model/${id}`);
        }
    } catch {
        /* ignore */
    }
}

async function readAnyCachedModel(): Promise<{ backend: DepthBackend; bytes: Uint8Array<ArrayBuffer> } | null> {
    for (const backend of ['webgpu', 'wasm'] as const) {
        const cached = memoryCache.get(backend);
        if (cached?.byteLength) return { backend, bytes: cached };
    }
    for (const backend of ['webgpu', 'wasm'] as const) {
        const local = await readLocalModel(CACHE_IDS[backend]);
        if (local?.byteLength) {
            memoryCache.set(backend, local);
            return { backend, bytes: local };
        }
    }
    return null;
}

export async function hasCachedDepthModel(): Promise<boolean> {
    if ([...memoryCache.values()].some((bytes) => bytes.byteLength > 0)) return true;
    try {
        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (Object.values(CACHE_IDS).some((id) => localCacheManager.hasAsset(id))) return true;
    } catch {
        /* ignore */
    }
    try {
        const { assetStore } = await import('../../utils/assetStore');
        await assetStore.init();
        for (const id of Object.values(CACHE_IDS)) {
            if (await assetStore.hasAsset(id)) return true;
        }
    } catch {
        /* ignore */
    }
    return false;
}

export async function loadDepthModelBytes(
    _backend: DepthBackend,
    onProgress?: (progress: DepthConvertProgress) => void,
    signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
    onProgress?.({ percent: 2, text: '正在查找本地深度模型...' });
    const cached = await readAnyCachedModel();
    if (cached) {
        onProgress?.({ percent: 16, text: '已加载本地深度模型' });
        return cached.bytes;
    }

    const controller = new AbortController();
    const cancel = () => controller.abort(Object.assign(new Error('已停止深度模型下载'), { cancelled: true }));
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const download = beginModelDownload('深度提取模型', cancel);
    let lastErr: unknown = null;
    try {
        const downloadBackend: DepthBackend = await pickDepthBackend();
        const file = MODEL_FILES[downloadBackend];
        const cacheId = CACHE_IDS[downloadBackend];
        for (let i = 0; i < MODEL_BASES.length; i++) {
            controller.signal.throwIfAborted();
            const timeout = new AbortController();
            const stopAttempt = () => timeout.abort(controller.signal.reason);
            controller.signal.addEventListener('abort', stopAttempt, { once: true });
            const timer = setTimeout(() => timeout.abort(new Error('模型下载超时')), 10 * 60 * 1000);
            try {
                const message = `${file} · 源 ${i + 1}/${MODEL_BASES.length}`;
                download.update({ phase: 'downloading', message, receivedBytes: 0, totalBytes: 0 });
                const bytes = await downloadModelBytes(MODEL_BASES[i] + file, timeout.signal, (receivedBytes, totalBytes) => {
                    download.update({ phase: 'downloading', message, receivedBytes, totalBytes });
                    onProgress?.({ percent: totalBytes ? 4 + Math.min(11, Math.floor(receivedBytes / totalBytes * 11)) : 4,
                        text: `正在下载 ${file} · ${(receivedBytes / 1048576).toFixed(1)}${totalBytes ? ` / ${(totalBytes / 1048576).toFixed(1)}` : ''} MiB` });
                });
                controller.signal.throwIfAborted();
                download.update({ phase: 'saving', message: '正在保存深度模型到本地…', receivedBytes: 0, totalBytes: 0 });
                await writeLocalModel(cacheId, bytes);
                controller.signal.throwIfAborted();
                memoryCache.set(downloadBackend, bytes);
                onProgress?.({ percent: 17, text: '深度模型已就绪' });
                return bytes;
            } catch (err) {
                controller.signal.throwIfAborted();
                lastErr = err;
            } finally { clearTimeout(timer); controller.signal.removeEventListener('abort', stopAttempt); }
        }
        throw new Error(`深度模型下载失败: ${lastErr instanceof Error ? lastErr.message : '所有下载源均不可用'}`);
    } finally { download.close(); signal?.removeEventListener('abort', cancel); }
}
