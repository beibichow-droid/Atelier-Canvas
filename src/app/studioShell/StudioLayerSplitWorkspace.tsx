import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { mergeGenerationRunningNode } from '../generation/generationNodePatch';
import { useDeferredGeneration } from '../useDeferredGeneration';
import { useCanvasNodeQueryServices } from '../nodeServices/useCanvasNodeQueryServices';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { createHistoryTimeFields } from '../../utils/historySort';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { scheduleHistoryThumbnailSaveFromLocalAsset } from '../../utils/scheduleHistoryThumbnailSave';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import StudioLayerSplitPage from './StudioLayerSplitPage';
import { runStudioLayerSplit } from './studioLayerSplitRun';
import { createLayerSplitDraft, plannedLayerCount, type LayerSplitJob } from './studioLayerSplit';
import { addDeletedHistoryIds, addDeletedHistoryUrls } from '../../utils/historyPersistence';
import { resolveToolVisionChatConfig } from '../../utils/toolVisionModels';

function enabled(type: 'Image' | 'Chat', id: string) {
    const list = apiConfigManager.getConfigsByType(type).filter((item) => item.enabled !== false);
    if (type === 'Chat') return resolveToolVisionChatConfig(id, list) || list[0];
    return list.find((item) => item.id === id) || list[0];
}

/** 图层拆分单独占一份生成文档，不往画布节点写结果。 */
export default function StudioLayerSplitWorkspace({ host, apiConfigs, globalApiKey, history, setHistory, onBack }: {
    host: HTMLElement | null;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onBack: () => void;
}) {
    const [draft, setDraft] = useState(createLayerSplitDraft);
    const [job, setJob] = useState<LayerSplitJob | null>(null);
    const [nodes, setNodes] = useState<CanvasNode[]>([]);
    const [connections] = useState<Connection[]>([]);
    const cancelRef = useRef(false);
    const runningRef = useRef(false);
    const [document] = useState(() => {
        const session = createGenerationDocumentSession();
        session.commit('studio-layer-split', false);
        return session;
    });
    useEffect(() => {
        document.activate();
        return () => { cancelRef.current = true; document.dispose(); };
    }, [document]);
    useEffect(() => { if (host) document.activate(); }, [host, document]);
    const nodesMap = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
    const queries = useCanvasNodeQueryServices({ connections, nodesMap, dataVersion: 0 });
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => {
        setNodes((previous) => previous.map((node) => node.id === id ? mergeGenerationRunningNode(node, patch, false) : node));
    }, []);
    const { runEditImage, generationRunner } = useDeferredGeneration({
        apiConfigs, globalApiKey, nodes, nodesMap, connections, setNodes, setHistory, updateNode,
        getConnectedInputImages: queries.connections.getConnectedInputImages,
        getConnectedInputItems: queries.connections.getConnectedInputItems,
        getConnectedImageForInput: queries.connections.getConnectedImageForInput,
        generateId: () => crypto.randomUUID(), canvasBackground: false,
    }, document);
    const runRef = useRef(runEditImage);
    runRef.current = runEditImage;

    const run = () => {
        if (runningRef.current) return;
        const imageConfig = enabled('Image', draft.imageModelId);
        const count = plannedLayerCount(draft);
        if (!draft.imageUrl) return;
        if (!imageConfig) return;
        if (draft.mode === 'auto' && !enabled('Chat', draft.chatModelId)) return;
        if (count < 1) return;
        const chatConfig = draft.mode === 'auto' ? enabled('Chat', draft.chatModelId) : undefined;
        const groupId = crypto.randomUUID();
        const historyId = crypto.randomUUID();
        const startTime = Date.now();
        const snapshot = draft;
        cancelRef.current = false;
        runningRef.current = true;
        flushSync(() => {
            setJob({ groupId, status: '正在准备图层…', progress: 0 });
            setHistory((prev) => [{
                id: historyId,
                type: 'image',
                url: '',
                prompt: '图层拆分',
                studioTool: 'layer-split',
                layerSplitGroupId: groupId,
                ...createHistoryTimeFields(startTime),
                status: 'generating',
                progress: 0,
                modelName: getModelProviderDisplayLabel(imageConfig.provider) || imageConfig.modelName || imageConfig.id,
                apiConfig: { modelId: imageConfig.id, baseUrl: '', apiKey: '' },
                sourceNodeId: groupId,
            }, ...prev]);
        });
        void (async () => {
            const patchHistory = (patch: Partial<HistoryItem>) => setHistory((prev) => prev.map((item) => item.id === historyId ? { ...item, ...patch } : item));
            try {
                const { blobs, names } = await runStudioLayerSplit({
                    imageUrl: snapshot.imageUrl,
                    mode: snapshot.mode,
                    layerCount: snapshot.layerCount,
                    splitOptions: snapshot.options,
                    regions: snapshot.regions,
                    cutoutMode: 'subject',
                    imageConfig,
                    chatConfig,
                    imagePlatformGroup: snapshot.imageGroup,
                    chatPlatformGroup: snapshot.chatGroup,
                    ossImageBase64: snapshot.ossImageBase64,
                    naturalWidth: snapshot.naturalWidth,
                    naturalHeight: snapshot.naturalHeight,
                    runEditImage: runRef.current,
                    shouldCancel: () => cancelRef.current,
                    onStatus: (status, progress) => {
                        setJob({ groupId, status, progress });
                        patchHistory({ progress });
                    },
                });
                const stored = await storeLayerSplitBlobs(blobs, names, groupId);
                const baseUrl = apiConfigManager.getResolvedModelBaseUrl(imageConfig.id);
                const apiKey = resolveNodeApiKey(imageConfig.key, apiConfigManager.getGlobalApiKey(), imageConfig.savedApiKeyId, {
                    platformGroup: snapshot.imageGroup,
                    modelId: imageConfig.id,
                    modelName: imageConfig.modelName,
                    baseUrl,
                    modelSavedApiKeyId: imageConfig.savedApiKeyId,
                });
                const completedAt = createHistoryTimeFields(startTime);
                const durationMs = Math.max(0, Date.now() - startTime);
                const cards: HistoryItem[] = names.map((name, index) => ({
                    id: index === 0 ? historyId : crypto.randomUUID(),
                    type: 'image',
                    url: stored.layerUrls[index] || '',
                    thumbnailUrl: stored.usedOss ? stored.layerUrls[index] : undefined,
                    originalUrl: stored.remoteUrls[index],
                    prompt: `图层拆分 · ${name}`,
                    studioTool: 'layer-split',
                    layerSplitGroupId: groupId,
                    layerSplitIndex: index,
                    ...completedAt,
                    status: 'completed',
                    progress: 100,
                    modelName: getModelProviderDisplayLabel(imageConfig.provider) || imageConfig.modelName || imageConfig.id,
                    sourceNodeId: groupId,
                    ossUploaded: stored.usedOss || undefined,
                    _globalOssUrlOnly: stored.usedOss || undefined,
                    _ossRemoteUrl: stored.usedOss ? stored.remoteUrls[index] : undefined,
                    _ossThumbnailUrl: stored.usedOss ? stored.layerUrls[index] : undefined,
                    _assetId: stored.assetIds[index] || undefined,
                    durationMs,
                    generationTime: `${(durationMs / 1000).toFixed(1)}s`,
                    apiConfig: { modelId: imageConfig.id, baseUrl, apiKey },
                }));
                setHistory((prev) => [...cards, ...prev.filter((item) => item.id !== historyId)]);
                window.setTimeout(() => {
                    cards.forEach((card, index) => {
                        if (!stored.usedOss && stored.assetIds[index]) scheduleHistoryThumbnailSaveFromLocalAsset(card.id, setHistory, { assetId: stored.assetIds[index] });
                    });
                }, 40);
            } catch (error) {
                const message = sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : '图层拆分失败');
                patchHistory({ status: 'failed', progress: 0, errorMsg: message, prompt: '图层拆分' });
            } finally {
                runningRef.current = false;
                setJob(null);
            }
        })();
    };

    const deleteFailed = (items: HistoryItem[]) => {
        const ids = new Set(items.map((item) => String(item.id)));
        setHistory((prev) => prev.filter((item) => !ids.has(String(item.id))));
        addDeletedHistoryIds(ids);
        addDeletedHistoryUrls(items);
    };

    return <>{(host || runningRef.current || job) ? generationRunner : null}{host ? createPortal(<StudioLayerSplitPage
        draft={draft} setDraft={setDraft} job={job} busy={Boolean(job)} history={history}
        onRun={run} onCancel={() => { cancelRef.current = true; }} onBack={onBack} onDeleteFailed={deleteFailed}
    />, host) : null}</>;
}
