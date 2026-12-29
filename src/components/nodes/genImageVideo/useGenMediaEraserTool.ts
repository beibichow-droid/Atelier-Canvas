import { useState, useEffect, useRef, useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import type { ApiConfig } from '../../../config/api.types';
import { apiConfigManager } from '../../../config';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import {
    buildExpandCompletionHistoryItem,
    buildEraseResultInputImagePatch,
    createEraseResultInputImageNode,
    getErasePreviewNodeName,
    prepareExpandPreviewDisplayUrls,
} from '../../../utils/expandResultPreview';
import { buildExpandToolImageConfigList } from '../../../utils/paintToolModelIds';
import { runSmartEraseWithMask } from '../../../utils/smartEraseApi';
import {
    applyPlatformGroupMemoryToSettings,
    applyImageModelMemoryToNodeSettings,
    getModelSettings,
    normalizeGptImage2NodeSettings,
} from '../../../utils/modelSettingsMemory';
import { isAnyGptImageFalModel, normalizeAnyGptImageFalNodeSettings } from '../../../utils/gptImage2Fal';
import { normalizeMuseImageFalNodeSettings } from '../../../utils/museImageFal';
import { normalizeMaiImage25ProFalNodeSettings } from '../../../utils/maiImage25ProFal';
import { normalizeQwenImage3FalNodeSettings } from '../../../utils/qwenImage3Fal';
import { normalizeMiniMaxH3ImageFalNodeSettings } from '../../../utils/minimaxH3ImageFal';
import { normalizeSeedream50LiteFalNodeSettings } from '../../../utils/seedream50LiteFal';
import { normalizeSeedream50ProFalNodeSettings } from '../../../utils/seedream50ProFal';
import { normalizeSeedream55FalNodeSettings } from '../../../utils/seedream55Fal';
import { normalizeGrokImagineImage20FalNodeSettings } from '../../../utils/grokImagineImage20Fal';
import { normalizeGrokImagineImageFalNodeSettings } from '../../../utils/grokImagineImageFal';
import {
    isMuseImageFalModel,
    isMaiImage25ProFalModel,
    isGrokImagineImage20FalModel,
    isGrokImagineImageFalModel,
    isQwenImage3FalModel,
    isMiniMaxH3ImageFalModel,
    isSeedream50LiteFalModel,
    isSeedream50ProFalModel,
    isSeedream55FalModel,
    getResolutionsForModel,
    getModelProviderDisplayLabel,
} from '../../../config/api.constants';
import { isGptImage2OfficialSizeUiModel } from '../../../utils/gptImage2OfficialSize';
import { shouldShowGatewayKeyPicker } from '../../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../../hooks/usePlatformGroupTokens';
import { measureDropdownMenuMinWidth } from '../../../utils/dropdownScrollToSelected';
import { useDropdownScrollToSelected } from '../../../hooks/useDropdownScrollToSelected';
import {
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    isGlobalOssUploadEnabled,
    isMediaHostingConfigured,
    getMediaHostingProvider,
    getMediaHostingNodeToggleLabel,
    type MediaHostingProvider,
} from '../../../utils/mediaHostingOss';
import { buildInputImageEraserToolbarApi } from '../inputImage/buildInputImageEraserToolbarApi';
import type { InputImageEraserToolbarApi } from '../inputImage/inputImageEraserToolbarApi';
import {
    DEFAULT_ERASER_SAVE_META,
    ERASER_MARK_PRESETS,
    type EraserMarkPresetKey,
} from '../inputImage/inputImageEraserConstants';
import { resolveEditImageUiResolution } from '../inputImage/utils/inputImageEditImageHelpers';
import { EDIT_IMAGE_RATIO_OPTIONS } from '../inputImage/inputImageEditImagePrimitives';

/** 橡皮工具模型名称回退：与 InputImageNode 展示命名对齐 */
const ERASER_MODEL_NAME_FALLBACK: Record<string, string> = {
    'nano-banana': 'Nano Banana',
    'nano-banana-2': 'Nano Banana Pro',
    'gemini-3.1-flash-image-preview': 'Nano Banana 2',
    'gemini-nano-banana-2.1': 'Nano Banana 2.1',
    'gemini-nano-banana-2.1-fal': 'Nano Banana 2.1 - Fal',
    'gemini-nano-banana-3': 'Nano Banana 3',
    'nano-banana-3-fal': 'Nano Banana 3 - Fal',
    'gemini-3.1-flash-lite-image': 'Nano Banana 2 Lite',
    'gpt-image': 'GPT-4o Image',
    'gpt-image-1.5': 'GPT Image 1.5',
    'gpt-image-2': 'GPT Image 2',
    'gpt-image-2.5-sunburst': 'GPT Image 2.5 Pro',
    'gpt-image-2.5-flare': 'GPT Image 2.5 Fast',
    'gpt-image-2.6-sunburst': 'GPT Image 2.6 Pro',
    'gpt-image-2.6-flare': 'GPT Image 2.6 Fast',
    'gpt-image-2-all': 'GPT Image 2 -All',
    'nano-banana-fal': 'Nano Banana - Fal',
    'gemini-3.1-flash-image-preview-fal': 'Nano Banana 2 - Fal',
    'gemini-3.1-flash-lite-image-fal': 'Nano Banana 2 Lite - Fal',
    'nano-banana-2-fal': 'Nano Banana Pro - Fal',
    'gpt-image-2-fal': 'GPT Image 2 - Fal',
    'gpt-image-2.5-sunburst-fal': 'GPT Image 2.5 Pro - Fal',
    'gpt-image-2.5-flare-fal': 'GPT Image 2.5 Fast - Fal',
    'gpt-image-2.6-sunburst-fal': 'GPT Image 2.6 Pro - Fal',
    'gpt-image-2.6-flare-fal': 'GPT Image 2.6 Fast - Fal',
    'muse-image-fal': 'Muse-Image - Fal',
    'mai-image-2.5-pro-fal': 'MAI Image 2.5 Pro - Fal',
    'qwen-image-3-fal': 'Qwen Image 3 - Fal',
    'minimax-h3-image-fal': 'MiniMax H3 Image - Fal',
    'seedream-5.0-lite-fal': 'Seedream 5.0 Lite - Fal',
    'seedream-5.0-pro-fal': 'Seedream 5.0 Pro - Fal',
    'seedream-5.0-pro-us-fal': 'Seedream 5.0 Pro US - Fal',
    'seedream-5.5-fal': 'Seedream 5.5 - Fal',
    'grok-imagine-image-fal': 'Grok-Imagine - Fal',
    'grok-imagine-image-quality-fal': 'Grok-Quality - Fal',
    'grok-imagine-image-2.0-fal': 'Grok-Imagine 2.0 - Fal',
    'wan-3.0': 'Wan 3.0',
    'wan-3.0-prime': 'Wan 3.0',
    'wan-3.0-fal': 'Wan 3.0 Prime - Fal',
    'happy-horse-fal': 'Happy Horse 1.0 - Fal',
    'vidu-q3-mix-fal': 'Vidu Q3 Mix - Fal',
    'vidu-q3-turbo-fal': 'Vidu Q3 Turbo - Fal',
    'vidu-q3-pro-fal': 'Vidu Q3 Pro - Fal',
    'vidu-q4-fal': 'Vidu Q4 - Fal',
    'seedance-2.0-fal': 'Seedance 2.0 - Fal',
    'seedance-2.5-fal': 'Seedance 2.5 - Fal',
    'seedance-2.5-fal-draft': 'Seedance 2.5 草稿 - Fal',
    'seedance-2.5-flash-fal': 'Seedance 2.5 Flash - Fal',
    'seedance-2.6-fal': 'Seedance 2.6 - Fal',
    'seedance-2.0-fast-fal': 'Seedance 2.0 Flash - Fal',
    'seedance-2.0-mini-fal': 'Seedance 2.0 Mini - Fal',
};

export type UseGenMediaEraserToolParams = {
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    generateId: () => string;
    setSelectedNodeId?: (id: string | null) => void;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    nodes?: CanvasNode[];
    isDark: boolean;
    /** 由调用方解析的原图/显示 URL，供 ComfyMaskEditor 使用 */
    paintImageUrl: string;
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: Dispatch<SetStateAction<{ nodeId: string; type: string } | null>>;
    suppressDropdownCloseBriefly?: () => void;
};

export function useGenMediaEraserTool({
    node,
    updateNode,
    setNodes,
    setConnections,
    generateId,
    apiConfigs,
    globalApiKey,
    setHistory,
    nodes,
    isDark,
    paintImageUrl,
    activeDropdown,
    setActiveDropdown,
    suppressDropdownCloseBriefly: suppressDropdownCloseBrieflyProp,
}: UseGenMediaEraserToolParams) {
    const [isEraserToolOpen, setIsEraserToolOpen] = useState(false);
    const [isEraserPainting, setIsEraserPainting] = useState(false);
    const [eraserMaskBlob, setEraserMaskBlob] = useState<Blob | null>(null);
    const [eraserSaveMeta, setEraserSaveMeta] = useState<{ markColorNamesZh: string[] }>(() => ({
        ...DEFAULT_ERASER_SAVE_META,
    }));
    const [eraserMarkPreset, setEraserMarkPreset] = useState<EraserMarkPresetKey>('red');
    const [eraserBrushWidth, setEraserBrushWidth] = useState(32);
    const [eraserModelId, setEraserModelId] = useState<string>('');
    const [eraserRatio, setEraserRatio] = useState<string>('Auto');
    const [eraserResolution, setEraserResolution] = useState<string>('Auto');
    const [eraserGptImageQuality, setEraserGptImageQuality] = useState<string>('high');
    const [eraserGenSettings, setEraserGenSettings] = useState<Record<string, unknown>>({});
    const [eraserGenUseAliyunOss, setEraserGenUseAliyunOss] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss),
    );
    const [eraserGlobalOssEnabled, setEraserGlobalOssEnabled] = useState(() => isGlobalOssUploadEnabled());
    const [eraserOssConfigured, setEraserOssConfigured] = useState(() => isMediaHostingConfigured());
    const [eraserMediaHostingLabel, setEraserMediaHostingLabel] = useState(() =>
        getMediaHostingNodeToggleLabel(getMediaHostingProvider()),
    );
    const [eraserMediaHostingProvider, setEraserMediaHostingProvider] = useState<MediaHostingProvider>(() =>
        getMediaHostingProvider(),
    );
    const [isErasing, setIsErasing] = useState(false);
    const [eraseError, setEraseError] = useState<string | null>(null);

    const nodeSettingsRef = useRef(node.settings);
    useEffect(() => {
        nodeSettingsRef.current = node.settings;
    }, [node.settings]);

    const eraserModelBtnRef = useRef<HTMLButtonElement>(null);
    const eraserResolutionBtnRef = useRef<HTMLButtonElement>(null);
    const dropdownCloseSuppressUntilRef = useRef(0);
    const suppressDropdownCloseBrieflyInternal = useCallback(() => {
        dropdownCloseSuppressUntilRef.current = performance.now() + 120;
    }, []);
    const suppressDropdownCloseBriefly = suppressDropdownCloseBrieflyProp ?? suppressDropdownCloseBrieflyInternal;

    const eraserImageConfigList = useMemo(
        () => buildExpandToolImageConfigList(apiConfigs),
        [apiConfigs],
    );

    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const eraserModelConfig = useMemo(
        () => eraserImageConfigList.find((c) => c.id === eraserModelId),
        [eraserImageConfigList, eraserModelId],
    );
    const eraserPlatformGroup = String(
        (node.settings as Record<string, unknown> | undefined)?.eraserPlatformGroup || '',
    ).trim();
    useOpenRouterSendPlatform();
    const showEraserThirdPartyPlatformUi =
        !!eraserModelConfig && shouldShowGatewayKeyPicker(eraserModelConfig, globalBaseUrl);
    const eraserActiveNodeId = `${node.id}-eraser`;
    const eraserResolutionOptions = useMemo(() => getResolutionsForModel(eraserModelId), [eraserModelId]);

    const eraserModelMenuRef = useDropdownScrollToSelected(
        activeDropdown?.nodeId === eraserActiveNodeId && activeDropdown?.type === 'eraser-model',
        eraserModelId,
    );
    const eraserResolutionMenuRef = useDropdownScrollToSelected(
        activeDropdown?.nodeId === eraserActiveNodeId && activeDropdown?.type === 'eraser-resolution',
        eraserResolution,
    );
    const isEraserModelDropdownOpen =
        activeDropdown?.nodeId === eraserActiveNodeId && activeDropdown?.type === 'eraser-model';
    const isEraserResolutionDropdownOpen =
        activeDropdown?.nodeId === eraserActiveNodeId && activeDropdown?.type === 'eraser-resolution';

    const getEraserModelDisplayName = useCallback((c: ApiConfig) => {
        return c.provider || c.modelName || ERASER_MODEL_NAME_FALLBACK[c.id] || c.id || '';
    }, []);

    const eraserModelDropdownMenuWidth = useMemo(
        () =>
            measureDropdownMenuMinWidth(
                eraserImageConfigList.map((c) =>
                    getModelProviderDisplayLabel(c.provider || getEraserModelDisplayName(c)),
                ),
            ),
        [eraserImageConfigList, getEraserModelDisplayName],
    );

    useEffect(() => {
        if (!isEraserToolOpen) return;
        if (eraserModelId) return;
        const prefer =
            eraserImageConfigList.find((c) => c.id === 'nano-banana-2') || eraserImageConfigList[0];
        if (!prefer?.id) return;
        setEraserModelId(prefer.id);
        const newSettings = { ...(node.settings || {}) } as Record<string, unknown>;
        applyPlatformGroupMemoryToSettings(prefer.id, newSettings);
        applyImageModelMemoryToNodeSettings(prefer.id, getModelSettings(prefer.id), newSettings);
        if (isAnyGptImageFalModel(prefer.id)) {
            normalizeAnyGptImageFalNodeSettings(prefer.id, newSettings);
        } else if (isGptImage2OfficialSizeUiModel(prefer.id)) {
            normalizeGptImage2NodeSettings(newSettings);
        } else if (isMuseImageFalModel(prefer.id)) {
            normalizeMuseImageFalNodeSettings(newSettings);
        } else if (isMaiImage25ProFalModel(prefer.id)) {
            normalizeMaiImage25ProFalNodeSettings(newSettings);
        } else if (isQwenImage3FalModel(prefer.id)) {
            normalizeQwenImage3FalNodeSettings(newSettings);
        } else if (isMiniMaxH3ImageFalModel(prefer.id)) {
            normalizeMiniMaxH3ImageFalNodeSettings(newSettings);
        } else if (isSeedream50LiteFalModel(prefer.id)) {
            normalizeSeedream50LiteFalNodeSettings(newSettings);
        } else if (isSeedream50ProFalModel(prefer.id)) {
            normalizeSeedream50ProFalNodeSettings(newSettings);
        } else if (isSeedream55FalModel(prefer.id)) {
            normalizeSeedream55FalNodeSettings(newSettings);
        } else if (isGrokImagineImage20FalModel(prefer.id)) {
            normalizeGrokImagineImage20FalNodeSettings(newSettings);
        } else if (isGrokImagineImageFalModel(prefer.id)) {
            normalizeGrokImagineImageFalNodeSettings(newSettings);
        }
        newSettings.eraserPlatformGroup = newSettings.platformGroup;
        delete newSettings.platformGroup;
        updateNode(node.id, { settings: newSettings });
        setEraserGenSettings(newSettings);
        setEraserRatio('Auto');
        setEraserResolution(
            resolveEditImageUiResolution(
                prefer.id,
                String(newSettings.gptImage2Resolution || newSettings.resolution || ''),
            ),
        );
        const q = newSettings.gptImageQuality;
        if (typeof q === 'string' && q) setEraserGptImageQuality(q);
    }, [isEraserToolOpen, eraserImageConfigList, eraserModelId, node.id, node.settings, updateNode]);

    useEffect(() => {
        if (!isEraserToolOpen) return;
        setEraserRatio('Auto');
    }, [isEraserToolOpen]);

    const applyEraserModelSelection = useCallback(
        (id: string) => {
            setEraserModelId(id);
            const newSettings: Record<string, unknown> = { ...(node.settings || {}) };
            applyPlatformGroupMemoryToSettings(id, newSettings);
            applyImageModelMemoryToNodeSettings(id, getModelSettings(id), newSettings, {
                preserveRatio: true,
            });
            if (isAnyGptImageFalModel(id)) {
                normalizeAnyGptImageFalNodeSettings(id, newSettings);
            } else if (isGptImage2OfficialSizeUiModel(id)) {
                normalizeGptImage2NodeSettings(newSettings);
            } else if (isMuseImageFalModel(id)) {
                normalizeMuseImageFalNodeSettings(newSettings);
            } else if (isMaiImage25ProFalModel(id)) {
                normalizeMaiImage25ProFalNodeSettings(newSettings);
            } else if (isQwenImage3FalModel(id)) {
                normalizeQwenImage3FalNodeSettings(newSettings);
            } else if (isMiniMaxH3ImageFalModel(id)) {
                normalizeMiniMaxH3ImageFalNodeSettings(newSettings);
            } else if (isSeedream50LiteFalModel(id)) {
                normalizeSeedream50LiteFalNodeSettings(newSettings);
            } else if (isSeedream50ProFalModel(id)) {
                normalizeSeedream50ProFalNodeSettings(newSettings);
            } else if (isSeedream55FalModel(id)) {
                normalizeSeedream55FalNodeSettings(newSettings);
            } else if (isGrokImagineImage20FalModel(id)) {
                normalizeGrokImagineImage20FalNodeSettings(newSettings);
            } else if (isGrokImagineImageFalModel(id)) {
                normalizeGrokImagineImageFalNodeSettings(newSettings);
            }
            newSettings.eraserPlatformGroup = newSettings.platformGroup;
            delete newSettings.platformGroup;
            updateNode(node.id, { settings: newSettings });
            setEraserGenSettings(newSettings);
            setEraserRatio('Auto');
            setEraserResolution(
                resolveEditImageUiResolution(
                    id,
                    String(newSettings.gptImage2Resolution || newSettings.resolution || ''),
                ),
            );
            const q = newSettings.gptImageQuality;
            if (typeof q === 'string' && q) setEraserGptImageQuality(q);
        },
        [node.id, node.settings, updateNode],
    );

    useEffect(() => {
        if (!isEraserToolOpen || !eraserModelId) return;
        const resOpts = eraserResolutionOptions;
        if (!resOpts.length) {
            if (eraserResolution) setEraserResolution('');
            return;
        }
        if (!resOpts.includes(eraserResolution)) {
            setEraserResolution(resolveEditImageUiResolution(eraserModelId, eraserResolution));
        }
    }, [isEraserToolOpen, eraserModelId, eraserResolutionOptions, eraserResolution]);

    useEffect(() => {
        setEraserGenUseAliyunOss(Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss));
    }, [node.id, node.settings?.genUseAliyunOss]);

    useEffect(() => {
        const sync = () => {
            setEraserGlobalOssEnabled(isGlobalOssUploadEnabled());
            setEraserOssConfigured(isMediaHostingConfigured());
            setEraserMediaHostingProvider(getMediaHostingProvider());
            setEraserMediaHostingLabel(getMediaHostingNodeToggleLabel(getMediaHostingProvider()));
        };
        sync();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    useEffect(() => {
        if (eraserOssConfigured || eraserGlobalOssEnabled) return;
        if (!eraserGenUseAliyunOss) return;
        setEraserGenUseAliyunOss(false);
        const latest = { ...(nodeSettingsRef.current as Record<string, unknown>) };
        if (latest.genUseAliyunOss) {
            updateNode(node.id, {
                settings: { ...latest, genUseAliyunOss: false },
            });
        }
    }, [eraserOssConfigured, eraserGlobalOssEnabled, eraserGenUseAliyunOss, node.id, updateNode]);

    useEffect(() => {
        const sett = (node.settings || {}) as Record<string, unknown>;
        const isOn = Boolean(sett.eraserToolActive);
        const keep = isEraserToolOpen || isErasing;
        if (keep && !isOn) {
            updateNode(node.id, { settings: { ...node.settings, eraserToolActive: true, suppressHoverUi: true } });
        } else if (!keep && isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    eraserToolActive: undefined,
                    suppressHoverUi: undefined,
                },
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isEraserToolOpen, isErasing, node.id]);

    useEffect(() => {
        if (
            !setActiveDropdown ||
            !activeDropdown ||
            activeDropdown.nodeId !== eraserActiveNodeId
        ) {
            return;
        }

        const onDocPointerDown = (evt: PointerEvent) => {
            const target = evt.target as HTMLElement | null;
            if (!target) return;
            if (performance.now() < dropdownCloseSuppressUntilRef.current) return;
            if (
                target.closest(
                    '.node-dropdown-menu, [data-edit-image-bottom-panel], [data-edit-image-tools-toolbar], [data-eraser-tool-panel], [data-platform-group-picker-menu]',
                )
            ) {
                return;
            }
            if (
                eraserModelBtnRef.current?.contains(target) ||
                eraserResolutionBtnRef.current?.contains(target)
            ) {
                return;
            }
            if (target.closest('[data-model-select-area]')) return;
            setActiveDropdown(null);
        };
        window.addEventListener('pointerdown', onDocPointerDown, true);
        return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
    }, [activeDropdown, eraserActiveNodeId, setActiveDropdown]);

    const runEraseWithMask = useCallback(
        async (
            compositeBlob: Blob,
            promptColorNames: string[],
            onProgress?: (progress: number) => void,
        ) =>
            runSmartEraseWithMask({
                compositeBlob,
                promptColorNames,
                eraserModelId,
                eraserRatio: 'Auto',
                eraserResolution,
                eraserGptImageQuality: eraserGptImageQuality || 'high',
                eraserGenSettings: {
                    ...eraserGenSettings,
                    ratio: 'Auto',
                    gptImage2AspectRatio: 'Auto',
                },
                eraserPlatformGroup,
                apiConfigs,
                globalApiKey,
                onProgress,
            }),
        [
            eraserModelId,
            eraserResolution,
            eraserGptImageQuality,
            eraserGenSettings,
            eraserPlatformGroup,
            apiConfigs,
            globalApiKey,
        ],
    );

    const toggleEraser = useCallback(() => {
        setIsEraserToolOpen((open) => {
            const next = !open;
            if (next) {
                setIsEraserPainting(true);
            } else {
                setEraserMaskBlob(null);
                setEraserSaveMeta({ ...DEFAULT_ERASER_SAVE_META });
                setEraseError(null);
                setIsEraserPainting(false);
            }
            return next;
        });
    }, []);

    const handleEraseUse = useCallback(async () => {
        if (!eraserMaskBlob || isErasing) return;
        if (!setNodes || !setConnections) {
            setEraseError('无法创建结果节点，请刷新画布后重试');
            return;
        }
        const maskSnapshot = eraserMaskBlob;
        const colorNamesSnapshot = [...eraserSaveMeta.markColorNamesZh];
        setIsErasing(true);
        setEraseError(null);
        setEraserRatio('Auto');
        const resultNodeId = generateId();
        const eraserDisplayName = getEraserModelDisplayName(
            apiConfigs.find((c) => c.id === eraserModelId) || ({ id: eraserModelId } as ApiConfig),
        );
        const startTime = Date.now();
        const resultNode = createEraseResultInputImageNode({
            id: resultNodeId,
            sourceNode: node,
            existingNodes: nodes || [],
            modelId: eraserModelId,
            modelName: eraserDisplayName,
            pending: true,
            nodeName: '智能擦除',
            startTime,
        });
        setNodes((prev) => [...prev, resultNode]);
        setConnections((prev) => [...prev, { id: generateId(), from: node.id, to: resultNodeId }]);
        const historyId = generateId();
        if (setHistory) {
            setHistory((prev) => [
                {
                    id: historyId,
                    type: 'image',
                    url: '',
                    prompt: '智能擦除',
                    time: new Date().toLocaleTimeString(),
                    status: 'generating',
                    progress: 0,
                    modelName: eraserDisplayName,
                    sourceNodeId: node.id,
                    targetPreviewId: resultNodeId,
                    startTime,
                },
                ...prev,
            ]);
        }
        // 发送即关闭擦除 UI（对齐扩图：编辑器先收起，结果在下游窗生成）
        setActiveDropdown?.((current) =>
            current?.nodeId === eraserActiveNodeId ? null : current,
        );
        setEraserMaskBlob(null);
        setEraserSaveMeta({ ...DEFAULT_ERASER_SAVE_META });
        setIsEraserPainting(false);
        setIsEraserToolOpen(false);
        try {
            const { url: out } = await runEraseWithMask(maskSnapshot, colorNamesSnapshot, (p) => {
                if (!setHistory) return;
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === historyId
                            ? { ...h, progress: Math.max(0, Math.min(100, Math.round(p))) }
                            : h,
                    ),
                );
            });
            const prepared = await prepareExpandPreviewDisplayUrls(resultNodeId, [out]);
            if (!prepared.primaryDisplayUrl) {
                throw new Error('擦除未返回可用结果');
            }
            const durationMs = Math.max(0, Date.now() - startTime);
            const generationTime = `${(durationMs / 1000).toFixed(1)}s`;
            const eraseSettings = {
                eraserModelId,
                eraserModelName: eraserDisplayName,
                eraserResolution,
                eraserRatio: 'Auto',
                model: eraserDisplayName,
            };
            const historyItem = buildExpandCompletionHistoryItem(prepared, {
                id: historyId,
                type: 'image',
                prompt: '智能擦除',
                time: new Date().toLocaleTimeString(),
                status: 'completed',
                progress: 100,
                modelName: eraserDisplayName,
                sourceNodeId: node.id,
                targetPreviewId: resultNodeId,
                startTime,
                durationMs,
                generationTime,
            });
            if (setHistory) {
                setHistory((prev) =>
                    prev.some((h) => h.id === historyId)
                        ? prev.map((h) => (h.id === historyId ? historyItem : h))
                        : [historyItem, ...prev],
                );
            }
            const finalName = getErasePreviewNodeName(
                (nodes || []).filter((n) => n.id !== resultNodeId),
                node,
            );
            setNodes((prev) =>
                prev.map((n) =>
                    n.id === resultNodeId
                        ? ({
                              ...n,
                              nodeName: finalName,
                              ...buildEraseResultInputImagePatch(
                                  prepared,
                                  eraseSettings,
                                  (n.settings || {}) as Record<string, unknown>,
                              ),
                          } as CanvasNode)
                        : n,
                ),
            );
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (setHistory) {
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === historyId
                            ? { ...h, status: 'failed', progress: 0, errorMsg: msg }
                            : h,
                    ),
                );
            }
            setNodes((prev) =>
                prev.map((n) =>
                    n.id === resultNodeId
                        ? ({
                              ...n,
                              _expandPending: undefined,
                              _expandTaskStartTime: undefined,
                              settings: {
                                  ...(n.settings || {}),
                                  _eraseResultNode: true,
                                  _expandPending: undefined,
                                  _expandTaskStartTime: undefined,
                                  eraserModelId,
                                  eraserModelName: eraserDisplayName,
                                  eraserResolution,
                                  eraserRatio: 'Auto',
                              },
                          } as CanvasNode)
                        : n,
                ),
            );
        } finally {
            setIsErasing(false);
        }
    }, [
        eraserMaskBlob,
        eraserSaveMeta.markColorNamesZh,
        isErasing,
        setNodes,
        setConnections,
        generateId,
        node,
        nodes,
        runEraseWithMask,
        getEraserModelDisplayName,
        apiConfigs,
        eraserModelId,
        eraserResolution,
        setHistory,
        setActiveDropdown,
        eraserActiveNodeId,
    ]);

    const eraserToolbarApi: InputImageEraserToolbarApi = useMemo(
        () =>
            buildInputImageEraserToolbarApi({
                imageUrl: paintImageUrl,
                isDark,
                node,
                updateNode,
                setActiveDropdown,
                suppressDropdownCloseBriefly,
                setIsEraserToolOpen,
                setIsEraserPainting,
                setEraserMaskBlob,
                eraserActiveNodeId,
                eraserImageConfigList,
                eraserModelBtnRef,
                eraserModelConfig,
                isEraserModelDropdownOpen,
                eraserModelId,
                applyEraserModelSelection,
                getEraserModelDisplayName,
                eraserModelMenuRef,
                eraserModelDropdownMenuWidth,
                eraserGlobalOssEnabled,
                eraserOssConfigured,
                eraserMediaHostingProvider,
                eraserGenUseAliyunOss,
                setEraserGenUseAliyunOss,
                nodeSettingsRef,
                showEraserThirdPartyPlatformUi,
                eraserPlatformGroup,
                eraserResolution,
                setEraserResolution,
                eraserResolutionBtnRef,
                isEraserResolutionDropdownOpen,
                eraserResolutionOptions,
                eraserResolutionMenuRef,
                eraserBrushWidth,
                setEraserBrushWidth,
                eraseError,
                eraserMaskBlob,
                isErasing,
                handleEraseUse,
            }),
        [
            paintImageUrl,
            isDark,
            node,
            updateNode,
            setActiveDropdown,
            suppressDropdownCloseBriefly,
            eraserActiveNodeId,
            eraserImageConfigList,
            eraserModelConfig,
            isEraserModelDropdownOpen,
            eraserModelId,
            applyEraserModelSelection,
            getEraserModelDisplayName,
            eraserModelDropdownMenuWidth,
            eraserGlobalOssEnabled,
            eraserOssConfigured,
            eraserMediaHostingProvider,
            eraserGenUseAliyunOss,
            showEraserThirdPartyPlatformUi,
            eraserPlatformGroup,
            eraserResolution,
            isEraserResolutionDropdownOpen,
            eraserResolutionOptions,
            eraserBrushWidth,
            eraseError,
            eraserMaskBlob,
            isErasing,
            handleEraseUse,
        ],
    );

    return {
        paintImageUrl,
        isEraserToolOpen,
        setIsEraserToolOpen,
        isEraserPainting,
        setIsEraserPainting,
        eraserMaskBlob,
        setEraserMaskBlob,
        eraserSaveMeta,
        setEraserSaveMeta,
        eraserMarkPreset,
        setEraserMarkPreset,
        eraserBrushWidth,
        setEraserBrushWidth,
        eraserModelId,
        setEraserModelId,
        eraserRatio,
        setEraserRatio,
        eraserResolution,
        setEraserResolution,
        eraserGptImageQuality,
        setEraserGptImageQuality,
        eraserGenSettings,
        setEraserGenSettings,
        eraserImageConfigList,
        isErasing,
        eraseError,
        setEraseError,
        toggleEraser,
        handleEraseUse,
        applyEraserModelSelection,
        eraserToolbarApi,
        runEraseWithMask,
        eraserMarkPresets: ERASER_MARK_PRESETS,
        defaultEraserSaveMeta: DEFAULT_ERASER_SAVE_META,
    };
}
