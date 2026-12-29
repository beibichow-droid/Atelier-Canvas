import { useCallback, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../../../types';
import type { ApiConfig } from '../../../config/api.types';
import { apiConfigManager } from '../../../config';
import { resolveNodeApiKey } from '../../../utils/nodeApiKeyResolver';
import { isGlobalOssUploadEnabled } from '../../../utils/globalOssMaterial';
import { PLATFORM_GROUP_AUTO } from '../../../utils/platformGroupTokens';
import { showAppToast } from '../../../utils/appToastBridge';
import { sanitizeGenerationApiErrorMessage } from '../../../utils/apiGenerationErrorMessage';
import { createHistoryTimeFields } from '../../../utils/historySort';
import { placeLayerSplitBlobs } from '../../../services/layerSplitApi';
import type { SplitBBox, SplitRegion } from '../../../utils/layerSplit';
import {
    buildLayerPrompt,
    catalogOf,
    clampLayerCount,
    DEFAULT_SPLIT_OPTIONS,
    ONE_CLICK_LAYER_DEFAULT,
    plansFromOptions,
    plansFromRegions,
    type OneClickCutoutMode,
    type OneClickLayerPlan,
    type OneClickSplitMode,
    type OneClickSplitOption,
} from '../../../utils/oneClickLayerSplit';
import {
    measureImageSize,
    outputSizeOf,
    planLayersWithChat,
    redrawPng,
    renderRegionAnnotation,
    transparentizeLayer,
    type NormalizedBox,
} from '../../../services/oneClickLayerSplitRuntime';

const IMAGE_MODEL_KEY = 'qiaodoumayi_one_click_layer_image_model';
const CHAT_MODEL_KEY = 'qiaodoumayi_one_click_layer_chat_model';
const IMAGE_GROUP_KEY = 'qiaodoumayi_one_click_layer_image_group';
const CHAT_GROUP_KEY = 'qiaodoumayi_one_click_layer_chat_group';

export type EditImageRunner = (
    originalImageUrl: string,
    prompt: string,
    config: ApiConfig,
    ratio?: string,
    resolution?: string,
    options?: {
        refImages?: string[];
        rawPrompt?: boolean;
        platformGroup?: string;
        onProgress?: (progress: number) => void;
    },
) => Promise<string[] | null>;

function readStoredId(key: string): string {
    try {
        return localStorage.getItem(key) || '';
    } catch {
        return '';
    }
}

function writeStoredId(key: string, id: string) {
    try {
        localStorage.setItem(key, id);
    } catch {
        /* ignore */
    }
}

function enabledConfigs(type: 'Image' | 'Chat'): ApiConfig[] {
    return apiConfigManager.getConfigsByType(type).filter((config) => config.enabled !== false);
}

function resolveConfig(type: 'Image' | 'Chat', id: string): ApiConfig | undefined {
    const list = enabledConfigs(type);
    return list.find((config) => config.id === id) || list[0];
}

function regionBox(region: SplitRegion, id: number): NormalizedBox {
    const [x1, y1, x2, y2] = region.bbox;
    return { id, left: x1 / 1000, top: y1 / 1000, right: x2 / 1000, bottom: y2 / 1000 };
}

export function useOneClickLayerSplit(options: {
    node: CanvasNode;
    isImage: boolean;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    generateId: () => string;
    setCroppingNodeId?: Dispatch<SetStateAction<string | null>>;
    resolveImageUrl: () => Promise<string>;
    naturalSize?: { width: number; height: number };
    runEditImage?: EditImageRunner;
}) {
    const {
        node,
        isImage,
        setNodes,
        setHistory,
        generateId,
        setCroppingNodeId,
        resolveImageUrl,
        naturalSize,
        runEditImage,
    } = options;
    const [isActive, setIsActive] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isPicking, setIsPicking] = useState(false);
    const [status, setStatus] = useState('');
    const [mode, setModeState] = useState<OneClickSplitMode>('auto');
    const [layerCount, setLayerCountState] = useState(ONE_CLICK_LAYER_DEFAULT);
    const [splitOptions, setSplitOptions] = useState<OneClickSplitOption[]>(DEFAULT_SPLIT_OPTIONS);
    const [regions, setRegions] = useState<SplitRegion[]>([]);
    const [cutoutMode, setCutoutMode] = useState<OneClickCutoutMode>('subject');
    const [imageModelId, setImageModelIdState] = useState(() => readStoredId(IMAGE_MODEL_KEY));
    const [chatModelId, setChatModelIdState] = useState(() => readStoredId(CHAT_MODEL_KEY));
    const [imagePlatformGroup, setImagePlatformGroupState] = useState(() => readStoredId(IMAGE_GROUP_KEY) || PLATFORM_GROUP_AUTO);
    const [chatPlatformGroup, setChatPlatformGroupState] = useState(() => readStoredId(CHAT_GROUP_KEY) || PLATFORM_GROUP_AUTO);
    const seqRef = useRef(0);
    const inFlightRef = useRef(false);
    const cancelRef = useRef(false);

    const setMode = useCallback((next: OneClickSplitMode) => {
        setModeState(next);
        setIsPicking(next === 'regions');
    }, []);

    const setLayerCount = useCallback((value: number) => {
        setLayerCountState(clampLayerCount(value));
    }, []);

    const setImageModelId = useCallback((id: string) => {
        setImageModelIdState(id);
        writeStoredId(IMAGE_MODEL_KEY, id);
    }, []);

    const setChatModelId = useCallback((id: string) => {
        setChatModelIdState(id);
        writeStoredId(CHAT_MODEL_KEY, id);
    }, []);

    const setImagePlatformGroup = useCallback((group: string) => {
        setImagePlatformGroupState(group);
        writeStoredId(IMAGE_GROUP_KEY, group);
    }, []);

    const setChatPlatformGroup = useCallback((group: string) => {
        setChatPlatformGroupState(group);
        writeStoredId(CHAT_GROUP_KEY, group);
    }, []);

    const exit = useCallback(() => {
        cancelRef.current = true;
        setIsActive(false);
        setIsPicking(false);
        setRegions([]);
        setStatus('');
        seqRef.current = 0;
    }, []);

    const enter = useCallback(() => {
        if (!isImage) return;
        cancelRef.current = false;
        setIsActive(true);
        setModeState('auto');
        setRegions([]);
        setIsPicking(false);
        setStatus('');
        seqRef.current = 0;
    }, [isImage]);

    const addRegion = useCallback((bbox: SplitBBox): SplitRegion | null => {
        let created: SplitRegion | null = null;
        setRegions((prev) => {
            if (prev.length >= 8) return prev;
            created = { refId: `oc${++seqRef.current}`, bbox };
            return [...prev, created];
        });
        return created;
    }, []);

    const removeRegion = useCallback((refId: string) => {
        setRegions((prev) => prev.filter((region) => region.refId !== refId));
    }, []);

    const toggleOption = useCallback((id: string) => {
        setSplitOptions((prev) => prev.map((option) => (option.id === id ? { ...option, selected: !option.selected } : option)));
    }, []);

    const addOption = useCallback((label: string) => {
        const text = label.trim();
        if (!text) return;
        setSplitOptions((prev) => [...prev, { id: `custom-${Date.now()}`, label: text.slice(0, 24), selected: true }]);
    }, []);

    const removeOption = useCallback((id: string) => {
        setSplitOptions((prev) => prev.filter((option) => option.id !== id || ['text', 'character', 'background'].includes(id)));
    }, []);

    const submit = useCallback(async () => {
        if (!isImage || !setNodes || !runEditImage || inFlightRef.current) {
            if (!runEditImage) showAppToast('error', '当前画布无法发起图生图');
            return;
        }
        const imageConfig = resolveConfig('Image', imageModelId);
        if (!imageConfig) {
            showAppToast('error', '请先在 API 设置中启用一个绘画模型');
            return;
        }
        if (mode === 'options' && !splitOptions.some((option) => option.selected)) {
            showAppToast('error', '请至少选择一个提取选项');
            return;
        }
        if (mode === 'regions' && regions.length === 0) {
            showAppToast('error', '请先在图片上框选要提取的区域');
            return;
        }
        const chatConfig = mode === 'auto' ? resolveConfig('Chat', chatModelId) : undefined;
        if (mode === 'auto' && !chatConfig) {
            showAppToast('error', '没有可用的视觉对话模型，请先在 API 设置中配置支持看图的模型');
            return;
        }

        inFlightRef.current = true;
        cancelRef.current = false;
        setIsSubmitting(true);
        setCroppingNodeId?.(node.id);
        const historyId = generateId();
        const startTime = Date.now();
        const count = clampLayerCount(layerCount);
        const patchHistory = (patch: Partial<HistoryItem>) => {
            if (!setHistory) return;
            setHistory((prev) => prev.map((item) => (item.id === historyId ? { ...item, ...patch } : item)));
        };
        if (setHistory) {
            setHistory((prev) => [
                {
                    id: historyId,
                    type: 'image',
                    url: '',
                    prompt: '一键分层',
                    ...createHistoryTimeFields(startTime),
                    status: 'generating',
                    progress: 0,
                    modelName: `一键分层 · ${imageConfig.modelName || imageConfig.id}`,
                    sourceNodeId: node.id,
                    apiConfig: {
                        modelId: imageConfig.id,
                        baseUrl: apiConfigManager.getResolvedModelBaseUrl(imageConfig.id),
                        apiKey: resolveNodeApiKey(
                            imageConfig.key,
                            apiConfigManager.getGlobalApiKey(),
                            imageConfig.savedApiKeyId,
                            {
                                platformGroup: imagePlatformGroup,
                                modelId: imageConfig.id,
                                modelName: imageConfig.modelName,
                                baseUrl: apiConfigManager.getResolvedModelBaseUrl(imageConfig.id),
                                modelSavedApiKeyId: imageConfig.savedApiKeyId,
                            },
                        ),
                    },
                },
                ...prev,
            ]);
        }

        const abandon = () => {
            if (!cancelRef.current) return false;
            patchHistory({ status: 'failed', progress: 0, errorMsg: '已取消一键分层' });
            return true;
        };
        const annotationUrls: string[] = [];
        try {
            const imageUrl = await resolveImageUrl();
            if (!imageUrl) throw new Error('无法解析图片地址');
            if (abandon()) return;
            let plan: OneClickLayerPlan[];
            if (mode === 'auto') {
                setStatus(`正在分析 ${count} 个图层…`);
                plan = await planLayersWithChat({
                    imageUrl,
                    count,
                    config: chatConfig!,
                    platformGroup: chatPlatformGroup,
                });
            } else if (mode === 'options') {
                plan = plansFromOptions(splitOptions);
            } else {
                plan = plansFromRegions(regions.length);
            }
            if (abandon()) return;
            let width = naturalSize?.width || 0;
            let height = naturalSize?.height || 0;
            if (width < 16 || height < 16) {
                const measured = await measureImageSize(imageUrl);
                width = measured.width;
                height = measured.height;
            }
            const size = outputSizeOf(width, height);
            const catalog = catalogOf(plan);
            const blobs: Blob[] = [];
            const names: string[] = [];
            for (let index = 0; index < plan.length; index++) {
                if (abandon()) return;
                const layer = plan[index];
                setStatus(`正在生成第 ${index + 1}/${plan.length} 层…`);
                patchHistory({ progress: Math.round(((index + 0.2) / plan.length) * 100) });
                let annotationUrl = '';
                if (mode === 'regions') {
                    const file = await renderRegionAnnotation({
                        imageUrl,
                        box: regionBox(regions[index], layer.id),
                        width: size.width,
                        height: size.height,
                    });
                    annotationUrl = URL.createObjectURL(file);
                    annotationUrls.push(annotationUrl);
                }
                const prompt = buildLayerPrompt({
                    mode,
                    layer,
                    catalog,
                    width: size.width,
                    height: size.height,
                });
                const urls = await runEditImage(imageUrl, prompt, imageConfig, 'Auto', '2K', {
                    rawPrompt: true,
                    platformGroup: imagePlatformGroup,
                    refImages: annotationUrl ? [annotationUrl] : undefined,
                });
                const hit = urls?.find((url) => url);
                if (!hit) throw new Error(`「${layer.name}」没有返回图片`);
                const redrawn = await redrawPng(hit, size.width, size.height);
                const transparent = await transparentizeLayer(redrawn, cutoutMode);
                blobs.push(transparent);
                names.push(layer.name);
            }
            if (abandon() || !blobs.length) return;
            setStatus(isGlobalOssUploadEnabled() ? '正在上传到 OSS…' : '正在写回画布…');
            const placed = await placeLayerSplitBlobs({
                blobs,
                sourceNode: node,
                setNodes,
                generateId,
                names,
            });
            const durationMs = Math.max(0, Date.now() - startTime);
            const baseUrl = apiConfigManager.getResolvedModelBaseUrl(imageConfig.id);
            const apiKey = resolveNodeApiKey(imageConfig.key, apiConfigManager.getGlobalApiKey(), imageConfig.savedApiKeyId, {
                platformGroup: imagePlatformGroup,
                modelId: imageConfig.id,
                modelName: imageConfig.modelName,
                baseUrl,
                modelSavedApiKeyId: imageConfig.savedApiKeyId,
            });
            const modelLabel = imageConfig.modelName || imageConfig.id;
            const completedAt = createHistoryTimeFields(startTime);
            if (setHistory) {
                const cards: HistoryItem[] = names.map((name, index) => ({
                    id: index === 0 ? historyId : generateId(),
                    type: 'image',
                    url: placed.layerUrls[index] || '',
                    thumbnailUrl: placed.usedOss ? placed.layerUrls[index] : undefined,
                    originalUrl: placed.remoteUrls[index],
                    prompt: `一键分层 · ${name}`,
                    ...completedAt,
                    status: 'completed',
                    progress: 100,
                    modelName: modelLabel,
                    sourceNodeId: node.id,
                    ossUploaded: placed.usedOss || undefined,
                    _globalOssUrlOnly: placed.usedOss || undefined,
                    _ossRemoteUrl: placed.usedOss ? placed.remoteUrls[index] : undefined,
                    _ossThumbnailUrl: placed.usedOss ? placed.layerUrls[index] : undefined,
                    durationMs,
                    generationTime: `${(durationMs / 1000).toFixed(1)}s`,
                    apiConfig: { modelId: imageConfig.id, baseUrl, apiKey },
                }));
                setHistory((prev) => [...cards, ...prev.filter((item) => item.id !== historyId)]);
            }
            showAppToast('success', `一键分层完成，共 ${placed.count} 层`);
            exit();
        } catch (error) {
            console.error('[oneClickLayerSplit]', error);
            const message = sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : '一键分层失败');
            patchHistory({ status: 'failed', progress: 0, errorMsg: message });
            setStatus(message);
            showAppToast('error', message);
        } finally {
            annotationUrls.forEach((url) => URL.revokeObjectURL(url));
            inFlightRef.current = false;
            setIsSubmitting(false);
            setCroppingNodeId?.(null);
        }
    }, [
        chatModelId,
        chatPlatformGroup,
        cutoutMode,
        exit,
        generateId,
        imageModelId,
        imagePlatformGroup,
        isImage,
        layerCount,
        mode,
        naturalSize?.height,
        naturalSize?.width,
        node,
        regions,
        resolveImageUrl,
        runEditImage,
        setCroppingNodeId,
        setHistory,
        setNodes,
        splitOptions,
    ]);

    return {
        isActive,
        isSubmitting,
        isPicking,
        status,
        mode,
        layerCount,
        splitOptions,
        regions,
        cutoutMode,
        imageModelId,
        chatModelId,
        imagePlatformGroup,
        chatPlatformGroup,
        setMode,
        setLayerCount,
        setCutoutMode,
        setImageModelId,
        setChatModelId,
        setImagePlatformGroup,
        setChatPlatformGroup,
        setPicking: setIsPicking,
        enter,
        exit,
        addRegion,
        removeRegion,
        toggleOption,
        addOption,
        removeOption,
        submit,
    };
}

export type OneClickLayerSplitSession = ReturnType<typeof useOneClickLayerSplit>;
