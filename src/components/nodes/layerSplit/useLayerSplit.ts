import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import type { GenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import { captureRefreshCanvasWrites } from '../../../app/generation/generationDocumentCanvasWrites';
import { createSplitBoardNode, readSplitBoard } from '../../../utils/layerSplitBoard';
import { prepareSplitBoard } from '../../../services/layerSplitBoard';
import {
    buildLayerSplitPrompt,
    insertToken,
    LAYER_SPLIT_MAX_REGIONS,
    layerSplitHistoryModelName,
    readLayerSplitChannel,
    stripRegionToken,
    writeLayerSplitChannel,
    type LayerSplitChannel,
    type SplitBBox,
    type SplitRegion,
} from '../../../utils/layerSplit';
import { resolveLayerSplitAuth, runSeedreamLayerSplit, storeLayerSplitHistoryFields } from '../../../services/layerSplitApi';
import { createNb3Splitter, isIterativeSplitChannel, runIterativeLayerSplit } from '../../../services/iterativeLayerSplit';
import { getBlobFromUrl } from '../../../hooks/useGeneration/helpers';
import { withToolVisionChatModels } from '../../../utils/toolVisionModels';
import { PLATFORM_GROUP_AUTO } from '../../../utils/platformGroupTokens';
import { clampIterativeRounds, ITERATIVE_SPLIT_ROUNDS_DEFAULT } from '../../../utils/layerSplitReview';

const ITERATIVE_KEY = 'qiaodoumayi_layer_split_iterative';
const ITERATIVE_ROUNDS_KEY = 'qiaodoumayi_layer_split_iterative_rounds';
const REVIEW_CHAT_KEY = 'qiaodoumayi_layer_split_review_chat';
const REVIEW_GROUP_KEY = 'qiaodoumayi_layer_split_review_group';

function readStored(key: string): string {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function writeStored(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

/** 迭代拆层评审用的看图模型：启用且支持图片输入。 */
export function layerSplitReviewChatModels(selectedId = '') {
    return withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter(c => c.enabled !== false && c.chatCapabilities?.images !== false),
        [selectedId],
        { requireImages: true },
    );
}
import { apiConfigManager } from '../../../config';
import { SAVED_API_KEYS_CHANGED_EVENT } from '../../../utils/savedApiKeys';
import { PLATFORM_GROUP_TOKENS_CHANGED_EVENT } from '../../../utils/platformGroupTokens';
import { LAYER_SPLIT_DEFAULT_KEY, layerSplitKeyScope, listLayerSplitKeys, readLayerSplitKeyChoices, writeLayerSplitKeyChoice } from '../../../utils/layerSplitKeys';
import { showAppToast } from '../../../utils/appToastBridge';
import { sanitizeGenerationApiErrorMessage } from '../../../utils/apiGenerationErrorMessage';
import { createHistoryTimeFields } from '../../../utils/historySort';
import {
    buildExpandCompletionHistoryItem,
    prepareExpandPreviewDisplayUrls,
} from '../../../utils/expandResultPreview';

export function useLayerSplit(options: {
    node: CanvasNode;
    isImage: boolean;
    nodes?: CanvasNode[];
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    documentSession?: GenerationDocumentSession;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    generateId: () => string;
    setCroppingNodeId?: Dispatch<SetStateAction<string | null>>;
    resolveImageUrl: () => Promise<string>;
    naturalSize?: { width: number; height: number };
}) {
    const { node, isImage, setNodes, setConnections, documentSession, setHistory, generateId, setCroppingNodeId, resolveImageUrl, naturalSize } =
        options;
    const [isActive, setIsActive] = useState(false);
    const [prompt, setPrompt] = useState('');
    const [regions, setRegions] = useState<SplitRegion[]>([]);
    const [isPicking, setIsPicking] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [channel, setChannelState] = useState<LayerSplitChannel>(readLayerSplitChannel);
    const [iterative, setIterativeState] = useState(() => readStored(ITERATIVE_KEY) === '1');
    const [iterativeRounds, setIterativeRoundsState] = useState(() => clampIterativeRounds(readStored(ITERATIVE_ROUNDS_KEY) || ITERATIVE_SPLIT_ROUNDS_DEFAULT));
    const [reviewChatId, setReviewChatIdState] = useState(() => readStored(REVIEW_CHAT_KEY));
    const [reviewChatGroup, setReviewChatGroupState] = useState(() => readStored(REVIEW_GROUP_KEY) || PLATFORM_GROUP_AUTO);
    const setIterative = useCallback((value: boolean) => { setIterativeState(value); writeStored(ITERATIVE_KEY, value ? '1' : '0'); }, []);
    const setIterativeRounds = useCallback((value: number) => { const n = clampIterativeRounds(value); setIterativeRoundsState(n); writeStored(ITERATIVE_ROUNDS_KEY, String(n)); }, []);
    const setReviewChatId = useCallback((id: string) => { setReviewChatIdState(id); writeStored(REVIEW_CHAT_KEY, id); }, []);
    const setReviewChatGroup = useCallback((group: string) => { setReviewChatGroupState(group); writeStored(REVIEW_GROUP_KEY, group); }, []);
    const [keyChoices, setKeyChoices] = useState<Record<string, string>>({});
    const [keyRevision, setKeyRevision] = useState(0);
    const keyBaseUrl = isActive ? resolveLayerSplitAuth(channel).baseUrl : '';
    const keyScope = layerSplitKeyScope(channel, keyBaseUrl);
    const keyOptions = useMemo(() => isActive ? listLayerSplitKeys(channel, keyBaseUrl).map(({ value, label }) => ({ value, label })) : [], [isActive, channel, keyBaseUrl, keyRevision]);
    const savedKeyChoice = keyChoices[keyScope] || LAYER_SPLIT_DEFAULT_KEY;
    const keyChoice = keyOptions.some(item => item.value === savedKeyChoice) ? savedKeyChoice : LAYER_SPLIT_DEFAULT_KEY;
    const seqRef = useRef(0);
    const inFlightRef = useRef(false);

    useEffect(() => {
        if (!isActive) return;
        const reload = () => setKeyRevision(value => value + 1);
        const unsubscribe = apiConfigManager.subscribe(reload);
        const events = [SAVED_API_KEYS_CHANGED_EVENT, PLATFORM_GROUP_TOKENS_CHANGED_EVENT, 'storage'];
        events.forEach(event => window.addEventListener(event, reload));
        return () => {
            unsubscribe();
            events.forEach(event => window.removeEventListener(event, reload));
        };
    }, [isActive]);

    const setKeyChoice = useCallback((value: string) => {
        setKeyChoices(current => ({ ...current, [keyScope]: value }));
        writeLayerSplitKeyChoice(keyScope, value);
    }, [keyScope]);

    const setChannel = useCallback((next: LayerSplitChannel) => {
        setChannelState(next);
        writeLayerSplitChannel(next);
    }, []);

    const exit = useCallback(() => {
        setIsActive(false);
        setPrompt('');
        setRegions([]);
        setIsPicking(false);
        seqRef.current = 0;
    }, []);

    const enterCustom = useCallback(() => {
        if (!isImage) return;
        setKeyChoices(readLayerSplitKeyChoices());
        setIsActive(true);
        setPrompt('');
        setRegions([]);
        setIsPicking(true);
        seqRef.current = 0;
    }, [isImage]);

    const addRegion = useCallback((bbox: SplitBBox): SplitRegion | null => {
        let created: SplitRegion | null = null;
        setRegions((prev) => {
            if (prev.length >= LAYER_SPLIT_MAX_REGIONS) return prev;
            created = { refId: `rg${++seqRef.current}`, bbox };
            return [...prev, created];
        });
        return created;
    }, []);

    const removeRegion = useCallback((refId: string) => {
        setRegions((prev) => prev.filter((r) => r.refId !== refId));
        setPrompt((p) => stripRegionToken(p, refId));
    }, []);

    const insertRegionToken = useCallback((refId: string, caret?: number) => {
        setPrompt((p) => insertToken(p, `[@region:${refId}]`, caret));
    }, []);

    const runSplit = useCallback(
        async (rawPrompt: string, splitRegions: SplitRegion[]) => {
            if (!isImage || !setNodes || inFlightRef.current) return;
            inFlightRef.current = true;
            setIsSubmitting(true);
            const historyId = generateId();
            const boardId = generateId();
            const writes = captureRefreshCanvasWrites(setNodes, documentSession);
            const boardNode = createSplitBoardNode(node, boardId);
            writes.setNodes(previous => [...previous, boardNode]);
            if (writes.isCurrent()) setConnections?.(previous => [...previous, { id: generateId(), from: node.id, to: boardId }]);
            const patchBoard = (patch: Partial<NonNullable<ReturnType<typeof readSplitBoard>>>) => {
                writes.setNodes(previous => previous.map(item => item.id === boardId ? { ...item,
                    isGenerating: patch.status ? patch.status === 'pending' : item.isGenerating,
                    settings: { ...item.settings, layerSplitBoard: { ...readSplitBoard(item), ...patch } } } : item));
            };
            exit();
            setCroppingNodeId?.(null);
            const startTime = Date.now();
            const splitPrompt = buildLayerSplitPrompt(rawPrompt, splitRegions);
            const { modelId, apiKey, baseUrl } = resolveLayerSplitAuth(channel, keyChoice);
            const historyModel = layerSplitHistoryModelName(channel);
            if (setHistory) {
                const item: HistoryItem = {
                    id: historyId,
                    type: 'image',
                    url: '',
                    prompt: splitPrompt || '图层分解',
                    ...createHistoryTimeFields(startTime),
                    status: 'generating',
                    progress: 0,
                    modelName: historyModel,
                    sourceNodeId: node.id,
                    apiConfig: { modelId, baseUrl, apiKey: apiKey || '' },
                };
                setHistory((prev) => [item, ...prev]);
            }
            const patchHistory = (patch: Partial<HistoryItem>) => {
                if (!setHistory) return;
                setHistory((prev) => prev.map((h) => (h.id === historyId ? { ...h, ...patch } : h)));
            };
            try {
                const imageUrl = await resolveImageUrl();
                if (!imageUrl) throw new Error('无法解析图片地址');
                if (!writes.isCurrent()) throw new Error('画布已切换，未提交图层拆分');
                const browserScope = documentSession?.current().projectId ? `canvas:${documentSession.current().projectId}` : undefined;
                const useIterative = iterative && isIterativeSplitChannel(channel);
                let blobs: Blob[];
                let urls: string[] = [];
                let taskId = '';
                let names: string[] | undefined;
                let warnings: string[] = [];
                let iterativeSplits = 0;
                if (useIterative) {
                    const models = layerSplitReviewChatModels(reviewChatId);
                    const chat = models.find(c => c.id === reviewChatId) || models[0];
                    if (!chat) throw new Error('迭代拆分需要一个支持图片输入的看图模型，请先在拆分面板选择评审模型');
                    const image = await getBlobFromUrl(imageUrl, { compressForApi: false });
                    const result = await runIterativeLayerSplit({
                        image,
                        instruction: splitPrompt,
                        splitOnce: createNb3Splitter(channel === 'flow' ? 'flow' : 'nb3', { keyChoice, browserScope }),
                        chat,
                        chatGroup: reviewChatGroup,
                        maxRounds: iterativeRounds,
                        onProgress: (progress, message) => { patchHistory({ progress }); patchBoard({ progress }); console.info('[layerSplit:iterative]', message); },
                    });
                    blobs = result.blobs;
                    names = result.names;
                    warnings = result.warnings;
                    iterativeSplits = result.splits;
                } else {
                    ({ blobs, urls, taskId } = await runSeedreamLayerSplit({
                        imageUrl,
                        prompt: splitPrompt,
                        sourceNode: node,
                        channel,
                        keyChoice,
                        historyId,
                        naturalWidth: naturalSize?.width,
                        naturalHeight: naturalSize?.height,
                        browserScope,
                        onTaskId: (id) => { patchHistory({ remoteTaskId: id }); patchBoard({ taskId: id }); },
                        onProgress: (progress) => { patchHistory({ progress }); patchBoard({ progress }); },
                    }));
                }
                const placed = await prepareSplitBoard(blobs, boardId, names);
                writes.setNodes(previous => previous.map(item => item.id === boardId ? { ...item,
                    content: placed.content, isGenerating: false, height: item.width * placed.board.height / placed.board.width,
                    settings: { ...item.settings, layerSplitBoard: { ...placed.board, taskId } } } : item));
                const count = placed.board.layers.length;
                const durationMs = Math.max(0, Date.now() - startTime);
                const prepared = await prepareExpandPreviewDisplayUrls(historyId, urls);
                const historyItem = buildExpandCompletionHistoryItem(prepared, {
                    id: historyId,
                    type: 'image',
                    prompt: splitPrompt || '图层分解',
                    ...createHistoryTimeFields(startTime),
                    status: 'completed',
                    progress: 100,
                    modelName: historyModel,
                    layerSplitCount: count,
                    sourceNodeId: node.id,
                    remoteTaskId: taskId || undefined,
                    durationMs,
                    generationTime: `${(durationMs / 1000).toFixed(1)}s`,
                    apiConfig: { modelId, baseUrl, apiKey: apiKey || '' },
                });
                if (channel === 'flow' || useIterative) {
                    // Flow 没有远程链接：图层存进本地资源缓存或 OSS，历史条目重启后仍能找到图片。
                    Object.assign(historyItem, await storeLayerSplitHistoryFields(blobs, `flow_${historyId}`));
                }
                if (!historyItem.url) {
                    historyItem.url = urls[0] || placed.layerUrls[0] || '';
                }
                if (count > 1 && prepared.usedOss && prepared.originalUrls.length === count) {
                    historyItem.mjImages = prepared.originalUrls;
                    historyItem.mjThumbnails = prepared.displayUrls;
                }
                if (count > 1 && historyItem.mjImages?.length !== count) {
                    historyItem.mjImages = urls.length === count ? urls : placed.layerUrls;
                    // A partial preview cache must not shift the remaining layers' slot indexes.
                    historyItem._mjAssetIds = undefined;
                }
                if (setHistory) {
                    setHistory((prev) =>
                        prev.some((h) => h.id === historyId)
                            ? prev.map((h) => (h.id === historyId ? historyItem : h))
                            : [historyItem, ...prev],
                    );
                }
                if (count < 2) {
                    showAppToast('warning', '图层分解只返回了 1 层，未拆出独立前景。可补充拆分要求后重试。');
                } else {
                    showAppToast('success', iterativeSplits
                        ? `迭代拆分完成，共 ${count} 层（二次拆分 ${iterativeSplits} 次）`
                        : `图层分解完成，共 ${count} 层`);
                }
                if (warnings.length) showAppToast('warning', warnings.slice(0, 2).join('；'));
                exit();
            } catch (e) {
                console.error('[layerSplit]', e);
                const msg = sanitizeGenerationApiErrorMessage(
                    e instanceof Error ? e.message : '图层分解失败',
                );
                patchHistory({ status: 'failed', progress: 0, errorMsg: msg });
                patchBoard({ status: 'failed', error: msg });
                showAppToast('error', msg);
            } finally {
                inFlightRef.current = false;
                setIsSubmitting(false);
            }
        },
        [channel, keyChoice, iterative, iterativeRounds, reviewChatId, reviewChatGroup, exit, generateId, isImage, naturalSize?.height, naturalSize?.width, node, resolveImageUrl, setCroppingNodeId, setHistory, setNodes, setConnections, documentSession],
    );

    const submitCustom = useCallback(() => {
        void runSplit(prompt, regions);
    }, [prompt, regions, runSplit]);

    return {
        isActive,
        isPicking,
        isSubmitting,
        channel,
        keyChoice,
        keyOptions,
        setKeyChoice,
        prompt,
        regions,
        setPrompt,
        setChannel,
        setPicking: setIsPicking,
        enterCustom,
        exit,
        addRegion,
        removeRegion,
        insertRegionToken,
        submitCustom,
        iterative,
        setIterative,
        iterativeRounds,
        setIterativeRounds,
        reviewChatId,
        setReviewChatId,
        reviewChatGroup,
        setReviewChatGroup,
    };
}

export type LayerSplitSession = ReturnType<typeof useLayerSplit>;
