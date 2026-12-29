/**
 * 商品合图节点
 * UI 对齐动作迁移：紧凑预览壳 + 底部浮层素材设置。
 * Fal：Google Virtual Try-On / Bria FIBO-Edit-1.5 试穿与多图编辑（沿用画布 Fal 渠道 Key / Base URL）
 */

import { useAgentRunRequest } from './useAgentRunRequest';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, Image as ImageIcon, Loader2, Shirt } from 'lucide-react';
import type { CanvasNode, Connection, HistoryItem, MultiAngleConfig } from '../../types';
import type { LightboxItem } from '../UI/Lightbox';
import { contentStore } from '../../utils/contentStore';
import { createNode } from '../../utils/nodeFactory';
import { withIsolatedToolDispatchSettings } from '../../utils/mediaToolDispatch';
import { requestCompactGenPromptAutoOpen } from '../../utils/compactGenPromptAutoOpen';
import { JIMENG_DEFAULT_POSE, normalizeWaveSpeedMultiAngleConfig } from '../../utils/qwenMultiangleCamera';
import { openSmartEditFromNode } from '../../features/smartEdit';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { ImageResultTopToolbar } from './compactMedia/ImageResultTopToolbar';
import { useCompactMediaResultActions } from './compactMedia/useCompactMediaResultActions';
import { MultiAngleControllerLazy } from './genImageVideo/GenMediaToolOverlaysLazy';
import { CropSelectFullscreenEditorLazy } from './genImageVideo/CropSelectFullscreenEditorLazy';
import type { CropSelection } from './CropSelectOverlay';
import {
    DEFAULT_FAL_BASE_URL,
    FAL_GLOBAL_BASE_URL_KEY,
    getFalPrefix,
    normalizeBaseUrl,
    runFalVirtualTryOn,
} from '../../utils/falComflyApi';
import {
    BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS,
    BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS,
    VIRTUAL_TRY_ON_FAL_MODEL_OPTIONS,
    VIRTUAL_TRY_ON_FAL_NUM_IMAGE_OPTIONS,
    VIRTUAL_TRY_ON_MODE_OPTIONS,
    clampBriaVirtualTryOnSeed,
    clampVirtualTryOnNumImages,
    isBriaVirtualTryOnFalModel,
    isFiboEditVirtualTryOnMode,
    isProductHoldingVirtualTryOnMode,
    normalizeVirtualTryOnGarmentUrls,
    normalizeVirtualTryOnMode,
    resolveVirtualTryOnFalModelId,
    resolveVirtualTryOnFalModelName,
} from '../../utils/virtualTryOnFal';
import {
    buildHistoryItemPatchFromGlobalOss,
    isLikelyOssThumbnailPixelSize,
    isLikelyVideoDisplayUrl,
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
import { downloadAndGetLocalUrl } from '../../utils/helpers';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { applyCanvasNodeCompactMediaFitLive } from '../../utils/canvasNodeMediaFitLive';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { isNodeGeneratingVisualActive, setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const TRY_ON_SETTINGS_PANEL_WIDTH_PX = 440;

async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    const blob = await fetch(blobUrl).then((r) => {
        if (!r.ok) throw new Error('无法读取本地图片');
        return r.blob();
    });
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('本地图片转 Base64 失败'));
        reader.readAsDataURL(blob);
    });
}

function readImageFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('图片读取失败'));
        reader.readAsDataURL(file);
    });
}

function collectConnectedImageUrls(nodeId: string, connections: Connection[], nodes: CanvasNode[]): string[] {
    const nodesMap = new Map(nodes.map((n) => [n.id, n]));
    const urls: string[] = [];
    for (const c of connections.filter((item) => item.to === nodeId)) {
        const fromNode = nodesMap.get(c.from);
        const content = fromNode?.content;
        if (typeof content !== 'string' || !content.trim()) continue;
        if (fromNode?.type === 'input-image') {
            if (isLikelyVideoDisplayUrl(content)) continue;
            urls.push(content);
            continue;
        }
        if (fromNode?.type === 'preview' && fromNode.previewType === 'image') {
            urls.push(content);
            continue;
        }
        if (
            fromNode?.type === 'gen-image' ||
            fromNode?.type === 'fal-rembg' ||
            fromNode?.type === 'topaz-upscale' ||
            fromNode?.type === 'jimeng-super-resolution' ||
            fromNode?.type === 'virtual-try-on'
        ) {
            urls.push(content);
        }
    }
    return urls;
}

const DEFAULT_MULTI_ANGLE: MultiAngleConfig = {
    rotation: JIMENG_DEFAULT_POSE.yaw,
    tilt: JIMENG_DEFAULT_POSE.pitch,
    scale: 1,
    isActive: false,
    viewMode: 'subject',
    angleProtocol: 'wavespeed-v1',
};

interface VirtualTryOnNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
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

export const VirtualTryOnNodeInline: React.FC<VirtualTryOnNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    setConnections,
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
    const showGeneratingOverlay = isGenerating || progressFadeOut;

    const [error, setError] = useState<string | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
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
    const personFileRef = useRef<HTMLInputElement | null>(null);
    const garmentFileRef = useRef<HTMLInputElement | null>(null);
    const resultReplaceFileRef = useRef<HTMLInputElement | null>(null);
    const pendingGarmentSlotRef = useRef(0);
    const [isAnglePanelOpen, setIsAnglePanelOpen] = useState(false);
    const [isCropSelectMode, setIsCropSelectMode] = useState(false);

    useEffect(() => {
        nodeSettingsRef.current = node.settings;
    }, [node.settings]);

    useEffect(() => {
        if (isGenerating) setNodeGeneratingVisual(node.id, true);
    }, [isGenerating, node.id]);

    useEffect(() => {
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

    const uploadedPersonUrl = String(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnPersonImageUrl || '',
    ).trim();
    const uploadedGarmentUrls = normalizeVirtualTryOnGarmentUrls(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnGarmentImageUrls,
        BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS,
    );
    const legacyProductUrl = String(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnProductImageUrl || '',
    ).trim();
    const currentMode = normalizeVirtualTryOnMode(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnMode,
    );
    const isFiboEdit = isFiboEditVirtualTryOnMode(currentMode);
    const isProductHolding = isProductHoldingVirtualTryOnMode(currentMode);
    const currentModel = resolveVirtualTryOnFalModelId(
        String((node.settings as Record<string, unknown> | undefined)?.model || ''),
    );
    const isBriaModel = isBriaVirtualTryOnFalModel(currentModel);
    const showMultiRefSlots = isFiboEdit || isProductHolding || isBriaModel;
    const showTryOnModelRow = currentMode === 'try-on';
    const numImages = clampVirtualTryOnNumImages(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnNumImages,
    );
    const aspectRatio = String(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnAspectRatio || 'Auto',
    );
    const seed = clampBriaVirtualTryOnSeed(
        (node.settings as Record<string, unknown> | undefined)?.virtualTryOnSeed,
    );

    const connectedImages = useMemo(
        () => collectConnectedImageUrls(node.id, connections, nodes),
        [node.id, connections, nodes],
    );

    const personUrl = uploadedPersonUrl || connectedImages[0] || '';
    const remainingConnected = connectedImages.filter((url) => url !== personUrl);
    const garmentUrls = useMemo(() => {
        const uploaded = uploadedGarmentUrls.length
            ? uploadedGarmentUrls
            : legacyProductUrl
              ? [legacyProductUrl]
              : [];
        const merged = [...uploaded];
        for (const url of remainingConnected) {
            if (merged.includes(url)) continue;
            merged.push(url);
            if (merged.length >= BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS) break;
        }
        return merged.slice(0, showMultiRefSlots ? BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS : 1);
    }, [legacyProductUrl, remainingConnected, showMultiRefSlots, uploadedGarmentUrls]);
    const productUrl = garmentUrls[0] || '';
    const refUrls = [personUrl, ...garmentUrls].filter(Boolean);

    const hasPerson = Boolean(personUrl);
    const hasProduct = Boolean(productUrl);
    const canStart = !isGenerating && (isFiboEdit ? refUrls.length >= 1 : hasPerson && hasProduct);

    const resultContentRaw = typeof node.content === 'string' ? node.content.trim() : '';
    const [resultDisplayUrl, setResultDisplayUrl] = useState<string | null>(null);
    const isSelected = selectedNodeId === node.id;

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

    const rootRef = useRef<HTMLDivElement | null>(null);
    const settingsHostRef = useRef<HTMLDivElement | null>(null);
    const settingsCardRef = useRef<HTMLDivElement | null>(null);
    const settingsOpenRef = useRef(false);
    settingsOpenRef.current = settingsOpen;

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

    const patchSetting = (patch: Record<string, unknown>) => {
        updateNode(node.id, {
            settings: {
                ...(nodeSettingsRef.current || {}),
                ...patch,
            },
        });
    };

    const canvasZoomMediaOpacity = getCanvasZoomBandOpacity(canvasZoom);
    const {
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

    const multiAngleConfig = useMemo(
        () =>
            normalizeWaveSpeedMultiAngleConfig(
                ((node.settings as Record<string, unknown> | undefined)?.multiAngle as MultiAngleConfig | undefined) ||
                    DEFAULT_MULTI_ANGLE,
            ),
        [node.settings],
    );
    const isHighlighted = Boolean((node.settings as Record<string, unknown> | undefined)?.highlighted);

    const closeSiblingResultTools = useCallback((except?: 'angle' | 'crop') => {
        if (except !== 'angle') setIsAnglePanelOpen(false);
        if (except !== 'crop') setIsCropSelectMode(false);
    }, []);

    const handleToggleAnglePanel = useCallback(() => {
        setIsAnglePanelOpen((open) => {
            const next = !open;
            if (next) {
                closeSiblingResultTools('angle');
                closeSettingsPanel();
            }
            return next;
        });
    }, [closeSettingsPanel, closeSiblingResultTools]);

    const handleToggleCropSelect = useCallback(() => {
        setIsCropSelectMode((open) => {
            const next = !open;
            if (next) {
                closeSiblingResultTools('crop');
                closeSettingsPanel();
            }
            return next;
        });
    }, [closeSettingsPanel, closeSiblingResultTools]);

    const createDownstreamGenImageForAngle = useCallback(
        (config: MultiAngleConfig) => {
            if (!setConnections) return;
            const newId = generateId();
            const connId = generateId();
            const outbound = connections.filter(
                (c) => c.from === node.id && (!c.inputType || c.inputType === 'default'),
            ).length;
            const nx = node.x + node.width + 80;
            const ny = node.y + outbound * 48;
            setNodes((prev) => {
                const child = createNode(newId, 'gen-image', nx, ny, undefined, undefined, prev);
                return [
                    ...prev,
                    {
                        ...child,
                        settings: withIsolatedToolDispatchSettings(child.settings, {
                            multiAngle: { ...config, isActive: true },
                        }),
                    },
                ];
            });
            setConnections((prev) => [...prev, { id: connId, from: node.id, to: newId }]);
            requestCompactGenPromptAutoOpen(newId);
            setSelectedNodeId?.(newId);
        },
        [connections, generateId, node.id, node.width, node.x, node.y, setConnections, setNodes, setSelectedNodeId],
    );

    const handleMultiAngleConfirm = useCallback(
        (config: MultiAngleConfig) => {
            const retained = { ...config, isActive: false };
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    multiAngle: retained,
                },
            });
            window.dispatchEvent(
                new CustomEvent('multiAngleUpdated', {
                    detail: { nodeId: node.id, config: retained },
                }),
            );
            setIsAnglePanelOpen(false);
            queueMicrotask(() => createDownstreamGenImageForAngle({ ...config, isActive: true }));
        },
        [createDownstreamGenImageForAngle, node.id, updateNode],
    );

    const handleConfirmDownstreamInpaintCrop = useCallback(() => {
        if (!setConnections) return;
        const sel = (node.settings as Record<string, unknown> | undefined)?.cropSelection as CropSelection | undefined;
        if (!sel || sel.width < 8 || sel.height < 8) return;
        const newId = generateId();
        const connId = generateId();
        const cropSettings: Record<string, unknown> = {
            cropX: Math.round(sel.x),
            cropY: Math.round(sel.y),
            cropWidth: Math.round(sel.width),
            cropHeight: Math.round(sel.height),
        };
        setNodes((prev) => [...prev, createNode(newId, 'inpaint-crop', node.x + node.width + 80, node.y, undefined, cropSettings, prev)]);
        setConnections((prev) => [...prev, { id: connId, from: node.id, to: newId }]);
        setSelectedNodeId?.(newId);
        setIsCropSelectMode(false);
    }, [generateId, node.id, node.settings, node.width, node.x, node.y, setConnections, setNodes, setSelectedNodeId]);

    const ensureLinkedChild = useCallback(
        (type: 'topaz-upscale' | 'fal-rembg', nodeName: string, defaults: Record<string, unknown>) => {
            if (!setConnections) return;
            const isDefaultEdge = (c: Connection) => !c.inputType || c.inputType === 'default';
            const existing = connections.find(
                (c) => c.from === node.id && isDefaultEdge(c) && nodes.find((n) => n.id === c.to)?.type === type,
            );
            if (existing) {
                const target = nodes.find((n) => n.id === existing.to);
                const hasResult = Boolean(String(target?.content || '').trim());
                updateNode(existing.to, {
                    nodeName,
                    settings: {
                        ...((target?.settings || {}) as Record<string, unknown>),
                        ...defaults,
                    },
                    ...(hasResult ? {} : { width: 250, height: 250 }),
                });
                setSelectedNodeIds?.(new Set([existing.to]));
                setSelectedNodeId?.(existing.to);
                return;
            }
            const id = generateId();
            const child = createNode(id, type, node.x + (node.width || 300) + 88, node.y, nodeName, defaults, nodes);
            child.width = 250;
            child.height = 250;
            setNodes((prev) => [...prev, child]);
            setConnections((prev) => [...prev, { id: generateId(), from: node.id, to: id }]);
            setSelectedNodeIds?.(new Set([id]));
            setSelectedNodeId?.(id);
        },
        [connections, generateId, node.id, node.width, node.x, node.y, nodes, setConnections, setNodes, setSelectedNodeId, setSelectedNodeIds, updateNode],
    );

    const ensureHdUpscaleLinked = useCallback(() => {
        ensureLinkedChild('topaz-upscale', '图片增强', {
            superResMode: 'image',
            topazProvider: 'Topazlabs',
            topazModel: 'Standard V2',
            topazFactor: 2,
            topazFormat: 'jpeg',
        });
    }, [ensureLinkedChild]);

    const ensureRembgLinked = useCallback(() => {
        ensureLinkedChild('fal-rembg', '去除背景', {
            rembgProvider: 'fal',
            rembgCropToBbox: false,
        });
    }, [ensureLinkedChild]);

    const handleToggleHighlight = useCallback(() => {
        patchSetting({ highlighted: !isHighlighted });
    }, [isHighlighted]);

    const handleReplaceResult = useCallback(() => {
        resultReplaceFileRef.current?.click();
    }, []);

    const handleReplaceResultFile = async (file: File | undefined) => {
        if (!file || !file.type.startsWith('image/')) return;
        try {
            const dataUrl = await readImageFileAsDataUrl(file);
            updateNode(node.id, { content: dataUrl });
            setResultDisplayUrl(dataUrl);
            setError(null);
        } catch (e) {
            setError((e as Error).message || '图片读取失败');
        }
    };

    const handlePickImage = async (slot: 'person' | number, file: File | undefined) => {
        if (!file || !file.type.startsWith('image/')) return;
        try {
            const dataUrl = await readImageFileAsDataUrl(file);
            if (slot === 'person') {
                patchSetting({ virtualTryOnPersonImageUrl: dataUrl });
            } else {
                const next = [...garmentUrls];
                next[slot] = dataUrl;
                const normalized = normalizeVirtualTryOnGarmentUrls(next, BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS);
                patchSetting({
                    virtualTryOnGarmentImageUrls: normalized,
                    virtualTryOnProductImageUrl: normalized[0] || '',
                });
            }
            setError(null);
        } catch (e) {
            setError((e as Error).message || '图片读取失败');
        }
    };

    const resolveRequestImageUrl = async (raw: string): Promise<string> => {
        const { resolveConnectedInputOriginalUrlAsync } = await import('../../utils/globalOssMaterial');
        let requestImageUrl = await resolveConnectedInputOriginalUrlAsync(node.id, raw, connections, nodes, {
            mediaType: 'image',
        });
        if (!requestImageUrl) throw new Error('无法读取输入原图');

        const useOssForApi =
            Boolean((nodeSettingsRef.current as Record<string, unknown> | undefined)?.genUseAliyunOss) ||
            isGlobalOssUploadEnabled();
        if (useOssForApi) {
            const { resolveGenReferenceUrlsForApi } = await import('../../utils/agentAliyunOssMedia');
            [requestImageUrl] = await resolveGenReferenceUrlsForApi([requestImageUrl], {
                useOss: true,
                metaByIndex: [{ type: 'image' }],
            });
        } else if (!requestImageUrl.startsWith('data:image/') && !isRemoteHttpUrl(requestImageUrl)) {
            if (requestImageUrl.startsWith('blob:') || isTauriAssetProtocolUrl(requestImageUrl)) {
                requestImageUrl = await blobUrlToDataUrl(requestImageUrl);
            }
        }
        return requestImageUrl;
    };

    const handleGenerate = useCallback(async () => {
        if (isFiboEdit ? refUrls.length === 0 : !personUrl || garmentUrls.length === 0) {
            setError(
                isFiboEdit
                    ? '请先提供至少 1 张参考图'
                    : isProductHolding
                      ? '请先提供人物图和至少 1 张产品图'
                      : isBriaModel
                        ? '请先提供人物图和至少 1 张服装图'
                        : '请先提供人物图和服装图',
            );
            return;
        }
        const apiKey = String(globalApiKey || '').trim();
        if (!apiKey) {
            setError('请先在 API 设置中填写 Fal 渠道 Key');
            return;
        }

        setError(null);
        setProgressFadeOut(false);
        setIsGenerating(true);
        updateNode(node.id, { isGenerating: true, errorMsg: '' });

        const startedAt = Date.now();
        const historyId = setHistory ? generateId() : '';
        const promptLabel =
            node.prompt?.trim() ||
            (isFiboEdit ? '多图编辑' : isProductHolding ? '手持产品' : '虚拟试穿');
        const modelName = `Fal / ${resolveVirtualTryOnFalModelName(currentModel, currentMode)}`;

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
            const sourceUrls = isFiboEdit ? refUrls : [personUrl, ...garmentUrls];
            const [requestPersonUrl, ...requestGarmentUrls] = await Promise.all(
                sourceUrls.map((url) => resolveRequestImageUrl(url)),
            );

            const resultUrls = await runFalVirtualTryOn({
                falPrefix: getFalPrefix(
                    normalizeBaseUrl(localStorage.getItem(FAL_GLOBAL_BASE_URL_KEY) || DEFAULT_FAL_BASE_URL),
                ),
                apiKey,
                modelId: currentModel,
                mode: currentMode,
                personImageUrl: requestPersonUrl,
                garmentImageUrls: requestGarmentUrls,
                numImages,
                instruction: node.prompt,
                aspectRatio,
                seed,
                onProgress: (p) => {
                    if (setHistory && historyId) {
                        setHistory((prev) => prev.map((h) => (h.id === historyId ? { ...h, progress: p } : h)));
                    }
                },
            });

            const resultUrl = resultUrls[0];
            const taskRefId = historyId || `tryon_${generateId()}`;
            const ossPack = await tryResolveGenResultForGlobalOss(resultUrls, taskRefId, false);
            let resultAssetId = `tryon_${generateId()}`;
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
                    applyResultMediaFit(dims.w, dims.h);
                } else if (dims) {
                    applyResultMediaFit(dims.w, dims.h);
                }
            } catch {
                /* keep frame */
            }

            const generatedImages = resultUrls.map((url, index) => ({
                id: `${taskRefId}_${index}`,
                thumbUrl: ossPack?.displayUrls[index] || url,
                fullUrl: ossPack?.remoteUrls[index] || url,
                createdAt: Date.now(),
            }));

            updateNode(node.id, {
                content: displayUrl,
                _contentAssetId: ossPack ? undefined : resultAssetId,
                isGenerating: false,
                errorMsg: '',
                settings: {
                    ...(node.settings || {}),
                    model: currentModel,
                    virtualTryOnMode: currentMode,
                    virtualTryOnNumImages: numImages,
                    virtualTryOnGarmentImageUrls: garmentUrls,
                    virtualTryOnAspectRatio: aspectRatio,
                    virtualTryOnSeed: seed,
                    virtualTryOnModelName: modelName,
                    previewType: 'image',
                    ...(ossPack?.ossSettings || {}),
                    generatedImages,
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
            const err =
                (e as Error).message ||
                (isFiboEdit ? '多图编辑失败' : isProductHolding ? '手持产品失败' : '虚拟试穿失败');
            setError(err);
            updateNode(node.id, { isGenerating: false, errorMsg: err });
            if (setHistory && historyId) {
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === historyId
                            ? { ...h, status: 'failed', progress: 100, errorMsg: err }
                            : h,
                    ),
                );
            }
        } finally {
            setIsGenerating(false);
        }
    }, [
        applyResultMediaFit,
        aspectRatio,
        connections,
        currentMode,
        currentModel,
        garmentUrls,
        generateId,
        globalApiKey,
        isBriaModel,
        isFiboEdit,
        isProductHolding,
        node,
        nodes,
        numImages,
        personUrl,
        refUrls,
        seed,
        setHistory,
        updateNode,
    ]);
    useAgentRunRequest(node, canStart, '请先连接人物图和服装/商品图（或多图编辑的参考图）', handleGenerate, updateNode);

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

    const segmentActive = isDark
        ? 'bg-white text-black border-white'
        : 'bg-zinc-900 text-white border-zinc-900';
    const segmentIdle = isDark
        ? 'border-white/20 text-white/90 hover:bg-white/5'
        : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50';

    const openGarmentPicker = (index: number) => {
        pendingGarmentSlotRef.current = index;
        garmentFileRef.current?.click();
    };

    const renderSlot = (
        slot: 'person' | number,
        url: string,
        title: string,
        emptyHint: string,
    ) => {
        const filled = Boolean(url);
        return (
            <button
                type="button"
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (slot === 'person') personFileRef.current?.click();
                    else openGarmentPicker(slot);
                }}
                className={`rounded-xl border p-2.5 min-h-[96px] flex flex-col text-left transition-colors ${
                    filled
                        ? isDark
                            ? 'border-white/25 bg-white/[0.04] hover:bg-white/[0.07]'
                            : 'border-zinc-300 bg-zinc-50 hover:bg-zinc-100'
                        : isDark
                          ? 'border-dashed border-white/20 bg-black/20 hover:bg-white/[0.04]'
                          : 'border-dashed border-zinc-300 bg-zinc-50/80 hover:bg-zinc-100'
                }`}
            >
                <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                    {title}
                </div>
                {filled ? (
                    <img src={url} alt={title} className="w-full h-14 object-cover rounded-lg pointer-events-none" draggable={false} />
                ) : (
                    <div
                        className={`flex-1 flex flex-col items-center justify-center gap-1 text-[11px] text-center px-1 ${
                            isDark ? 'text-white/40' : 'text-zinc-400'
                        }`}
                    >
                        {slot === 'person' ? <ImageIcon size={18} className="opacity-70" /> : <Shirt size={18} className="opacity-70" />}
                        <span>{emptyHint}</span>
                    </div>
                )}
            </button>
        );
    };

    const renderOssToggle = (): JSX.Element | null => {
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
                        patchSetting({ genUseAliyunOss: next });
                    }}
                    className="h-3 w-3 cursor-pointer"
                />
                <span className="whitespace-nowrap" title={tUi(ossLabel)}>
                    {tUi(ossLabel)}
                </span>
            </label>
        );
    };

    return (
        <div ref={rootRef} className="relative w-full h-full overflow-visible">
            <input
                ref={personFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handlePickImage('person', file);
                }}
            />
            <input
                ref={garmentFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handlePickImage(pendingGarmentSlotRef.current, file);
                }}
            />
            <input
                ref={resultReplaceFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleReplaceResultFile(file);
                }}
            />

            {isSelected && resultDisplayUrl ? (
                <ImageResultTopToolbar
                    node={node}
                    isSelected={isSelected}
                    isDark={isDark}
                    canvasZoomMediaOpacity={canvasZoomMediaOpacity}
                    isAnglePanelOpen={isAnglePanelOpen}
                    onToggleAngle={handleToggleAnglePanel}
                    isCropSelectMode={isCropSelectMode}
                    onToggleCrop={handleToggleCropSelect}
                    onEditImage={() => openSmartEditFromNode(node)}
                    onHdUpscale={ensureHdUpscaleLinked}
                    onReplace={handleReplaceResult}
                    onDownload={handleDownload}
                    onFullscreen={handleFullscreen}
                    onSmartEdit={() => openSmartEditFromNode(node)}
                    onRembg={ensureRembgLinked}
                    isHighlighted={isHighlighted}
                    onToggleHighlight={handleToggleHighlight}
                />
            ) : null}

            {isAnglePanelOpen && resultDisplayUrl ? (
                <div
                    data-multi-angle-panel
                    className="nodrag nowheel pointer-events-auto absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
                    onClick={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <MultiAngleControllerLazy
                        config={multiAngleConfig}
                        onConfigChange={(config) => patchSetting({ multiAngle: config })}
                        onConfirm={handleMultiAngleConfirm}
                        isDark={isDark}
                        isVisible={isSelected}
                        isOpen={isAnglePanelOpen}
                        onClose={() => setIsAnglePanelOpen(false)}
                        previewImageUrl={resultDisplayUrl}
                    />
                </div>
            ) : null}

            {isCropSelectMode && resultDisplayUrl ? (
                <CropSelectFullscreenEditorLazy
                    imageUrl={resultDisplayUrl}
                    imageName={node.nodeName || '商品合图'}
                    selection={((node.settings as Record<string, unknown> | undefined)?.cropSelection as CropSelection) ?? null}
                    onSelectionChange={(sel) => patchSetting({ cropSelection: sel })}
                    onClose={() => {
                        const nextSettings = { ...(nodeSettingsRef.current || {}) } as Record<string, unknown>;
                        delete nextSettings.cropSelection;
                        updateNode(node.id, { settings: nextSettings });
                        setIsCropSelectMode(false);
                    }}
                    onConfirmDownstreamInpaintCrop={handleConfirmDownstreamInpaintCrop}
                    isDark={isDark}
                />
            ) : null}

            <div
                data-virtual-try-on-preview
                className={`relative w-full h-full rounded-2xl overflow-hidden border cursor-pointer ${getViewportMediaShellClass(isDark)}`}
                onPointerDown={handlePreviewPointerDown}
            >
                {resultDisplayUrl ? (
                    <div className="flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden">
                        <img
                            src={resultDisplayUrl}
                            alt={tUi("商品合图结果")}
                            className="max-h-full max-w-full object-contain"
                            draggable={false}
                        />
                    </div>
                ) : (
                    <div
                        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-xs ${
                            isDark ? 'text-white/55' : 'text-zinc-500'
                        }`}
                    >
                        <Shirt size={22} className="opacity-70" />
                        <span>
                            {isFiboEdit
                                ? tUi("配置参数生成多图编辑图片")
                                : isProductHolding
                                  ? tUi("配置参数生成手持产品图片")
                                  : tUi("配置参数生成虚拟试穿图片")}
                        </span>
                    </div>
                )}

                {showGeneratingOverlay && enableGenerationNodeAnimation && (
                    <div
                        data-compact-gen-progress-layer
                        className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none transition-opacity duration-400 ease-out ${
                            progressFadeOut && !isGenerating ? 'opacity-0' : 'opacity-100'
                        }`}
                        onTransitionEnd={(e) => {
                            if (e.propertyName !== 'opacity') return;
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

                {node.errorMsg || error ? (
                    <div className="absolute bottom-2 left-2 right-2 z-20 rounded-lg bg-black/55 px-2 py-1 text-[11px] text-red-300">
                        {node.errorMsg || error}
                    </div>
                ) : null}
            </div>

            <div
                ref={settingsHostRef}
                data-gen-prompt-panel="true"
                className={settingsOpen ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
                style={{
                    width: `min(${TRY_ON_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    maxWidth: `min(${TRY_ON_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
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
                        isDark ? 'border-white/15 bg-[#1f1f1f] text-white' : 'border-zinc-200 bg-white text-zinc-900'
                    }`}
                    style={{ transition: 'none', width: '100%' }}
                >
                    <div className="mb-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                                {VIRTUAL_TRY_ON_MODE_OPTIONS.map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        title={tUi(m.title)}
                                        onClick={() => patchSetting({ virtualTryOnMode: m.id })}
                                        className={`inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors ${
                                            currentMode === m.id ? segmentActive : segmentIdle
                                        }`}
                                    >
                                        {tUi(m.label)}
                                    </button>
                                ))}
                            </div>
                            <p className={`mt-1.5 text-[11px] leading-relaxed ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                                {isFiboEdit
                                    ? tUi("用 1–4 张参考图，按自然语言做组合编辑")
                                    : isProductHolding
                                      ? tUi("把 1–3 件产品放到人物手里或身上")
                                      : isBriaModel
                                        ? tUi("把 1–3 件服装或配饰，试穿到人物图上")
                                        : tUi("把服装图，试穿到人物图上")}
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        {renderSlot(
                            'person',
                            personUrl,
                            isFiboEdit ? '① 参考图 1' : '① 人物图',
                            '从左侧连入或点击上传',
                        )}
                        {renderSlot(
                            0,
                            garmentUrls[0] || '',
                            isFiboEdit
                                ? '② 参考图 2'
                                : isProductHolding
                                  ? '② 产品 1'
                                  : isBriaModel
                                    ? '② 服装 1'
                                    : '② 服装图',
                            isFiboEdit ? '可选，点击上传或从左侧连入' : '点击上传或从左侧连入',
                        )}
                    </div>
                    {showMultiRefSlots ? (
                        <div className="mt-2 grid grid-cols-2 gap-2">
                            {renderSlot(
                                1,
                                garmentUrls[1] || '',
                                isFiboEdit ? '③ 参考图 3' : isProductHolding ? '③ 产品 2' : '③ 服装 2',
                                '可选，点击上传',
                            )}
                            {renderSlot(
                                2,
                                garmentUrls[2] || '',
                                isFiboEdit ? '④ 参考图 4' : isProductHolding ? '④ 产品 3' : '④ 服装 3',
                                '可选，点击上传',
                            )}
                        </div>
                    ) : null}

                    <textarea
                        data-scrollable="true"
                        value={node.prompt || ''}
                        onChange={(e) => updateNode(node.id, { prompt: e.target.value })}
                        placeholder={
                            isFiboEdit
                                ? tUi("编辑说明，例如：把图2的外套换到图1人物上，背景换成图3")
                                : isProductHolding
                                  ? tUi("可选说明，例如：右手拿着罐子，logo 朝向镜头")
                                  : isBriaModel
                                    ? tUi("可选说明，例如：外套叠穿在白 T 上，裤子替换牛仔裤，鞋子保持不变")
                                    : tUi("可选说明")
                        }
                        className={`mt-2.5 w-full h-14 text-[10px] p-2.5 rounded-xl border outline-none resize-none overflow-y-auto rh-scroll-minimal custom-scrollbar placeholder:text-[9px] ${
                            isDark
                                ? 'bg-black/20 border-white/15 text-white placeholder:text-white/20'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    />

                    {showTryOnModelRow ? (
                        <div className="mt-2.5 flex items-center gap-1.5">
                            <div className="flex gap-1 shrink-0">
                                {VIRTUAL_TRY_ON_FAL_MODEL_OPTIONS.map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        title={m.title}
                                        onClick={() => patchSetting({ model: m.id })}
                                        className={`h-7 px-2.5 rounded-md text-[11px] border transition-colors ${
                                            currentModel === m.id ? segmentActive : segmentIdle
                                        }`}
                                    >
                                        {tUi(m.label)}
                                    </button>
                                ))}
                            </div>
                            {!isBriaModel ? (
                                <>
                                    <div className={`w-px h-4 shrink-0 ${isDark ? 'bg-white/15' : 'bg-zinc-200'}`} aria-hidden />
                                    <div className="flex flex-1 gap-1 min-w-0">
                                        {VIRTUAL_TRY_ON_FAL_NUM_IMAGE_OPTIONS.map((n) => (
                                            <button
                                                key={n}
                                                type="button"
                                                onClick={() => patchSetting({ virtualTryOnNumImages: n })}
                                                className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                                    numImages === n ? segmentActive : segmentIdle
                                                }`}
                                                title={tUi("生成 {0} 张", n)}
                                            >
                                                {n}{tUi("张")}</button>
                                        ))}
                                    </div>
                                </>
                            ) : null}
                        </div>
                    ) : null}

                    {isFiboEdit || isProductHolding || isBriaModel ? (
                        <>
                            <button
                                type="button"
                                onClick={() => setAdvancedOpen((v) => !v)}
                                className={`mt-2.5 w-full flex items-center justify-between h-8 px-2 rounded-lg text-[11px] ${
                                    isDark
                                        ? 'text-white/50 hover:bg-white/5 hover:text-white/70'
                                        : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-700'
                                }`}
                            >
                                <span>{tUi("更多设置")}</span>
                                <ChevronDown
                                    size={14}
                                    className={`transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
                                />
                            </button>
                            {advancedOpen ? (
                                <div
                                    className={`mt-1 space-y-2 rounded-xl border border-dashed p-2.5 ${
                                        isDark ? 'border-white/15' : 'border-zinc-200'
                                    }`}
                                >
                                    <div>
                                        <div className={`mb-1.5 text-[11px] ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                                            {tUi("比例（默认跟随")}{isFiboEdit ? tUi("第一张参考图") : tUi("人物图")}）
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                            {BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS.map((ratio) => (
                                                <button
                                                    key={ratio}
                                                    type="button"
                                                    onClick={() => patchSetting({ virtualTryOnAspectRatio: ratio })}
                                                    className={`h-7 px-2 rounded-md text-[11px] border transition-colors ${
                                                        aspectRatio === ratio ? segmentActive : segmentIdle
                                                    }`}
                                                >
                                                    {ratio}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <label className={`flex items-center gap-2 text-[11px] ${isDark ? 'text-white/70' : 'text-zinc-600'}`}>
                                        <span className="shrink-0 w-10">Seed</span>
                                        <input
                                            type="number"
                                            min={0}
                                            value={seed}
                                            onChange={(e) =>
                                                patchSetting({
                                                    virtualTryOnSeed: clampBriaVirtualTryOnSeed(e.target.value),
                                                })
                                            }
                                            className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                                isDark
                                                    ? 'bg-black/20 border-white/15 text-white'
                                                    : 'bg-white border-zinc-200 text-zinc-900'
                                            }`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </label>
                                </div>
                            ) : null}
                        </>
                    ) : null}

                    {node.errorMsg || error ? (
                        <div className="mt-2 text-[11px] text-red-400">{node.errorMsg || error}</div>
                    ) : null}

                    <div className="mt-3 flex items-center justify-end gap-2">
                        {renderOssToggle()}
                        <button
                            type="button"
                            disabled={!canStart}
                            title={
                                isFiboEdit
                                    ? tUi("开始多图编辑")
                                    : isProductHolding
                                      ? tUi("开始手持产品")
                                      : tUi("开始虚拟试穿")
                            }
                            aria-label={
                                isFiboEdit
                                    ? tUi("开始多图编辑")
                                    : isProductHolding
                                      ? tUi("开始手持产品")
                                      : tUi("开始虚拟试穿")
                            }
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleGenerate();
                            }}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity active:scale-95 ${
                                !canStart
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
