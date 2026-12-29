import type { Dispatch, SetStateAction } from 'react';
import type { ApiConfig } from '../../config/api.types';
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
import { DEFAULT_WASH_CONFIG, WASH_STYLES, prepareWash, runWashImage, storeWashResult, washImageSize, washUnavailable, type WashOptions } from './imageWash';

export function washNodeOptions(settings: CanvasNode['settings']): WashOptions {
    const style = settings?.washStyle;
    const intensity = settings?.washIntensity;
    return {
        style: WASH_STYLES.find(item => item.value === style)?.value || 'natural',
        intensity: typeof intensity === 'number' && Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : .5,
    };
}

/** The promise belongs to the document task, so viewport unmounts never cancel processing. */
export async function runCanvasImageWash({ node, nodes, connections, input, options, config = DEFAULT_WASH_CONFIG, documentSession, setNodes, setHistory }: {
    node: CanvasNode; input: { url: string; assetId?: string }; options: WashOptions; config?: ApiConfig;
    nodes: CanvasNode[]; connections: Connection[];
    documentSession?: GenerationDocumentSession;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
}): Promise<void> {
    if (taskRuntimeStore.getNodeSnapshot(node.id).status === 'generating') return;
    const task: HistoryItem = { id: crypto.randomUUID(), sourceNodeId: node.id, type: 'image', url: '', prompt: '质感增强', modelName: '质感增强 · 本地增强', status: 'generating', timestamp: Date.now(), time: '', progress: 0 };
    const lease = documentSession?.lease();
    let cancelled = false;
    const isCurrent = () => !cancelled && (!lease || lease.isCurrent());
    const assertCurrent = () => { if (!isCurrent()) throw new Error('已停止处理，保留上次结果'); };
    const onCancel = (event: Event) => {
        const detail = (event as CustomEvent<{ taskId?: string; nodeId?: string }>).detail;
        if (detail?.taskId === task.id || detail?.nodeId === node.id) cancelled = true;
    };
    window.addEventListener('cancelPolling', onCancel);
    clearPollingCancelledForNode(node.id);
    taskRuntimeStore.syncHistoryItem(task);
    setNodeGeneratingVisual(node.id, true);
    try {
        assertCurrent();
        if (isStorageTransactionActive()) throw new Error('存储位置正在变更，请稍后再处理');
        const sourceUrl = await resolveConnectedInputOriginalUrlAsync(node.id, input.url, connections, nodes, { assetId: input.assetId, mediaType: 'image' });
        const file = await readMotionAssetFile({ id: node.id, name: '质感增强原图', kind: 'image', assetId: input.assetId,
            history: { ...task, url: sourceUrl, status: 'completed' } });
        const size = await washImageSize(file);
        assertCurrent();
        let status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: config.localComfy?.providerId });
        if (status.imageWashMissingFiles !== undefined && (!status.root || status.imageWashMissingFiles.length)) {
            config = await prepareWash(config, () => {}, () => !isCurrent());
            status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: config.localComfy!.providerId });
        }
        assertCurrent();
        const problem = washUnavailable(status);
        if (problem) throw new Error(problem);
        const output = await runWashImage(config, file, options, { taskId: task.id, nodeId: node.id, isCurrent,
            onProgress: progress => taskRuntimeStore.setProgress(task.id, Math.min(99, progress)) });
        assertCurrent();
        const outputSize = await washImageSize(output);
        if (outputSize.width !== size.width || outputSize.height !== size.height) throw new Error('增强结果尺寸与原图不一致，请重试');
        // Keep the exact submitted original, even if its upstream node changes or is deleted.
        const originalAssetId = `wash_original_${crypto.randomUUID()}`;
        await assetStore.init();
        await assetStore.saveBlobAsset(originalAssetId, file, 'file://image-wash-original');
        const originalUrl = await assetStore.getAssetUrl(originalAssetId);
        if (!originalUrl) throw new Error('原图保存失败，请重试');
        const result = { ...await storeWashResult(output, node.nodeName || '质感增强', size, options, Date.now() - task.timestamp!), sourceNodeId: node.id };
        assertCurrent();
        await ensureHistorySqliteMigrated();
        await persistHistoryToStorage([result], { force: true });
        assertCurrent();
        setHistory(items => [result, ...items]);
        scheduleHistoryThumbnailSave(result.id, result.url, setHistory);
        setNodes(nodes => !isCurrent() ? nodes : nodes.map(current => current.id !== node.id ? current : {
            ...current, content: result.originalUrl || result.url, _contentAssetId: result._assetId, previewType: 'image',
            settings: { ...current.settings, _assetId: result._assetId, _contentAssetId: result._assetId,
                washOriginalUrl: originalUrl, washOriginalAssetId: originalAssetId,
                previewActualSize: `${size.width}×${size.height}`, previewSize: `${size.width}×${size.height}` },
        }));
        taskRuntimeStore.syncHistoryItem({ ...task, url: result.url, status: 'completed', progress: 100 });
    } catch (error) {
        taskRuntimeStore.syncHistoryItem({ ...task, status: 'failed', errorMsg: error instanceof Error ? error.message : String(error) });
    } finally {
        window.removeEventListener('cancelPolling', onCancel);
        setNodeGeneratingVisual(node.id, false);
    }
}
