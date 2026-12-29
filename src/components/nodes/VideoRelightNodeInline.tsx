/**
 * 光照重置节点
 * UI 对齐动作迁移：紧凑预览壳 + 底部浮层（参考图 + 源视频）。
 * Fal：fal-ai/id-v2v、fal-ai/id-v2v/relight（沿用画布 Fal 渠道 Key / Base URL）
 */

import { useAgentRunRequest } from './useAgentRunRequest';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, Image as ImageIcon, Loader2, Sun, Video } from 'lucide-react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { contentStore } from '../../utils/contentStore';
import {
    DEFAULT_FAL_BASE_URL,
    FAL_GLOBAL_BASE_URL_KEY,
    getFalPrefix,
    normalizeBaseUrl,
    runFalIdV2v,
} from '../../utils/falComflyApi';
import {
    ID_V2V_FAL_MODEL_NAME,
    ID_V2V_RESOLUTIONS,
    clampIdV2vGuidanceScale,
    clampIdV2vInferenceSteps,
    clampIdV2vNumFrames,
    clampIdV2vResolution,
    clampIdV2vVaceScale,
    classifyIdV2vConnectedSource,
    findIdV2vConnectedSource,
    idV2vNumFramesFromVideoDuration,
    isIdV2vPlayableVideoUrl,
    isIdV2vPosterOrImageUrl,
    normalizeIdV2vMode,
    pickIdV2vFallbackDurationSec,
    pickIdV2vImageUrl,
    pickIdV2vPlayableVideoUrl,
    pickIdV2vVideoDurationSec,
    pickIdV2vVideoPreviewUrl,
    recoverIdV2vPlayableVideoUrl,
    type IdV2vMode,
} from '../../utils/idV2vFal';
import {
    buildHistoryItemPatchFromGlobalOss,
    getGenNodeOssOriginalUrl,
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
import { persistGenVideoResultForDownstream, getVideoDisplayUrl } from '../../utils/helpers';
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


const SETTINGS_PANEL_WIDTH_PX = 440;

async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    const blob = await fetch(blobUrl).then((r) => {
        if (!r.ok) throw new Error('无法读取本地素材');
        return r.blob();
    });
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('本地素材转 Base64 失败'));
        reader.readAsDataURL(blob);
    });
}

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('文件读取失败'));
        reader.readAsDataURL(file);
    });
}

function collectConnectedMedia(nodeId: string, connections: Connection[], nodes: CanvasNode[]): {
    imageUrl: string;
    videoPlaybackUrl: string;
    videoPreviewUrl: string;
    videoDurationSec: number;
    videoDurationFallbackSec: number;
} {
    const nodesMap = new Map(nodes.map((n) => [n.id, n]));
    let imageUrl = '';
    let videoPlaybackUrl = '';
    let videoPreviewUrl = '';
    let videoDurationSec = 0;
    let videoDurationFallbackSec = 0;
    for (const c of connections.filter((item) => item.to === nodeId)) {
        const fromNode = nodesMap.get(c.from);
        if (!fromNode) continue;
        const kind = classifyIdV2vConnectedSource(fromNode);
        if (kind === 'image' && !imageUrl) {
            imageUrl = pickIdV2vImageUrl(fromNode);
            continue;
        }
        if (kind === 'video' && !videoPlaybackUrl && !videoPreviewUrl) {
            // 先按节点类型认定视频，再读可播地址（OSS mp4），不要把封面图当参考图
            videoPlaybackUrl =
                String(getGenNodeOssOriginalUrl(fromNode) || '').trim() ||
                pickIdV2vPlayableVideoUrl(fromNode);
            if (!videoPlaybackUrl && String(fromNode.content || '').startsWith('blob:')) {
                videoPlaybackUrl = String(fromNode.content).trim();
            }
            videoPreviewUrl = pickIdV2vVideoPreviewUrl(fromNode) || videoPlaybackUrl;
            videoDurationSec = pickIdV2vVideoDurationSec(fromNode);
            videoDurationFallbackSec = pickIdV2vFallbackDurationSec(fromNode);
        }
    }
    return { imageUrl, videoPlaybackUrl, videoPreviewUrl, videoDurationSec, videoDurationFallbackSec };
}

async function probeIdV2vVideoDurationSec(url: string, known = 0): Promise<number> {
    if (known > 0) return known;
    const src = String(url || '').trim();
    if (!src) return 0;
    try {
        const { getVideoMetadata } = await import('../../utils/image');
        const meta = await getVideoMetadata(src);
        return meta.duration > 0 && Number.isFinite(meta.duration) ? meta.duration : 0;
    } catch {
        return 0;
    }
}

interface VideoRelightNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    globalApiKey?: string;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    enableGenerationNodeAnimation?: boolean;
}

export const VideoRelightNodeInline: React.FC<VideoRelightNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    generateId,
    globalApiKey = '',
    setHistory,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    onGenPromptPanelUiChange,
    enableGenerationNodeAnimation = true,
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
    const imageFileRef = useRef<HTMLInputElement | null>(null);
    const videoFileRef = useRef<HTMLInputElement | null>(null);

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

    const settings = (node.settings || {}) as Record<string, unknown>;
    const mode = normalizeIdV2vMode(settings.idV2vMode);
    const resolution = clampIdV2vResolution(settings.idV2vResolution);
    const numFrames = clampIdV2vNumFrames(settings.idV2vNumFrames);
    const inferenceSteps = clampIdV2vInferenceSteps(settings.idV2vNumInferenceSteps);
    const guidanceScale = clampIdV2vGuidanceScale(settings.idV2vGuidanceScale);
    const vaceScale = clampIdV2vVaceScale(settings.idV2vVaceScale);
    const segmentationPrompt = String(settings.idV2vSegmentationPrompt || 'person');
    const seedRaw = settings.idV2vSeed;
    const uploadedImageUrl = String(settings.idV2vImageUrl || '').trim();
    const uploadedVideoUrl = String(settings.idV2vVideoUrl || '').trim();

    const connectedMedia = useMemo(
        () => collectConnectedMedia(node.id, connections, nodes),
        [node.id, connections, nodes],
    );

    const imageUrl = uploadedImageUrl || connectedMedia.imageUrl;
    const videoUrl = uploadedVideoUrl || connectedMedia.videoPlaybackUrl;
    const videoPreviewUrl = uploadedVideoUrl || connectedMedia.videoPreviewUrl || videoUrl;
    const connectedDurationSec = connectedMedia.videoDurationSec;
    const connectedDurationFallbackSec = connectedMedia.videoDurationFallbackSec;
    const hasImage = Boolean(imageUrl);
    const hasVideo = Boolean(videoUrl);
    const hasVideoSlot = Boolean(videoPreviewUrl || videoUrl);
    const canStart = !isGenerating && hasImage && hasVideo && (mode === 'relight' || Boolean(node.prompt?.trim()));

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

    useEffect(() => {
        if (!videoUrl) return;
        let cancelled = false;
        void (async () => {
            const duration =
                (await probeIdV2vVideoDurationSec(videoUrl, connectedDurationSec)) ||
                connectedDurationFallbackSec;
            if (cancelled || !(duration > 0)) return;
            const latest = (nodeSettingsRef.current || {}) as Record<string, unknown>;
            if (latest.idV2vNumFramesUserSet && latest.idV2vNumFramesSource === videoUrl) return;
            const next = idV2vNumFramesFromVideoDuration(duration);
            if (latest.idV2vNumFrames === next && latest.idV2vNumFramesSource === videoUrl) return;
            updateNode(node.id, {
                settings: {
                    ...latest,
                    idV2vNumFrames: next,
                    idV2vNumFramesSource: videoUrl,
                    idV2vNumFramesUserSet: false,
                },
            });
        })();
        return () => {
            cancelled = true;
        };
    }, [connectedDurationFallbackSec, connectedDurationSec, node.id, updateNode, videoUrl]);

    const handlePickImage = async (file: File | undefined) => {
        if (!file || !file.type.startsWith('image/')) return;
        try {
            patchSetting({ idV2vImageUrl: await readFileAsDataUrl(file) });
            setError(null);
        } catch (e) {
            setError((e as Error).message || '图片读取失败');
        }
    };

    const handlePickVideo = async (file: File | undefined) => {
        if (!file || !file.type.startsWith('video/')) return;
        try {
            patchSetting({ idV2vVideoUrl: URL.createObjectURL(file) });
            setError(null);
        } catch (e) {
            setError((e as Error).message || '视频读取失败');
        }
    };

    const resolveRequestMediaUrl = async (raw: string, mediaType: 'image' | 'video'): Promise<string> => {
        let requestUrl = String(raw || '').trim();
        const source = findIdV2vConnectedSource(node.id, connections, nodes, mediaType);

        // 双输入不能走「第一条上游」解析，否则视频会被换成参考图，Fal 读不到帧
        if (mediaType === 'video') {
            if (source) {
                requestUrl =
                    String(getGenNodeOssOriginalUrl(source) || '').trim() ||
                    pickIdV2vPlayableVideoUrl(source) ||
                    requestUrl;
                if (!requestUrl && String(source.content || '').startsWith('blob:')) {
                    requestUrl = String(source.content).trim();
                }
            }
            requestUrl = recoverIdV2vPlayableVideoUrl(requestUrl) || requestUrl;
            if (!requestUrl) throw new Error('无法读取源视频');
            if (isIdV2vPosterOrImageUrl(requestUrl)) {
                throw new Error('源视频读到的是封面图，请重新连接视频节点');
            }
        } else if (source) {
            if (source.type === 'gen-image') {
                const { resolveGenNodeOriginalUrlForCropExpand } = await import('../../utils/genNodeOutputUrl');
                const fromGen = await resolveGenNodeOriginalUrlForCropExpand(source, requestUrl);
                requestUrl = fromGen || pickIdV2vImageUrl(source) || requestUrl;
            } else {
                requestUrl = pickIdV2vImageUrl(source) || requestUrl;
            }
        }

        if (!requestUrl) throw new Error(mediaType === 'image' ? '无法读取参考图' : '无法读取源视频');

        const useOssForApi =
            Boolean((nodeSettingsRef.current as Record<string, unknown> | undefined)?.genUseAliyunOss) ||
            isGlobalOssUploadEnabled();
        if (useOssForApi) {
            const { resolveGenReferenceUrlsForApi } = await import('../../utils/agentAliyunOssMedia');
            [requestUrl] = await resolveGenReferenceUrlsForApi([requestUrl], {
                useOss: true,
                metaByIndex: [{ type: mediaType }],
            });
        } else if (!requestUrl.startsWith(`data:${mediaType}/`) && !isRemoteHttpUrl(requestUrl)) {
            if (requestUrl.startsWith('blob:') || isTauriAssetProtocolUrl(requestUrl)) {
                requestUrl = await blobUrlToDataUrl(requestUrl);
            }
        }
        if (mediaType === 'video' && isIdV2vPosterOrImageUrl(requestUrl)) {
            throw new Error('源视频读到的是封面图，请重新连接视频节点');
        }
        return requestUrl;
    };

    const handleGenerate = useCallback(async () => {
        if (!imageUrl || !videoUrl) {
            setError('请先提供参考图和源视频');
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
        const promptLabel = node.prompt?.trim() || (mode === 'relight' ? '光照重置' : '风格重绘');
        const modelName = `Fal / ${ID_V2V_FAL_MODEL_NAME}${mode === 'relight' ? '/relight' : ''}`;

        if (setHistory && historyId) {
            const pendingItem: HistoryItem = {
                id: historyId,
                url: '',
                type: 'video',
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
            const [requestImageUrl, requestVideoUrl] = await Promise.all([
                resolveRequestMediaUrl(imageUrl, 'image'),
                resolveRequestMediaUrl(videoUrl, 'video'),
            ]);

            const latestSettings = (nodeSettingsRef.current || {}) as Record<string, unknown>;
            let requestNumFrames = clampIdV2vNumFrames(latestSettings.idV2vNumFrames ?? numFrames);
            if (!latestSettings.idV2vNumFramesUserSet) {
                const duration =
                    (await probeIdV2vVideoDurationSec(videoUrl, connectedDurationSec)) ||
                    connectedDurationFallbackSec;
                if (duration > 0) requestNumFrames = idV2vNumFramesFromVideoDuration(duration);
            }

            const resultUrl = await runFalIdV2v({
                falPrefix: getFalPrefix(
                    normalizeBaseUrl(localStorage.getItem(FAL_GLOBAL_BASE_URL_KEY) || DEFAULT_FAL_BASE_URL),
                ),
                apiKey,
                mode,
                prompt: node.prompt,
                videoUrl: requestVideoUrl,
                imageUrl: requestImageUrl,
                resolution,
                numFrames: requestNumFrames,
                segmentationPrompt,
                numInferenceSteps: inferenceSteps,
                guidanceScale,
                vaceScale,
                seed: seedRaw,
                onProgress: (p) => {
                    if (setHistory && historyId) {
                        setHistory((prev) => prev.map((h) => (h.id === historyId ? { ...h, progress: p } : h)));
                    }
                },
            });

            const taskRefId = historyId || `idv2v_${generateId()}`;
            const ossPack = await tryResolveGenResultForGlobalOss([resultUrl], taskRefId, true);
            let resultAssetId = `idv2v_${generateId()}`;
            let displayUrl = resultUrl;
            let historyCloudPatch: Partial<HistoryItem> = {};
            let videoPosterUrl = '';

            if (ossPack) {
                displayUrl = ossPack.remoteUrls[0] || resultUrl;
                videoPosterUrl = ossPack.displayUrls[0] || '';
                historyCloudPatch = buildHistoryItemPatchFromGlobalOss(ossPack, { type: 'video' });
            } else {
                const persisted = await persistGenVideoResultForDownstream(resultUrl, {
                    nodeId: node.id,
                    taskId: resultAssetId,
                    model: 'id-v2v',
                });
                displayUrl = persisted.displayUrl || resultUrl;
                resultAssetId = persisted.assetId;
            }

            try {
                const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
                    const el = document.createElement('video');
                    el.preload = 'metadata';
                    el.onloadedmetadata = () => {
                        if (el.videoWidth > 0 && el.videoHeight > 0) {
                            resolve({ w: el.videoWidth, h: el.videoHeight });
                        } else {
                            resolve(null);
                        }
                    };
                    el.onerror = () => resolve(null);
                    el.src = resultUrl;
                });
                if (dims) applyResultMediaFit(dims.w, dims.h);
            } catch {
                /* keep frame */
            }

            updateNode(node.id, {
                content: displayUrl,
                previewType: 'video',
                _contentAssetId: ossPack ? undefined : resultAssetId,
                isGenerating: false,
                errorMsg: '',
                videoPosterUrl: videoPosterUrl || undefined,
                settings: {
                    ...(node.settings || {}),
                    previewType: 'video',
                    videoPosterUrl: videoPosterUrl || undefined,
                    ...(ossPack?.ossSettings || {}),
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
        } catch (e) {
            const err = (e as Error).message || '光照重置失败';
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
        connectedDurationFallbackSec,
        connectedDurationSec,
        connections,
        generateId,
        globalApiKey,
        guidanceScale,
        imageUrl,
        inferenceSteps,
        mode,
        node,
        nodes,
        numFrames,
        resolution,
        seedRaw,
        segmentationPrompt,
        setHistory,
        updateNode,
        vaceScale,
        videoUrl,
    ]);
    useAgentRunRequest(node, canStart, '请先连接首帧图和源视频；重绘模式还需要提示词', handleGenerate, updateNode);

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
    const labelClass = `text-xs shrink-0 w-[4.5rem] ${isDark ? 'text-white/70' : 'text-zinc-500'}`;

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

    const resultVideoSrc = resultDisplayUrl
        ? getVideoDisplayUrl(resultDisplayUrl) || resultDisplayUrl
        : '';

    return (
        <div ref={rootRef} className="relative w-full h-full">
            <input
                ref={imageFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handlePickImage(file);
                }}
            />
            <input
                ref={videoFileRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handlePickVideo(file);
                }}
            />

            <div
                data-video-relight-preview
                className={`relative w-full h-full rounded-2xl overflow-hidden border cursor-pointer ${getViewportMediaShellClass(isDark)}`}
                onPointerDown={handlePreviewPointerDown}
            >
                {resultVideoSrc ? (
                    <div className="flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden">
                        <video
                            src={resultVideoSrc}
                            muted
                            playsInline
                            preload="metadata"
                            className="max-h-full max-w-full object-contain"
                        />
                    </div>
                ) : (
                    <div
                        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-xs ${
                            isDark ? 'text-white/55' : 'text-zinc-500'
                        }`}
                    >
                        <Sun size={22} className="opacity-70" />
                        <span>{tUi("配置参数生成光照重置视频")}</span>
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
                    width: `min(${SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    maxWidth: `min(${SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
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
                            <div className="flex items-center gap-2">
                                <span
                                    className={`inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium ${
                                        isDark
                                            ? 'border-white/20 bg-[#121212] text-white'
                                            : 'border-zinc-300 bg-white text-zinc-900'
                                    }`}
                                >
                                    {tUi("光照重置")}</span>
                            </div>
                            <p className={`mt-1.5 text-[11px] leading-relaxed ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                                {mode === 'relight'
                                    ? tUi("用参考图的光照重新打光，保留人物身份与动作")
                                    : tUi("用参考图改场景、光影与风格，保留人物身份与动作")}
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                imageFileRef.current?.click();
                            }}
                            className={`rounded-xl border p-2.5 min-h-[96px] flex flex-col text-left transition-colors ${
                                hasImage
                                    ? isDark
                                        ? 'border-white/25 bg-white/[0.04] hover:bg-white/[0.07]'
                                        : 'border-zinc-300 bg-zinc-50 hover:bg-zinc-100'
                                    : isDark
                                      ? 'border-dashed border-white/20 bg-black/20 hover:bg-white/[0.04]'
                                      : 'border-dashed border-zinc-300 bg-zinc-50/80 hover:bg-zinc-100'
                            }`}
                        >
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                                {tUi("① 参考图")}</div>
                            {hasImage ? (
                                <img
                                    src={imageUrl}
                                    alt={tUi("参考图")}
                                    className="w-full h-14 object-cover rounded-lg pointer-events-none"
                                    draggable={false}
                                />
                            ) : (
                                <div
                                    className={`flex-1 flex flex-col items-center justify-center gap-1 text-[11px] text-center px-1 ${
                                        isDark ? 'text-white/40' : 'text-zinc-400'
                                    }`}
                                >
                                    <ImageIcon size={18} className="opacity-70" />
                                    <span>{tUi("从左侧连入或点击上传")}</span>
                                </div>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                videoFileRef.current?.click();
                            }}
                            className={`rounded-xl border p-2.5 min-h-[96px] flex flex-col text-left transition-colors ${
                                hasVideoSlot
                                    ? isDark
                                        ? 'border-white/25 bg-white/[0.04] hover:bg-white/[0.07]'
                                        : 'border-zinc-300 bg-zinc-50 hover:bg-zinc-100'
                                    : isDark
                                      ? 'border-dashed border-white/20 bg-black/20 hover:bg-white/[0.04]'
                                      : 'border-dashed border-zinc-300 bg-zinc-50/80 hover:bg-zinc-100'
                            }`}
                        >
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                                {tUi("② 源视频")}</div>
                            {hasVideoSlot ? (
                                isIdV2vPlayableVideoUrl(videoPreviewUrl) ? (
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
                                    alt={tUi("源视频")}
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

                    <textarea
                        data-scrollable="true"
                        value={node.prompt || ''}
                        onChange={(e) => updateNode(node.id, { prompt: e.target.value })}
                        placeholder={
                            mode === 'relight'
                                ? tUi("可选：描述目标光照，例如金色夕阳光从左侧打来")
                                : tUi("描述重绘后的场景、光影与风格")
                        }
                        className={`mt-2.5 w-full h-14 text-[10px] p-2.5 rounded-xl border outline-none resize-none overflow-y-auto rh-scroll-minimal custom-scrollbar placeholder:text-[9px] ${
                            isDark
                                ? 'bg-black/20 border-white/15 text-white placeholder:text-white/20'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    />

                    <div className="mt-2.5 flex items-center gap-1.5">
                        <div className="flex flex-1 gap-1 min-w-0">
                            {(
                                [
                                    { value: 'restyle' as IdV2vMode, label: '风格重绘' },
                                    { value: 'relight' as IdV2vMode, label: '光照重置' },
                                ] as const
                            ).map(({ value, label }) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => patchSetting({ idV2vMode: value })}
                                    className={`flex-1 h-7 rounded-md text-[11px] border transition-colors ${
                                        mode === value ? segmentActive : segmentIdle
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <div className={`w-px h-4 shrink-0 ${isDark ? 'bg-white/15' : 'bg-zinc-200'}`} aria-hidden />
                        <div className="flex gap-1 shrink-0">
                            {ID_V2V_RESOLUTIONS.map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => patchSetting({ idV2vResolution: value })}
                                    className={`h-7 px-2 rounded-md text-[11px] border transition-colors ${
                                        resolution === value ? segmentActive : segmentIdle
                                    }`}
                                >
                                    {value.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    </div>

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
                        <ChevronDown size={14} className={`transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {advancedOpen ? (
                        <div
                            className={`mt-1 space-y-2 rounded-xl border border-dashed p-2.5 ${
                                isDark ? 'border-white/15' : 'border-zinc-200'
                            }`}
                        >
                            {mode === 'restyle' ? (
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("分割主体")}</span>
                                    <input
                                        type="text"
                                        value={segmentationPrompt}
                                        onChange={(e) => patchSetting({ idV2vSegmentationPrompt: e.target.value })}
                                        className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                            isDark
                                                ? 'bg-black/20 border-white/15 text-white'
                                                : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                                        }`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                    />
                                </div>
                            ) : null}
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("输出帧数")}</span>
                                <input
                                    type="number"
                                    min={17}
                                    max={241}
                                    value={numFrames}
                                    onChange={(e) =>
                                        patchSetting({
                                            idV2vNumFrames: clampIdV2vNumFrames(e.target.value),
                                            idV2vNumFramesUserSet: true,
                                            idV2vNumFramesSource: videoUrl,
                                        })
                                    }
                                    className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                        isDark
                                            ? 'bg-black/20 border-white/15 text-white'
                                            : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("采样步数")}</span>
                                <input
                                    type="number"
                                    min={2}
                                    max={40}
                                    value={inferenceSteps}
                                    onChange={(e) =>
                                        patchSetting({ idV2vNumInferenceSteps: clampIdV2vInferenceSteps(e.target.value) })
                                    }
                                    className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                        isDark
                                            ? 'bg-black/20 border-white/15 text-white'
                                            : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("引导强度")}</span>
                                <input
                                    type="number"
                                    min={1}
                                    max={10}
                                    step={0.5}
                                    value={guidanceScale}
                                    onChange={(e) =>
                                        patchSetting({ idV2vGuidanceScale: clampIdV2vGuidanceScale(e.target.value) })
                                    }
                                    className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                        isDark
                                            ? 'bg-black/20 border-white/15 text-white'
                                            : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("结构约束")}</span>
                                <input
                                    type="number"
                                    min={0}
                                    max={2}
                                    step={0.1}
                                    value={vaceScale}
                                    onChange={(e) => patchSetting({ idV2vVaceScale: clampIdV2vVaceScale(e.target.value) })}
                                    className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                        isDark
                                            ? 'bg-black/20 border-white/15 text-white'
                                            : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("随机种子")}</span>
                                <input
                                    type="number"
                                    value={seedRaw == null || seedRaw === '' ? '' : Number(seedRaw)}
                                    placeholder={tUi("可选")}
                                    onChange={(e) => {
                                        const raw = e.target.value.trim();
                                        patchSetting({ idV2vSeed: raw === '' ? undefined : Number(raw) });
                                    }}
                                    className={`flex-1 h-7 rounded-md border px-2 text-[11px] outline-none ${
                                        isDark
                                            ? 'bg-black/20 border-white/15 text-white placeholder:text-white/20'
                                            : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                            </div>
                        </div>
                    ) : null}

                    {node.errorMsg || error ? (
                        <div className="mt-2 text-[11px] text-red-400">{node.errorMsg || error}</div>
                    ) : null}

                    <div className="mt-3 flex items-center justify-end gap-2">
                        {renderOssToggle()}
                        <button
                            type="button"
                            disabled={!canStart}
                            title={tUi("开始光照重置")}
                            aria-label={tUi("开始光照重置")}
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
