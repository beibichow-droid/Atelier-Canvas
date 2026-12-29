import type { LightboxItem } from '../UI/Lightbox';
/**
 * 去除背景节点
 * UI / 交互对齐图片增强（Topaz）与智能超清：紧凑预览壳 + 底部浮层设置面板。
 * - Fal：fal-ai/imageutils/rembg（Comfly /fal）
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, Image as ImageIcon, Loader2 } from 'lucide-react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { contentStore } from '../../utils/contentStore';
import {
    DEFAULT_FAL_BASE_URL,
    FAL_GLOBAL_BASE_URL_KEY,
    getFalPrefix,
    normalizeBaseUrl,
    runFalRembg,
} from '../../utils/falComflyApi';
import {
    buildNb3SegmentInput,
    NB3_SEGMENT_API_PATH,
    NB3_TOOL_RESOLUTIONS,
    normalizeNb3SegmentPlacement,
    normalizeNb3ToolResolution,
    parseNb3SegmentObjects,
    runNb3FalImageTool,
} from '../../utils/nanoBanana3ToolsFal';
import {
    normalizeRembgProvider,
    rembgNodeTitle,
    rembgProviderLabel,
    REMBG_PROVIDER_OPTIONS,
    type RembgProviderId,
} from '../../utils/rembgProvider';
import {
    buildHistoryItemPatchFromGlobalOss,
    isLikelyOssThumbnailPixelSize,
    tryResolveGenResultForGlobalOss,
} from '../../utils/globalOssMaterial';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    getMediaHostingProvider,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import { downloadAndGetLocalUrl, getOriginalDimensionsForDisplayUrl } from '../../utils/helpers';
import { resolveInputImageAssetIdForDownstream } from '../../utils/editImageHistoryLocalCache';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { applyCanvasNodeCompactMediaFitLive } from '../../utils/canvasNodeMediaFitLive';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { parsePreviewSizeLabel } from './genImageVideo/utils/compactPreviewUtils';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { CompactMediaResultToolbar } from './compactMedia/CompactMediaResultToolbar';
import { CompactMediaPreviewFailCard } from './compactMedia/CompactMediaPreviewFailCard';
import { getCompactMediaEmptyHint } from './compactMedia/compactMediaEmptyHint';
import { useCompactMediaResultActions } from './compactMedia/useCompactMediaResultActions';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { isNodeGeneratingVisualActive, setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const REMBG_SETTINGS_PANEL_WIDTH_PX = 400;

const OUTPUT_MODE_CHOICES = [
    { value: false, label: '保留画幅' },
    { value: true, label: '裁切主体' },
] as const;

function formatRembgSizeLabel(w: number, h: number): string {
    return `${Math.round(w)}×${Math.round(h)}`;
}

function resolveRembgUpstreamAssetId(
    nodeId: string,
    connections: Connection[],
    nodes: CanvasNode[],
): string | undefined {
    const conn = connections.find((c) => c.to === nodeId && (!c.inputType || c.inputType === 'default'));
    const upstream = conn ? nodes.find((n) => n.id === conn.from) : undefined;
    if (!upstream) return undefined;
    return (
        resolveInputImageAssetIdForDownstream(upstream) ||
        upstream._contentAssetId ||
        (upstream.settings as { _contentAssetId?: string } | undefined)?._contentAssetId
    );
}

async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    const blob = await fetch(blobUrl).then((r) => {
        if (!r.ok) throw new Error('无法读取本地 blob 资源');
        return r.blob();
    });
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('本地资源转 Base64 失败'));
        reader.readAsDataURL(blob);
    });
}

interface RembgNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    getConnectedInputImages: (nodeId: string) => string[];
    generateId: () => string;
    globalApiKey?: string;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    enableGenerationNodeAnimation?: boolean;
    setLightboxItem?: (item: LightboxItem) => void;
    setLightboxOpen?: React.Dispatch<React.SetStateAction<boolean>>;
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}

export const RembgNodeInline: React.FC<RembgNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    getConnectedInputImages,
    generateId,
    globalApiKey = '',
    setHistory,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    onGenPromptPanelUiChange,
    enableGenerationNodeAnimation = true,
    setLightboxItem,
    setLightboxOpen,
    onDownloadSelected,
}) => {
    useUiLanguage();
    const [isGenerating, setIsGenerating] = useState(() => Boolean(node.isGenerating));
    const [progressFadeOut, setProgressFadeOut] = useState(false);
    const progressFillRef = useRef<HTMLDivElement | null>(null);
    const progressThinBarRef = useRef<HTMLDivElement | null>(null);
    const wasGeneratingRef = useRef(Boolean(node.isGenerating));
    // 生成壳以本地任务态为准。node.isGenerating 已是 UI-only，完成 patch 可能写不进 nodes，
    // 若继续 OR 它会把扫描动画钉死在结果图上。
    const showGeneratingOverlay = isGenerating || progressFadeOut;

    useEffect(() => {
        if (isGenerating) setNodeGeneratingVisual(node.id, true);
    }, [isGenerating, node.id]);

    useLayoutEffect(() => {
        if (isGenerating) return;
        if (taskRuntimeStore.getNodeSnapshot(node.id).status === 'generating') return;
        if (!isNodeGeneratingVisualActive(node.id)) return;
        setNodeGeneratingVisual(node.id, false);
    }, [isGenerating, node.id]);

    useEffect(() => {
        if (wasGeneratingRef.current && !isGenerating) {
            setProgressFadeOut(true);
        }
        wasGeneratingRef.current = isGenerating;
    }, [isGenerating]);

    useEffect(() => {
        if (!progressFadeOut) return;
        const t = window.setTimeout(() => setProgressFadeOut(false), 450);
        return () => window.clearTimeout(t);
    }, [progressFadeOut]);

    const [error, setError] = useState<string | null>(null);
    const [displayInputUrl, setDisplayInputUrl] = useState<string | null>(null);
    const [resultDisplayUrl, setResultDisplayUrl] = useState<string | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [providerMenuOpen, setProviderMenuOpen] = useState(false);
    const [canvasZoom, setCanvasZoom] = useState(() => getLatestCanvasView().zoom || 1);
    const [genUseAliyunOss, setGenUseAliyunOss] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss),
    );
    const [globalOssUploadEnabled, setGlobalOssUploadEnabled] = useState(() => isGlobalOssUploadEnabled());
    const [ossConfigured, setOssConfigured] = useState(() => isMediaHostingOssConfigured());
    const [mediaHostingProvider, setMediaHostingProvider] = useState<MediaHostingProvider>(() =>
        getMediaHostingProvider(),
    );
    const nodeSettingsRef = useRef(node.settings);
    useEffect(() => {
        nodeSettingsRef.current = node.settings;
    }, [node.settings]);

    const rootRef = useRef<HTMLDivElement | null>(null);
    const settingsHostRef = useRef<HTMLDivElement | null>(null);
    const settingsCardRef = useRef<HTMLDivElement | null>(null);
    const settingsOpenRef = useRef(false);
    settingsOpenRef.current = settingsOpen;

    const rembgProvider: RembgProviderId = normalizeRembgProvider(
        (node.settings as Record<string, unknown> | undefined)?.rembgProvider,
    );
    const isNb3Segment = rembgProvider === 'nb3-segment';
    const cropToBbox = Boolean(node.settings?.rembgCropToBbox) && !isNb3Segment;
    const nb3SegmentObjectsText = String((node.settings as Record<string, unknown> | undefined)?.nb3SegmentObjects ?? '');
    const nb3SegmentPlacement = normalizeNb3SegmentPlacement((node.settings as Record<string, unknown> | undefined)?.nb3SegmentPlacement);
    const nb3SegmentResolution = normalizeNb3ToolResolution((node.settings as Record<string, unknown> | undefined)?.nb3SegmentResolution);
    const providerOptions = REMBG_PROVIDER_OPTIONS;

    useEffect(() => {
        setGenUseAliyunOss(Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss));
    }, [node.id, node.settings?.genUseAliyunOss]);

    useEffect(() => {
        const sync = () => {
            setGlobalOssUploadEnabled(isGlobalOssUploadEnabled());
            setOssConfigured(isMediaHostingOssConfigured());
            setMediaHostingProvider(getMediaHostingProvider());
        };
        sync();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    useEffect(() => {
        if (ossConfigured || globalOssUploadEnabled) return;
        if (!genUseAliyunOss) return;
        setGenUseAliyunOss(false);
        const latest = { ...(nodeSettingsRef.current as Record<string, unknown>) };
        if (latest.genUseAliyunOss) {
            updateNode(node.id, {
                settings: { ...latest, genUseAliyunOss: false },
            });
        }
    }, [ossConfigured, globalOssUploadEnabled, genUseAliyunOss, node.id, updateNode]);

    const inputImages = getConnectedInputImages(node.id);
    const inputUrl = inputImages[0] || null;
    const connectedUpstreamAssetId = useMemo(
        () => resolveRembgUpstreamAssetId(node.id, connections, nodes),
        [node.id, connections, nodes],
    );
    const isSelected = selectedNodeId === node.id;
    const resultContentRaw = typeof node.content === 'string' ? node.content.trim() : '';

    useEffect(() => {
        if (!inputUrl) {
            setDisplayInputUrl(null);
            return;
        }
        let cancelled = false;
        let revokeUrl: string | null = null;
        void (async () => {
            try {
                const { resolveConnectedInputOriginalUrlAsync } = await import('../../utils/globalOssMaterial');
                const resolved = await resolveConnectedInputOriginalUrlAsync(
                    node.id,
                    inputUrl,
                    connections,
                    nodes,
                    { assetId: connectedUpstreamAssetId, mediaType: 'image' },
                );
                if (cancelled) {
                    if (resolved.startsWith('blob:') && resolved !== inputUrl) {
                        URL.revokeObjectURL(resolved);
                    }
                    return;
                }
                if (resolved.startsWith('blob:') && resolved !== inputUrl) {
                    revokeUrl = resolved;
                }
                setDisplayInputUrl(resolved || null);
            } catch {
                if (!cancelled) setDisplayInputUrl(inputUrl);
            }
        })();
        return () => {
            cancelled = true;
            if (revokeUrl) URL.revokeObjectURL(revokeUrl);
        };
    }, [inputUrl, node.id, connections, nodes, connectedUpstreamAssetId]);

    useEffect(() => {
        if (!resultContentRaw) {
            setResultDisplayUrl(null);
            return;
        }
        let cancelled = false;
        void (async () => {
            let url = resultContentRaw;
            try {
                if (url.startsWith('content_ref:')) {
                    await contentStore.init();
                    const resolved = await contentStore.get(contentStore.extractId(url));
                    if (resolved) url = resolved;
                }
            } catch {
                /* keep raw */
            }
            if (!cancelled) setResultDisplayUrl(url);
        })();
        return () => {
            cancelled = true;
        };
    }, [resultContentRaw]);

    const openSettingsPanel = useCallback(() => {
        selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
            forceSingle: true,
        });
        setGenPromptPanelOpen(node.id, true);
        onGenPromptPanelUiChange?.(node.id, true);
        setSettingsOpen(true);
    }, [node.id, onGenPromptPanelUiChange, setSelectedNodeId, setSelectedNodeIds]);

    const closeSettingsPanel = useCallback(() => {
        setSettingsOpen(false);
        setGenPromptPanelOpen(node.id, false);
        onGenPromptPanelUiChange?.(node.id, false);
    }, [node.id, onGenPromptPanelUiChange]);

    const wasSelectedRef = useRef(false);
    useEffect(() => {
        if (isSelected && !wasSelectedRef.current) {
            openSettingsPanel();
        } else if (!isSelected && settingsOpenRef.current) {
            closeSettingsPanel();
        }
        wasSelectedRef.current = isSelected;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional edge trigger
    }, [isSelected]);

    useEffect(() => {
        return () => {
            setGenPromptPanelOpen(node.id, false);
            onGenPromptPanelUiChange?.(node.id, false);
        };
    }, [node.id, onGenPromptPanelUiChange]);

    useEffect(() => {
        setCanvasZoom(getLatestCanvasView().zoom || 1);
        return subscribeCanvasView((view) => {
            setCanvasZoom(view.zoom || 1);
        });
    }, []);

    useEffect(() => {
        if (!settingsOpen) return;
        const onDown = (e: MouseEvent) => {
            const t = e.target as Node | null;
            if (!t) return;
            if (rootRef.current?.contains(t)) return;
            if (settingsHostRef.current?.contains(t)) return;
            closeSettingsPanel();
        };
        window.addEventListener('mousedown', onDown, true);
        return () => window.removeEventListener('mousedown', onDown, true);
    }, [settingsOpen, closeSettingsPanel]);

    const settingsBoundary = useFloatingPromptPanelBoundary({
        hostRef: settingsHostRef,
        open: settingsOpen,
        zoom: canvasZoom,
        remeasureKey: `${settingsOpen}`,
        stabilizeNodeId: node.id,
    });
    useApplyCanvasLockedUiScale(settingsCardRef, '50% 0%', settingsOpen);

    const applyResultMediaFit = useCallback(
        (mw: number, mh: number) => {
            if (!(mw > 0) || !(mh > 0)) return;
            applyCanvasNodeCompactMediaFitLive({
                nodeId: node.id,
                mw,
                mh,
                setNodes,
                currentWidth: node.width,
                currentHeight: node.height,
                hasCustomSize: false,
                actualSizeLabel: { w: mw, h: mh },
            });
        },
        [node.height, node.id, node.width, setNodes],
    );

    const canvasZoomMediaOpacity = getCanvasZoomBandOpacity(canvasZoom);
    const {
        previewFailed,
        previewNonce,
        markPreviewFailed,
        retryPreview,
        handleDownload,
        handleFullscreen,
    } = useCompactMediaResultActions({
        node,
        resultUrl: resultDisplayUrl,
        mediaType: 'image',
        onDownloadSelected,
        setLightboxItem,
        setLightboxOpen,
    });

    const setRembgProvider = useCallback(
        (next: RembgProviderId) => {
            const latest = { ...(nodeSettingsRef.current as Record<string, unknown>) };
            updateNode(node.id, {
                nodeName: '去除背景',
                settings: {
                    ...latest,
                    rembgProvider: next,
                    ...(next === 'nb3-segment' ? { rembgCropToBbox: false } : {}),
                },
            });
            setProviderMenuOpen(false);
        },
        [node.id, updateNode],
    );

    const handleGenerate = useCallback(async () => {
        if (!inputUrl) {
            setError('请先连接一张图片');
            return;
        }
        const provider: RembgProviderId = normalizeRembgProvider(
            (nodeSettingsRef.current as Record<string, unknown> | undefined)?.rembgProvider,
        );
        const useNb3 = provider === 'nb3-segment';
        const latestSettings = (nodeSettingsRef.current || {}) as Record<string, unknown>;
        const nb3Objects = parseNb3SegmentObjects(latestSettings.nb3SegmentObjects);
        const apiKey = String(globalApiKey || '').trim();
        if (!apiKey) {
            setError('请先在 API 设置中填写 Key');
            return;
        }

        setError(null);
        setProgressFadeOut(false);
        setIsGenerating(true);
        updateNode(node.id, { isGenerating: true, errorMsg: '' });

        const startedAt = Date.now();
        const historyId = setHistory ? generateId() : '';
        const promptLabel = useNb3
            ? `指定对象抠图${nb3Objects.length ? ` · ${nb3Objects.join('、')}` : ''}`
            : cropToBbox
              ? '去除背景（裁切到主体）'
              : '去除背景';
        const modelName = useNb3
            ? `Fal / ${NB3_SEGMENT_API_PATH}`
            : 'Fal / imageutils/rembg';

        if (setHistory && historyId) {
            const pendingItem: HistoryItem = {
                id: historyId,
                url: '',
                type: 'image',
                prompt: promptLabel,
                time: new Date().toLocaleTimeString(),
                status: 'generating',
                progress: 5,
                modelName,
                sourceNodeId: node.id,
                startTime: startedAt,
            };
            setHistory((prev) => [pendingItem, ...(isGlobalOssUploadEnabled() ? prev : prev.slice(0, 99))]);
        }

        try {
            const useOssForApi =
                Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss) ||
                isGlobalOssUploadEnabled();

            const { resolveConnectedInputOriginalUrlAsync } = await import('../../utils/globalOssMaterial');
            let requestImageUrl = await resolveConnectedInputOriginalUrlAsync(
                node.id,
                inputUrl,
                connections,
                nodes,
                { assetId: connectedUpstreamAssetId, mediaType: 'image' },
            );
            if (!requestImageUrl) throw new Error('无法读取输入原图');

            if (useOssForApi) {
                const { resolveGenReferenceUrlsForApi } = await import('../../utils/agentAliyunOssMedia');
                [requestImageUrl] = await resolveGenReferenceUrlsForApi([requestImageUrl], {
                    useOss: true,
                    metaByIndex: [{ type: 'image', assetId: connectedUpstreamAssetId }],
                });
            } else if (!requestImageUrl.startsWith('data:image/') && !isRemoteHttpUrl(requestImageUrl)) {
                if (requestImageUrl.startsWith('blob:') || isTauriAssetProtocolUrl(requestImageUrl)) {
                    requestImageUrl = await blobUrlToDataUrl(requestImageUrl);
                }
            }

            const onProgress = (p: number) => {
                if (setHistory && historyId) {
                    setHistory((prev) =>
                        prev.map((h) => (h.id === historyId ? { ...h, progress: p } : h)),
                    );
                }
            };

            const falPrefixForRun = getFalPrefix(
                normalizeBaseUrl(localStorage.getItem(FAL_GLOBAL_BASE_URL_KEY) || DEFAULT_FAL_BASE_URL),
            );
            const resultUrls: string[] = useNb3
                ? await runNb3FalImageTool({
                      falPrefix: falPrefixForRun,
                      apiKey,
                      modelPath: NB3_SEGMENT_API_PATH,
                      body: buildNb3SegmentInput({
                          imageUrl: requestImageUrl,
                          objects: nb3Objects,
                          placement: latestSettings.nb3SegmentPlacement,
                          resolution: latestSettings.nb3SegmentResolution,
                      }),
                      onProgress,
                  })
                : [];
            const resultUrl = useNb3
                ? resultUrls[0]
                : await runFalRembg({
                      falPrefix: getFalPrefix(
                          normalizeBaseUrl(
                              localStorage.getItem(FAL_GLOBAL_BASE_URL_KEY) || DEFAULT_FAL_BASE_URL,
                          ),
                      ),
                      apiKey,
                      imageUrl: requestImageUrl,
                      syncMode: false,
                      cropToBbox,
                      onProgress,
                  });

            const taskRefId = historyId || `rembg_${generateId()}`;
            const ossPack = await tryResolveGenResultForGlobalOss([resultUrl], taskRefId, false);
            let resultAssetId = `rembg_${generateId()}`;
            let displayUrl = resultUrl;
            let historyCloudPatch: Partial<HistoryItem> = {};

            if (ossPack) {
                displayUrl = ossPack.displayUrls[0] || ossPack.remoteUrls[0] || resultUrl;
                historyCloudPatch = buildHistoryItemPatchFromGlobalOss(ossPack, { type: 'image' });
            } else {
                displayUrl = await downloadAndGetLocalUrl(resultUrl, resultAssetId, undefined, {
                    usePreviewQuality: true,
                });
            }

            let sizeLabel: string | undefined;
            try {
                const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
                    const img = new Image();
                    img.onload = () => {
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                            resolve({ w: img.naturalWidth, h: img.naturalHeight });
                        } else {
                            resolve(null);
                        }
                    };
                    img.onerror = () => resolve(null);
                    img.src = resultUrl;
                });
                if (dims && !isLikelyOssThumbnailPixelSize(dims.w, dims.h)) {
                    sizeLabel = formatRembgSizeLabel(dims.w, dims.h);
                    applyResultMediaFit(dims.w, dims.h);
                } else if (dims) {
                    applyResultMediaFit(dims.w, dims.h);
                }
            } catch {
                /* keep frame */
            }

            updateNode(node.id, {
                content: displayUrl,
                _contentAssetId: ossPack ? undefined : resultAssetId,
                isGenerating: false,
                errorMsg: '',
                settings: {
                    ...(node.settings || {}),
                    rembgProvider: provider,
                    rembgCropToBbox: useNb3 ? false : cropToBbox,
                    rembgModelName: modelName,
                    ...(ossPack?.ossSettings || {}),
                    ...(sizeLabel
                        ? {
                              previewActualSize: sizeLabel,
                              previewSize: sizeLabel,
                              hasCustomSize: undefined,
                          }
                        : {}),
                    ...(ossPack
                        ? {
                              generatedImages: [
                                  {
                                      id: taskRefId,
                                      thumbUrl: displayUrl,
                                      fullUrl: ossPack.remoteUrls[0] || displayUrl,
                                      createdAt: Date.now(),
                                  },
                              ],
                          }
                        : {}),
                },
            });

            if (setHistory && historyId) {
                const finishedAt = Date.now();
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === historyId
                            ? {
                                  ...h,
                                  url: resultUrl,
                                  prompt: promptLabel,
                                  status: 'completed',
                                  progress: 100,
                                  durationMs: Math.max(0, finishedAt - startedAt),
                                  generationTime: `${((finishedAt - startedAt) / 1000).toFixed(1)}s`,
                                  errorMsg: '',
                                  _assetId: ossPack ? h._assetId : resultAssetId,
                                  ...historyCloudPatch,
                                  ...(resultUrls.length > 1 ? { mjImages: resultUrls } : {}),
                              }
                            : h,
                    ),
                );
            }
            if (!ossPack && historyId) {
                void import('../../utils/historyOssBackup')
                    .then(({ scheduleHistoryOssAutoUpload }) =>
                        scheduleHistoryOssAutoUpload(historyId, [resultAssetId]),
                    )
                    .catch(() => {});
            }
        } catch (e) {
            const errMsg = e instanceof Error ? e.message : '去除背景失败';
            setError(errMsg);
            updateNode(node.id, { isGenerating: false, errorMsg: errMsg });
            if (setHistory && historyId) {
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === historyId ? { ...h, status: 'failed', progress: 0, errorMsg: errMsg } : h,
                    ),
                );
            }
        } finally {
            setIsGenerating(false);
            setNodeGeneratingVisual(node.id, false);
        }
    }, [
        applyResultMediaFit,
        connectedUpstreamAssetId,
        connections,
        cropToBbox,
        generateId,
        globalApiKey,
        inputUrl,
        node.id,
        node.settings,
        nodes,
        setHistory,
        updateNode,
    ]);

    const labelClass = `text-xs shrink-0 w-[4.5rem] ${isDark ? 'text-white/70' : 'text-zinc-500'}`;
    const segmentActive = isDark
        ? 'bg-white text-black border-white'
        : 'bg-zinc-900 text-white border-zinc-900';
    const segmentIdle = isDark
        ? 'border-white/20 text-white/90 hover:bg-white/5'
        : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50';
    const canGenerate = Boolean(inputUrl) && !isGenerating;

    const renderOssToggle = useCallback((): JSX.Element | null => {
        if (globalOssUploadEnabled || !ossConfigured) return null;
        const ossLabel = getMediaHostingNodeToggleLabel(mediaHostingProvider);
        return (
            <label
                className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                onMouseDown={(e) => e.stopPropagation()}
                title={getMediaHostingNodeToggleTitle(mediaHostingProvider)}
            >
                <input
                    type="checkbox"
                    checked={genUseAliyunOss}
                    onChange={(e) => {
                        const next = e.target.checked;
                        setGenUseAliyunOss(next);
                        const latest = { ...(nodeSettingsRef.current as Record<string, unknown>) };
                        updateNode(node.id, {
                            settings: { ...latest, genUseAliyunOss: next },
                        });
                    }}
                    className="h-3 w-3 cursor-pointer"
                />
                <span className="whitespace-nowrap" title={tUi(ossLabel)}>
                    {tUi(ossLabel)}
                </span>
            </label>
        );
    }, [
        globalOssUploadEnabled,
        ossConfigured,
        mediaHostingProvider,
        genUseAliyunOss,
        isDark,
        node.id,
        updateNode,
    ]);

    const handlePreviewPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        if (e.ctrlKey || e.metaKey) return;
        const startX = e.clientX;
        const startY = e.clientY;
        let clickStillValid = true;
        const onMove = (ev: PointerEvent) => {
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
                clickStillValid = false;
            }
        };
        const onUp = (ev: PointerEvent) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            if (!clickStillValid) return;
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) return;
            openSettingsPanel();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    return (
        <div ref={rootRef} className="relative w-full h-full overflow-visible">
            {isSelected && resultDisplayUrl ? (
                <CompactMediaResultToolbar
                    node={node}
                    isSelected={isSelected}
                    isDark={isDark}
                    canvasZoomMediaOpacity={canvasZoomMediaOpacity}
                    onDownload={handleDownload}
                    onFullscreen={handleFullscreen}
                />
            ) : null}
            <div
                data-fal-rembg-preview
                className={`relative w-full h-full rounded-2xl overflow-hidden border cursor-pointer ${getViewportMediaShellClass(isDark)}`}
                onPointerDown={handlePreviewPointerDown}
            >
                {resultDisplayUrl ? (
                    <div className="flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden">
                        <img
                            key={`${resultDisplayUrl}:${previewNonce}`}
                            src={resultDisplayUrl}
                            alt={tUi("去除背景结果")}
                            className="max-h-full max-w-full object-contain"
                            draggable={false}
                            {...getCanvasImageLoadingProps(false)}
                            onError={markPreviewFailed}
                            onLoad={(e) => {
                                const img = e.currentTarget;
                                const mapped = getOriginalDimensionsForDisplayUrl(img.src);
                                const w = mapped?.width || img.naturalWidth;
                                const h = mapped?.height || img.naturalHeight;
                                if (!(w > 0 && h > 0)) return;
                                const fromThumb = !mapped && isLikelyOssThumbnailPixelSize(w, h);
                                applyResultMediaFit(w, h);
                                if (fromThumb) return;
                                const cached = parsePreviewSizeLabel(
                                    (node.settings as Record<string, unknown> | undefined)?.previewActualSize,
                                );
                                if (cached && !isLikelyOssThumbnailPixelSize(cached.w, cached.h)) {
                                    return;
                                }
                                updateNode(node.id, {
                                    settings: {
                                        ...(node.settings || {}),
                                        previewActualSize: formatRembgSizeLabel(w, h),
                                        previewSize: formatRembgSizeLabel(w, h),
                                        hasCustomSize: undefined,
                                    },
                                });
                            }}
                        />
                    </div>
                ) : (
                    <div
                        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-xs ${
                            isDark ? 'text-white/55' : 'text-zinc-500'
                        }`}
                    >
                        <ImageIcon size={22} className="opacity-70" />
                        <span>{getCompactMediaEmptyHint('image', Boolean(inputUrl))}</span>
                    </div>
                )}

                {showGeneratingOverlay && (
                    <div
                        data-compact-gen-progress-layer
                        className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none transition-opacity duration-400 ease-out ${
                            progressFadeOut && !isGenerating
                                ? 'opacity-0'
                                : 'opacity-100'
                        }`}
                        onTransitionEnd={(e) => {
                            if (e.propertyName !== 'opacity') return;
                            if (e.target !== e.currentTarget) return;
                            if (progressFadeOut && !isGenerating) {
                                setProgressFadeOut(false);
                            }
                        }}
                        aria-hidden
                    >
                        <GenerationNodeOverlay
                            seed={node.id}
                            progressFillRef={progressFillRef}
                            progressThinBarRef={progressThinBarRef}
                            isDark={isDark}
                        />
                    </div>
                )}

                {previewFailed && resultDisplayUrl ? (
                    <CompactMediaPreviewFailCard isDark={isDark} onRetry={retryPreview} />
                ) : null}

                {error ? (
                    <div className="absolute bottom-2 left-2 right-2 z-20 rounded-lg bg-black/55 px-2 py-1 text-[11px] text-red-300">
                        {error}
                    </div>
                ) : null}
            </div>

            <div
                ref={settingsHostRef}
                data-gen-prompt-panel="true"
                className={settingsOpen ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
                style={{
                    width: `min(${REMBG_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    maxWidth: `min(${REMBG_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    boxSizing: 'border-box',
                    ...settingsBoundary.style,
                }}
                onMouseDown={(e) => {
                    e.stopPropagation();
                    selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
                        forceSingle: true,
                    });
                }}
            >
                <div
                    ref={settingsCardRef}
                    className={`rounded-2xl border p-3 ${
                        isDark
                            ? 'border-white/15 bg-[#1f1f1f] text-white'
                            : 'border-zinc-200 bg-white text-zinc-900'
                    }`}
                    style={{
                        transition: 'none',
                        width: '100%',
                    }}
                >
                    <div className="mb-3 flex items-center gap-2">
                        <span
                            className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium ${
                                isDark
                                    ? 'border-white/20 bg-[#121212] text-white'
                                    : 'border-zinc-300 bg-white text-zinc-900'
                            }`}
                        >
                            {rembgNodeTitle(rembgProvider)}
                        </span>
                        <div
                            className={`h-8 w-8 shrink-0 overflow-hidden rounded-md border ${
                                isDark ? 'border-white/15 bg-black/30' : 'border-zinc-200 bg-zinc-50'
                            }`}
                        >
                            {displayInputUrl ? (
                                <img
                                    src={displayInputUrl}
                                    alt={tUi("输入")}
                                    className="h-full w-full object-cover"
                                    draggable={false}
                                />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center opacity-40">
                                    <ImageIcon size={12} />
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2.5">
                        <div className="relative flex items-center gap-2">
                            <span className={labelClass}>{tUi("模型选择")}</span>
                            <button
                                type="button"
                                className={`h-9 flex-1 rounded-lg border px-3 flex items-center justify-between text-sm ${
                                    isDark ? 'border-white/20 bg-[#1f1f1f]' : 'border-zinc-300 bg-white'
                                }`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setProviderMenuOpen((v) => !v);
                                }}
                            >
                                <span>{rembgProviderLabel(rembgProvider)}</span>
                                <ChevronDown size={14} className="opacity-40" />
                            </button>
                            {providerMenuOpen ? (
                                <div
                                    className={`absolute left-[4.5rem] right-0 top-[calc(100%+4px)] z-20 overflow-hidden rounded-lg border py-1 shadow-lg ${
                                        isDark
                                            ? 'border-white/15 bg-[#1f1f1f] text-white'
                                            : 'border-zinc-200 bg-white text-zinc-900'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {providerOptions.map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            className={`flex w-full items-center px-3 py-2 text-left text-sm transition-colors ${
                                                rembgProvider === opt.id
                                                    ? isDark
                                                        ? 'bg-white/10'
                                                        : 'bg-zinc-100'
                                                    : isDark
                                                      ? 'hover:bg-white/5'
                                                      : 'hover:bg-zinc-50'
                                            }`}
                                            onClick={() => setRembgProvider(opt.id)}
                                        >
                                            {tUi(opt.label)}
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>

                        {isNb3Segment ? (
                            <>
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("抠取对象")}</span>
                                    <input
                                        type="text"
                                        value={nb3SegmentObjectsText}
                                        placeholder={tUi("如：人物，包（留空抠主体）")}
                                        disabled={isGenerating}
                                        className={`h-8 min-w-0 flex-1 rounded-lg border px-3 text-sm ${
                                            isDark
                                                ? 'border-white/20 bg-[#1f1f1f] text-white placeholder:text-white/35'
                                                : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
                                        }`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => e.stopPropagation()}
                                        onKeyDown={(e) => e.stopPropagation()}
                                        onChange={(e) =>
                                            updateNode(node.id, {
                                                settings: { ...node.settings, nb3SegmentObjects: e.target.value },
                                            })
                                        }
                                    />
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("摆放位置")}</span>
                                    <div className="flex flex-1 gap-2">
                                        {([
                                            { id: 'original' as const, label: '保持原位' },
                                            { id: 'centered' as const, label: '居中' },
                                        ]).map((item) => (
                                            <button
                                                key={item.id}
                                                type="button"
                                                disabled={isGenerating}
                                                aria-pressed={nb3SegmentPlacement === item.id}
                                                className={`flex-1 h-8 rounded-lg text-sm border transition-colors ${
                                                    nb3SegmentPlacement === item.id ? segmentActive : segmentIdle
                                                }`}
                                                onClick={() =>
                                                    updateNode(node.id, {
                                                        settings: { ...node.settings, nb3SegmentPlacement: item.id },
                                                    })
                                                }
                                            >
                                                {tUi(item.label)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("分辨率")}</span>
                                    <div className="flex flex-1 gap-2">
                                        {NB3_TOOL_RESOLUTIONS.map((res) => (
                                            <button
                                                key={res}
                                                type="button"
                                                disabled={isGenerating}
                                                aria-pressed={nb3SegmentResolution === res}
                                                className={`flex-1 h-8 rounded-lg text-sm border transition-colors ${
                                                    nb3SegmentResolution === res ? segmentActive : segmentIdle
                                                }`}
                                                onClick={() =>
                                                    updateNode(node.id, {
                                                        settings: { ...node.settings, nb3SegmentResolution: res },
                                                    })
                                                }
                                            >
                                                {res}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("输出方式")}</span>
                                <div className="flex flex-1 gap-2">
                                    {OUTPUT_MODE_CHOICES.map((item) => (
                                        <button
                                            key={String(item.value)}
                                            type="button"
                                            className={`flex-1 h-8 rounded-lg text-sm border transition-colors ${
                                                cropToBbox === item.value ? segmentActive : segmentIdle
                                            }`}
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        rembgCropToBbox: item.value,
                                                    },
                                                })
                                            }
                                        >
                                            {tUi(item.label)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {error ? <div className="mt-2 text-[11px] text-red-400">{error}</div> : null}

                    <div className="mt-3 flex items-center justify-end gap-2">
                        {renderOssToggle()}
                        <button
                            type="button"
                            disabled={!canGenerate}
                            title={isNb3Segment ? tUi("开始指定对象抠图") : tUi("开始去除背景")}
                            aria-label={isNb3Segment ? tUi("开始指定对象抠图") : tUi("开始去除背景")}
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleGenerate();
                            }}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity active:scale-95 ${
                                !canGenerate
                                    ? isDark
                                        ? 'cursor-not-allowed bg-white/25 text-black/40'
                                        : 'cursor-not-allowed bg-zinc-300 text-zinc-500'
                                    : 'bg-white text-black hover:opacity-90'
                            }`}
                        >
                            {isGenerating ? (
                                <Loader2 size={16} className="animate-spin" strokeWidth={2.5} />
                            ) : (
                                <ArrowUp size={16} strokeWidth={2.5} />
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
