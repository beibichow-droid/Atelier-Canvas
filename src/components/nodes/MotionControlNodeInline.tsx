import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Video, Loader2, ArrowUp, ChevronDown } from 'lucide-react';
import type { CanvasNode, KlingSubject, Connection } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { KlingVideoUploadPanel } from '../UI/KlingVideoUploadPanel';
import { createNode } from '../../utils/nodeFactory';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    getMediaHostingProvider,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { isLikelyVideoDisplayUrl } from '../../utils/globalOssMaterial';
import { notifyPreviewEventForLease } from '../../app/generation/generationCanvasEffects';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import {
    KLING_MOTION_FAL_MODEL_IDS,
    KLING_MOTION_OFFICIAL_MODEL_IDS,
    counterpartKlingMotionControlModel,
    resolveKlingMotionControlChannel,
} from '../../utils/klingVideoFal';
import { formatChannelModelLabel } from '../../utils/genModelChannel';
import {
    collectKlingMotionConnectedMedia,
    isKlingMotionPlayableVideoUrl,
} from '../../hooks/useGeneration/klingMotionControlRequestAdapter';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const MOTION_SETTINGS_PANEL_WIDTH_PX = 440;

interface MotionControlNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    view: { x: number; y: number; zoom: number };
    isDark: boolean;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    generate: (node: CanvasNode) => void;
    generateId: () => string;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    apiConfigs: ApiConfig[];
    apiStatus: Record<string, string>;
    globalApiKey: string;
    klingSubjectLibrary: KlingSubject[];
    setKlingSubjectsOpen: React.Dispatch<React.SetStateAction<boolean>>;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    enableGenerationNodeAnimation?: boolean;
    documentSession?: GenerationDocumentSession;
}

export const MotionControlNodeInline: React.FC<MotionControlNodeInlineProps> = ({
    node,
    nodes,
    connections,
    view,
    isDark,
    updateNode,
    generate,
    generateId,
    setNodes,
    setConnections,
    apiConfigs,
    globalApiKey,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    onGenPromptPanelUiChange,
    enableGenerationNodeAnimation = true,
    documentSession,
}) => {
    useUiLanguage();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const settingsHostRef = useRef<HTMLDivElement | null>(null);
    const settingsCardRef = useRef<HTMLDivElement | null>(null);
    const settingsOpenRef = useRef(false);
    const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
    const panelPosRef = useRef<{ top: number; left: number } | null>(null);
    const portalRootRef = useRef<HTMLDivElement | null>(null);
    const progressFillRef = useRef<HTMLDivElement | null>(null);
    const progressThinBarRef = useRef<HTMLDivElement | null>(null);
    const wasGeneratingRef = useRef(Boolean(node.isGenerating));

    const [settingsOpen, setSettingsOpen] = useState(false);
    const [canvasZoom, setCanvasZoom] = useState(() => getLatestCanvasView().zoom || 1);
    const [progressFadeOut, setProgressFadeOut] = useState(false);
    const [showVideoUploadPanel, setShowVideoUploadPanel] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);

    const isGenerating = Boolean(node.isGenerating);
    const showGeneratingOverlay = isGenerating || progressFadeOut;

    useEffect(() => {
        if (wasGeneratingRef.current && !isGenerating) {
            setProgressFadeOut(true);
        }
        wasGeneratingRef.current = isGenerating;
    }, [isGenerating]);

    settingsOpenRef.current = settingsOpen;

    const currentModel = (node.settings?.model as string) || 'kling-video-v2-6';
    const currentModelConfig = apiConfigs.find((m) => m.id === currentModel);
    const motionChannel = resolveKlingMotionControlChannel(currentModel);

    const baseUrl = currentModelConfig?.url || 'https://ai.comfly.org';
    const apiKey = currentModelConfig?.key || globalApiKey;

    const availableModels = useMemo(() => {
        const ids = motionChannel === 'fal' ? KLING_MOTION_FAL_MODEL_IDS : KLING_MOTION_OFFICIAL_MODEL_IDS;
        return ids.map((id) => apiConfigs.find((m) => m.id === id) || { id, provider: id, type: 'Video' as const });
    }, [apiConfigs, motionChannel]);
    const qualityModes = motionChannel === 'fal'
        ? ([{ value: 'std' as const, label: 'STD' }, { value: 'pro' as const, label: 'PRO' }] as const)
        : ([{ value: 'std' as const, label: 'STD' }, { value: 'pro' as const, label: 'PRO' }, { value: '4k' as const, label: '4K' }] as const);

    const klingImages = (node.settings?.klingImages as Array<{ url: string; file: File }>) || [];
    const klingVideoUrl = (node.settings?.klingVideoUrl as string) || '';
    const klingVideoKeepSound = (node.settings?.klingVideoKeepSound as 'yes' | 'no') || 'yes';

    const mode = (node.settings?.klingMotionControlMode as 'std' | 'pro' | '4k') || 'std';
    const characterOrientation =
        (node.settings?.klingMotionControlCharacterOrientation as 'image' | 'video') || 'image';
    const watermarkEnabled = (node.settings?.klingMotionControlWatermarkEnabled as boolean) ?? false;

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

    const connectedMedia = useMemo(
        () => collectKlingMotionConnectedMedia(nodes, connections, node.id),
        [nodes, connections, node.id],
    );
    const effectiveImageUrl = connectedMedia.imageUrl || klingImages[0]?.url;
    const effectiveVideoUrl = klingVideoUrl || connectedMedia.videoUrl;
    const videoPreviewUrl = klingVideoUrl || connectedMedia.videoPreviewUrl || effectiveVideoUrl;
    const hasReferenceImage = !!effectiveImageUrl;
    const hasReferenceVideo = !!(videoPreviewUrl || effectiveVideoUrl);

    const resultContentRaw = typeof node.content === 'string' ? node.content.trim() : '';
    const resultIsVideo = resultContentRaw
        ? isLikelyVideoDisplayUrl(resultContentRaw) || isKlingMotionPlayableVideoUrl(resultContentRaw)
        : false;

    const isSelected = selectedNodeId === node.id;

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
        setShowVideoUploadPanel(false);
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
        return subscribeCanvasView((v) => {
            setCanvasZoom(v.zoom || 1);
        });
    }, []);

    useEffect(() => {
        if (!settingsOpen) return;
        const onDown = (e: MouseEvent) => {
            const t = e.target as Node | null;
            if (!t) return;
            if (rootRef.current?.contains(t)) return;
            if (settingsHostRef.current?.contains(t)) return;
            if (portalRootRef.current?.contains(t)) return;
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

    const handlePickModel = (modelId: string) => {
        updateNode(node.id, {
            settings: {
                ...(node.settings || {}),
                model: modelId,
            },
        });
    };

    const handlePickChannel = (channel: 'platform' | 'fal') => {
        if (channel === motionChannel) return;
        const nextModel = counterpartKlingMotionControlModel(currentModel, channel);
        const nextSettings: Record<string, unknown> = {
            ...(node.settings || {}),
            model: nextModel,
        };
        if (channel === 'fal' && mode === '4k') {
            nextSettings.klingMotionControlMode = 'pro';
        }
        updateNode(node.id, { settings: nextSettings });
    };

    const computePanelPos = () => {
        const rect = rootRef.current?.getBoundingClientRect();
        if (!rect) return null;
        return { top: rect.top, left: rect.right + 12 };
    };

    const openVideoPanel = () => {
        const pos = computePanelPos();
        if (pos) setPanelPos(pos);
        setShowVideoUploadPanel(true);
    };

    const renderPanelPortal = (content: React.ReactNode) => {
        if (!panelPos) return null;
        return createPortal(
            <div
                ref={portalRootRef}
                style={{
                    position: 'fixed',
                    top: panelPos.top,
                    left: panelPos.left,
                    zIndex: 1002,
                    transformOrigin: 'top left',
                    transform: `scale(${view.zoom})`,
                    width: 480,
                }}
            >
                {content}
            </div>,
            document.body,
        );
    };

    const autoConnectPreviewNode = useCallback((): string | null => {
        const outgoingConnections = connections.filter((c) => c.from === node.id);
        const previewIds = outgoingConnections
            .map((c) => {
                const targetNode = nodes.find((n) => n.id === c.to);
                return targetNode?.type === 'preview' ? targetNode.id : null;
            })
            .filter((id): id is string => id !== null);

        if (previewIds.length > 0) {
            return previewIds[previewIds.length - 1];
        }

        const previewNodeId = generateId();
        const sourceNodeName = node.nodeName || '动作迁移';
        const newPreviewNode = createNode(
            previewNodeId,
            'preview',
            node.x + (node.width ?? 250) + 80,
            node.y,
            sourceNodeName,
            undefined,
            nodes,
        );
        newPreviewNode.width = 400;
        newPreviewNode.height = 400;

        setNodes((prev) => [...prev, newPreviewNode]);

        const newConnection: Connection = {
            id: generateId(),
            from: node.id,
            to: previewNodeId,
        };
        setConnections((prev) => [...prev, newConnection]);
        updateNode(node.id, { settings: { ...(node.settings || {}), selectedPreviewId: previewNodeId } });
        return previewNodeId;
    }, [node, nodes, connections, generateId, setNodes, setConnections, updateNode]);

    useEffect(() => {
        if (!showVideoUploadPanel) {
            panelPosRef.current = null;
            setPanelPos(null);
            return;
        }

        let rafId = 0;
        let inited = false;
        const tick = () => {
            const pos = computePanelPos();
            if (pos) {
                if (!inited) {
                    panelPosRef.current = pos;
                    setPanelPos(pos);
                    inited = true;
                } else {
                    const prev = panelPosRef.current;
                    if (
                        !prev ||
                        Math.abs(prev.top - pos.top) > 0.15 ||
                        Math.abs(prev.left - pos.left) > 0.15
                    ) {
                        panelPosRef.current = pos;
                        const el = portalRootRef.current;
                        if (el) {
                            el.style.top = `${pos.top}px`;
                            el.style.left = `${pos.left}px`;
                        }
                    }
                }
            }
            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showVideoUploadPanel, view.zoom]);

    const canStartMotion = !isGenerating && hasReferenceImage && !!effectiveVideoUrl;

    const handleGenerate = () => {
        // 点击时捕获文档租约：rAF 后若已切项目，则不再通知新画布同 ID 预览
        const lease = documentSession?.lease();
        const previewNodeId = autoConnectPreviewNode();
        const latestSettings = {
            ...(node.settings || {}),
            _autoCreatedPreviewId: previewNodeId || undefined,
        };
        updateNode(node.id, { settings: latestSettings });
        if (previewNodeId) {
            requestAnimationFrame(() => {
                notifyPreviewEventForLease(lease, previewNodeId, 'previewGenerationStarted');
            });
        }
        generate({
            ...node,
            settings: latestSettings,
        });
    };

    const labelClass = `text-xs shrink-0 w-[4.5rem] ${isDark ? 'text-white/70' : 'text-zinc-500'}`;
    const segmentActive = isDark
        ? 'bg-white text-black border-white'
        : 'bg-zinc-900 text-white border-zinc-900';
    const segmentIdle = isDark
        ? 'border-white/20 text-white/90 hover:bg-white/5'
        : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50';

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
    };

    return (
        <div ref={rootRef} className="relative w-full h-full">
            <div
                data-motion-control-preview
                className={`relative w-full h-full rounded-2xl overflow-hidden border cursor-pointer ${getViewportMediaShellClass(isDark)}`}
                onPointerDown={handlePreviewPointerDown}
            >
                {resultContentRaw ? (
                    <div className="flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden">
                        {resultIsVideo ? (
                            <video
                                src={getVideoDisplayUrl(resultContentRaw) || resultContentRaw}
                                muted
                                playsInline
                                preload="metadata"
                                className="max-h-full max-w-full object-contain"
                            />
                        ) : (
                            <img
                                src={resultContentRaw}
                                alt={tUi("动作迁移结果")}
                                className="max-h-full max-w-full object-contain"
                                draggable={false}
                            />
                        )}
                    </div>
                ) : (
                    <div
                        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-xs ${
                            isDark ? 'text-white/55' : 'text-zinc-500'
                        }`}
                    >
                        <Video size={22} className="opacity-70" />
                        <span>{tUi("配置参数生成动作迁移视频")}</span>
                    </div>
                )}

                {showGeneratingOverlay && (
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

                {node.errorMsg ? (
                    <div className="absolute bottom-2 left-2 right-2 z-20 rounded-lg bg-black/55 px-2 py-1 text-[11px] text-red-300">
                        {node.errorMsg}
                    </div>
                ) : null}
            </div>

            <div
                ref={settingsHostRef}
                data-gen-prompt-panel="true"
                className={settingsOpen ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
                style={{
                    width: `min(${MOTION_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    maxWidth: `min(${MOTION_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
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
                    {/* 标题：一句话说明用途 */}
                    <div className="mb-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <span
                                    className={`inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium ${
                                        isDark
                                            ? 'border-white/20 bg-[#121212] text-white'
                                            : 'border-zinc-300 bg-white text-zinc-900'
                                    }`}
                                >
                                    {tUi("动作迁移")}</span>
                            </div>
                            <p
                                className={`mt-1.5 text-[11px] leading-relaxed ${
                                    isDark ? 'text-white/45' : 'text-zinc-500'
                                }`}
                            >
                                {tUi("把视频里的动作，迁移到角色图上")}</p>
                        </div>
                    </div>

                    {/* 主流程：两步素材 */}
                    <div className="grid grid-cols-2 gap-2">
                        <div
                            className={`rounded-xl border p-2.5 min-h-[96px] flex flex-col ${
                                hasReferenceImage
                                    ? isDark
                                        ? 'border-white/25 bg-white/[0.04]'
                                        : 'border-zinc-300 bg-zinc-50'
                                    : isDark
                                      ? 'border-dashed border-white/20 bg-black/20'
                                      : 'border-dashed border-zinc-300 bg-zinc-50/80'
                            }`}
                        >
                            <div
                                className={`text-[10px] font-medium mb-1.5 ${
                                    isDark ? 'text-white/55' : 'text-zinc-500'
                                }`}
                            >
                                {tUi("① 角色图")}</div>
                            {hasReferenceImage ? (
                                <img
                                    src={effectiveImageUrl}
                                    alt={tUi("角色图")}
                                    className="w-full h-14 object-cover rounded-lg"
                                    draggable={false}
                                />
                            ) : (
                                <div
                                    className={`flex-1 flex flex-col items-center justify-center gap-1 text-[11px] text-center px-1 ${
                                        isDark ? 'text-white/40' : 'text-zinc-400'
                                    }`}
                                >
                                    <ImageIcon size={18} className="opacity-70" />
                                    <span>{tUi("从左侧连入图片")}</span>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openVideoPanel();
                            }}
                            className={`rounded-xl border p-2.5 min-h-[96px] flex flex-col text-left transition-colors ${
                                hasReferenceVideo
                                    ? isDark
                                        ? 'border-white/25 bg-white/[0.04] hover:bg-white/[0.07]'
                                        : 'border-zinc-300 bg-zinc-50 hover:bg-zinc-100'
                                    : isDark
                                      ? 'border-dashed border-white/20 bg-black/20 hover:bg-white/[0.04]'
                                      : 'border-dashed border-zinc-300 bg-zinc-50/80 hover:bg-zinc-100'
                            }`}
                        >
                            <div
                                className={`text-[10px] font-medium mb-1.5 ${
                                    isDark ? 'text-white/55' : 'text-zinc-500'
                                }`}
                            >
                                {tUi("② 动作视频")}</div>
                            {hasReferenceVideo ? (
                                isKlingMotionPlayableVideoUrl(videoPreviewUrl) ? (
                                <video
                                    src={getVideoDisplayUrl(videoPreviewUrl) || videoPreviewUrl}
                                    muted
                                    playsInline
                                    preload="metadata"
                                    className="w-full h-14 object-cover rounded-lg pointer-events-none"
                                />
                                ) : (
                                <img
                                    src={videoPreviewUrl}
                                    alt={tUi("动作视频")}
                                    className="w-full h-14 object-cover rounded-lg pointer-events-none"
                                    draggable={false}
                                />
                                )
                            ) : (
                                <div
                                    className={`flex-1 flex flex-col items-center justify-center gap-1 text-[11px] text-center px-1 ${
                                        isDark ? 'text-white/40' : 'text-zinc-400'
                                    }`}
                                >
                                    <Video size={18} className="opacity-70" />
                                    <span>{tUi("点击上传或从左侧连入")}</span>
                                </div>
                            )}
                        </button>
                    </div>

                    {/* 可选说明 */}
                    <textarea
                        data-scrollable="true"
                        value={node.prompt || ''}
                        onChange={(e) => updateNode(node.id, { prompt: e.target.value })}
                        placeholder={tUi("可选说明")}
                        className={`mt-2.5 w-full h-14 text-[10px] p-2.5 rounded-xl border outline-none resize-none overflow-y-auto rh-scroll-minimal custom-scrollbar placeholder:text-[9px] ${
                            isDark
                                ? 'bg-black/20 border-white/15 text-white placeholder:text-white/20'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    />

                    {/* 渠道：API=官方可灵，Fal=kling-video/v3|v2.6 motion-control */}
                    <div className="mt-2.5 flex items-center gap-1.5">
                        <span className={labelClass}>{tUi("渠道")}</span>
                        <div className="flex flex-1 gap-1.5">
                            {([
                                { value: 'platform' as const, label: 'API' },
                                { value: 'fal' as const, label: 'Fal' },
                            ] as const).map(({ value, label }) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => handlePickChannel(value)}
                                    className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                        motionChannel === value ? segmentActive : segmentIdle
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* 模型 + 画质：一行搞定 */}
                    <div className="mt-1.5 flex items-center gap-1.5">
                        <div className="flex flex-1 gap-1 min-w-0">
                            {availableModels.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => handlePickModel(m.id)}
                                    className={`flex-1 h-7 rounded-md text-[11px] border transition-colors truncate px-1 ${
                                        m.id === currentModel ? segmentActive : segmentIdle
                                    }`}
                                    title={m.provider}
                                >
                                    {formatChannelModelLabel(
                                        m.provider?.replace(/^Kling\s*/i, '') || m.provider,
                                        motionChannel,
                                    )}
                                </button>
                            ))}
                        </div>
                        <div
                            className={`w-px h-4 shrink-0 ${isDark ? 'bg-white/15' : 'bg-zinc-200'}`}
                            aria-hidden
                        />
                        <div className="flex gap-1 shrink-0">
                            {qualityModes.map(({ value: m, label }) => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() =>
                                        updateNode(node.id, {
                                            settings: {
                                                ...(node.settings || {}),
                                                klingMotionControlMode: m,
                                            },
                                        })
                                    }
                                    className={`h-7 px-2 rounded-md text-[11px] border transition-colors ${
                                        mode === m ? segmentActive : segmentIdle
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* 更多设置：默认收起 */}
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
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("保留原声")}</span>
                                <div className="flex flex-1 gap-1.5">
                                    {(['yes', 'no'] as const).map((v) => (
                                        <button
                                            key={v}
                                            type="button"
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...(node.settings || {}),
                                                        klingVideoKeepSound: v,
                                                    },
                                                })
                                            }
                                            className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                                klingVideoKeepSound === v ? segmentActive : segmentIdle
                                            }`}
                                        >
                                            {v === 'yes' ? tUi("开") : tUi("关")}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("朝向跟随")}</span>
                                <div className="flex flex-1 gap-1.5">
                                    {(['image', 'video'] as const).map((v) => (
                                        <button
                                            key={v}
                                            type="button"
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...(node.settings || {}),
                                                        klingMotionControlCharacterOrientation: v,
                                                    },
                                                })
                                            }
                                            className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                                characterOrientation === v ? segmentActive : segmentIdle
                                            }`}
                                        >
                                            {v === 'image' ? tUi("角色图") : tUi("动作视频")}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {motionChannel === 'platform' ? (
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("水印")}</span>
                                <div className="flex flex-1 gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateNode(node.id, {
                                                settings: {
                                                    ...(node.settings || {}),
                                                    klingMotionControlWatermarkEnabled: true,
                                                },
                                            })
                                        }
                                        className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                            watermarkEnabled ? segmentActive : segmentIdle
                                        }`}
                                    >
                                        {tUi("开")}</button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateNode(node.id, {
                                                settings: {
                                                    ...(node.settings || {}),
                                                    klingMotionControlWatermarkEnabled: false,
                                                },
                                            })
                                        }
                                        className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                            !watermarkEnabled ? segmentActive : segmentIdle
                                        }`}
                                    >
                                        {tUi("关")}</button>
                                </div>
                            </div>
                            ) : null}
                        </div>
                    ) : null}

                    {node.errorMsg ? (
                        <div className="mt-2 text-[11px] text-red-400">{node.errorMsg}</div>
                    ) : null}

                    <div className="mt-3 flex items-center justify-end gap-2">
                        {renderOssToggle()}
                        <button
                            type="button"
                            disabled={!canStartMotion}
                            title={tUi("开始动作迁移")}
                            aria-label={tUi("开始动作迁移")}
                            onClick={(e) => {
                                e.stopPropagation();
                                handleGenerate();
                            }}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity active:scale-95 ${
                                !canStartMotion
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

            {showVideoUploadPanel &&
                renderPanelPortal(
                    <KlingVideoUploadPanel
                        isOpen={showVideoUploadPanel}
                        isDark={isDark}
                        maxDuration={10}
                        currentVideoFile={(node.settings?.klingVideoFile as File | null) || null}
                        apiKey={apiKey}
                        baseUrl={baseUrl}
                        useOssForUpload={genUseAliyunOss || globalOssUploadEnabled}
                        attachMode="inline"
                        onClose={() => setShowVideoUploadPanel(false)}
                        onConfirm={(file, _start, _end, videoUrl, _referType, keepOriginalSound) => {
                            updateNode(node.id, {
                                settings: {
                                    ...(node.settings || {}),
                                    klingVideoFile: file,
                                    klingVideoUrl: videoUrl || '',
                                    klingVideoKeepSound: (keepOriginalSound || 'yes') as 'yes' | 'no',
                                },
                            });
                            setShowVideoUploadPanel(false);
                        }}
                    />,
                )}
        </div>
    );
};
