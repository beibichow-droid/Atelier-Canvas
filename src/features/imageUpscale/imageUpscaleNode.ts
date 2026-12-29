import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { clearPollingCancelledForNode } from '../../hooks/useGeneration/generationTaskLifecycle';
import { localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { assetStore } from '../../utils/assetStore';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { ensureHistorySqliteMigrated, persistHistoryToStorage } from '../../utils/historyPersistence';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { resolveConnectedInputOriginalUrlAsync } from '../../utils/globalOssMaterial';
import { createTaskCompletionNotifier } from '../../utils/taskCompletionNotification';
import { washImageSize } from '../imageWash/imageWash';
import {
    UPSCALE_CONFIG,
    UPSCALE_DEFAULTS,
    UPSCALE_MODES,
    UPSCALE_SIZES,
    UPSCALE_STYLES,
    runUpscale,
    storeUpscaleResult,
    upscaleTarget,
    upscaleUnavailable,
    type UpscaleOptions,
} from './imageUpscale';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function clampUnit(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

export function upscaleNodeOptions(settings: CanvasNode['settings']): UpscaleOptions {
    const raw = (settings?.upscaleOptions && typeof settings.upscaleOptions === 'object'
        ? settings.upscaleOptions
        : {}) as Partial<UpscaleOptions>;
    return {
        version: 2,
        engine: raw.engine === 'faithful' ? 'faithful' : 'creative',
        model: raw.model === 'klein9b' ? 'klein9b' : 'klein4b',
        upscaler: raw.upscaler === 'anime' ? 'anime' : 'general',
        scale: raw.scale && UPSCALE_SIZES.includes(raw.scale) ? raw.scale : UPSCALE_DEFAULTS.scale,
        style: raw.style && raw.style in UPSCALE_STYLES ? raw.style : UPSCALE_DEFAULTS.style,
        optimization: raw.optimization && raw.optimization in UPSCALE_MODES ? raw.optimization : UPSCALE_DEFAULTS.optimization,
        strength: clampUnit(raw.strength, UPSCALE_DEFAULTS.strength),
        detail: clampUnit(raw.detail, UPSCALE_DEFAULTS.detail),
        creativity: clampInt(raw.creativity, -10, 10, UPSCALE_DEFAULTS.creativity),
        similarity: clampInt(raw.similarity, -10, 10, UPSCALE_DEFAULTS.similarity),
        structure: clampInt(raw.structure, 0, 3, UPSCALE_DEFAULTS.structure),
        fractal: clampInt(raw.fractal, -5, 5, UPSCALE_DEFAULTS.fractal),
        detailRepair: clampInt(raw.detailRepair, 0, 3, UPSCALE_DEFAULTS.detailRepair),
        tile: raw.tile && [512, 768, 1024].includes(raw.tile) ? raw.tile : UPSCALE_DEFAULTS.tile,
        prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, 2000) : '',
        seed: typeof raw.seed === 'number' && Number.isSafeInteger(raw.seed) && raw.seed >= 0 && raw.seed <= 4294967295
            ? raw.seed
            : UPSCALE_DEFAULTS.seed,
        seedLocked: typeof raw.seedLocked === 'boolean' ? raw.seedLocked : UPSCALE_DEFAULTS.seedLocked,
    };
}

/** The task belongs to the document session, so viewport unmounts never cancel GPU upscaling. */
export async function runCanvasImageUpscale({
    node,
    nodes,
    connections,
    input,
    options,
    documentSession,
    setNodes,
    setHistory,
    onStageChange,
}: {
    node: CanvasNode;
    input: { url: string; assetId?: string };
    options: UpscaleOptions;
    nodes: CanvasNode[];
    connections: Connection[];
    documentSession?: GenerationDocumentSession;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onStageChange?: (message: string) => void;
}): Promise<void> {
    if (taskRuntimeStore.getNodeSnapshot(node.id).status === 'generating') return;
    const started = Date.now();
    const taskId = crypto.randomUUID();
    const snapshot: UpscaleOptions = {
        ...options,
        seed: options.seedLocked ? options.seed : crypto.getRandomValues(new Uint32Array(1))[0],
    };
    const task: HistoryItem = {
        id: taskId,
        sourceNodeId: node.id,
        type: 'image',
        url: '',
        prompt: '图像放大',
        modelName: snapshot.engine === 'creative' && snapshot.optimization !== 'poster' && snapshot.creativity > -10
            ? `创意放大 · Klein ${snapshot.model === 'klein4b' ? '4B' : '9B'}`
            : '保真放大 · Real-ESRGAN',
        studioTool: 'image-upscale',
        status: 'generating',
        timestamp: started,
        time: '',
        progress: 0,
    };
    const lease = documentSession?.lease();
    let cancelled = false;
    let preparing = false;
    const isCurrent = () => !cancelled && (!lease || lease.isCurrent());
    const assertCurrent = () => {
        if (!isCurrent()) throw new Error('已停止放大，保留上次结果');
    };
    const onCancel = (event: Event) => {
        const detail = (event as CustomEvent<{ taskId?: string; nodeId?: string }>).detail;
        if (detail?.taskId === taskId || detail?.nodeId === node.id) {
            cancelled = true;
            if (preparing) void localModelCommand('image_upscale_install_cancel').catch(() => {});
        }
    };
    window.addEventListener('cancelPolling', onCancel);
    clearPollingCancelledForNode(node.id);
    taskRuntimeStore.syncHistoryItem(task);
    setNodeGeneratingVisual(node.id, true);
    try {
        assertCurrent();
        if (isStorageTransactionActive()) throw new Error('存储位置正在变更，请稍后再放大');
        onStageChange?.('正在读取原图…');
        const sourceUrl = await resolveConnectedInputOriginalUrlAsync(node.id, input.url, connections, nodes, {
            assetId: input.assetId,
            mediaType: 'image',
        });
        const file = await readMotionAssetFile({
            id: node.id,
            name: '图像放大原图',
            kind: 'image',
            assetId: input.assetId,
            history: { ...task, url: sourceUrl, status: 'completed' },
        });
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 36 * 1024 ** 2) {
            throw new Error('请选择 36 MiB 以内的 PNG、JPEG 或 WebP 图片');
        }
        const size = await washImageSize(file);
        const target = upscaleTarget(size.width, size.height, snapshot.scale);
        assertCurrent();
        onStageChange?.('正在检测本地模型…');
        let status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id });
        const problem = upscaleUnavailable(status);
        if (problem) throw new Error(problem);
        const effectiveOptions: UpscaleOptions = status.imageUpscaleCreativeSupported === false && snapshot.engine === 'creative'
            ? {
                ...snapshot,
                engine: 'faithful',
                optimization: ['repair', 'smart'].includes(snapshot.optimization) ? 'balanced' : snapshot.optimization,
            }
            : snapshot;
        assertCurrent();
        onStageChange?.('正在准备本地放大组件…');
        preparing = true;
        try {
            await localModelCommand('image_upscale_install', { options: effectiveOptions });
        } finally {
            preparing = false;
        }
        assertCurrent();
        status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id });
        const postProblem = upscaleUnavailable(status);
        if (postProblem) throw new Error(postProblem);
        onStageChange?.('GPU 正在放大…');
        const output = await runUpscale(file, effectiveOptions, {
            taskId,
            nodeId: node.id,
            isCurrent,
            onProgress: (value, message) => {
                if (typeof value === 'number' && Number.isFinite(value)) {
                    taskRuntimeStore.setProgress(taskId, Math.min(99, value));
                }
                if (message) onStageChange?.(message);
            },
        });
        assertCurrent();
        const outputSize = await washImageSize(output);
        if (outputSize.width !== target.width || outputSize.height !== target.height) {
            throw new Error('放大结果尺寸与预期不一致，请检查本地工作流');
        }
        // Snapshot the exact submitted original so the comparison slider stays stable even if upstream changes.
        const originalAssetId = `upscale_original_${crypto.randomUUID()}`;
        await assetStore.init();
        await assetStore.saveBlobAsset(originalAssetId, file, 'file://image-upscale-original');
        const originalUrl = await assetStore.getAssetUrl(originalAssetId);
        if (!originalUrl) throw new Error('原图快照保存失败，请重试');
        onStageChange?.('正在保存结果…');
        const saved = await storeUpscaleResult(
            output,
            taskId,
            node.nodeName || '图像放大',
            outputSize,
            effectiveOptions,
            Date.now() - started,
        );
        const result: HistoryItem = { ...saved, sourceNodeId: node.id };
        assertCurrent();
        await ensureHistorySqliteMigrated();
        await persistHistoryToStorage([result], { force: true });
        assertCurrent();
        setHistory(items => [result, ...items.filter(item => item.id !== result.id)]);
        scheduleHistoryThumbnailSave(result.id, result.url, setHistory);
        setNodes(currentNodes => !isCurrent() ? currentNodes : currentNodes.map(current => current.id !== node.id ? current : {
            ...current,
            content: result.originalUrl || result.url,
            _contentAssetId: result._assetId,
            previewType: 'image',
            settings: {
                ...current.settings,
                upscaleOptions: effectiveOptions,
                _assetId: result._assetId,
                _contentAssetId: result._assetId,
                upscaleOriginalUrl: originalUrl,
                upscaleOriginalAssetId: originalAssetId,
                previewActualSize: `${outputSize.width}×${outputSize.height}`,
                previewSize: `${outputSize.width}×${outputSize.height}`,
            },
        }));
        taskRuntimeStore.syncHistoryItem({ ...task, url: result.url, status: 'completed', progress: 100 });
        createTaskCompletionNotifier('generation', { id: result.id, label: '图像放大', modelName: result.modelName })();
    } catch (error) {
        taskRuntimeStore.syncHistoryItem({
            ...task,
            status: 'failed',
            errorMsg: error instanceof Error ? error.message : String(error),
        });
    } finally {
        window.removeEventListener('cancelPolling', onCancel);
        setNodeGeneratingVisual(node.id, false);
        onStageChange?.('');
    }
}
