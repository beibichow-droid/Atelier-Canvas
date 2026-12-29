import { RoundedSelect } from '../UI/RoundedSelect';
import type { LightboxItem } from '../UI/Lightbox';
import { useAgentRunRequest } from './useAgentRunRequest';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Image as ImageIcon, Loader2, ArrowUp, Video as VideoIcon } from 'lucide-react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { contentStore } from '../../utils/contentStore';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { runRunningHubTask } from '../../utils/runningHubTask';
import { isRunningHubSizedTool, resolveRunningHubTool, resolveRunningHubToolKey, resolveRunningHubToolResolution, runningHubOutputSize, RunningHubToolFields } from './runningHub/RunningHubToolFields';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    getMediaHostingProvider,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import {
    downloadAndGetLocalUrl,
    downloadUrlToLocal,
    getOriginalDimensionsForDisplayUrl,
    getVideoDisplayUrl,
} from '../../utils/helpers';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { SimpleVideoPlayer } from '../UI/SimpleVideoPlayer';
import { useCanvasNodePointerHover } from '../../app/canvasNodes/useCanvasNodePointerHover';
import { useCanvasHoverPlayback } from '../../app/canvasNodes/useCanvasHoverPlayback';
import { useCanvasSelectedPlayback } from '../../app/canvasNodes/useCanvasSelectedPlayback';
import {
    deriveInputImageOssOriginalUrl,
    getCanvasNodeOssOriginalUrl,
    getGenNodeOssOriginalUrl,
    isLikelyImageDisplayUrl,
    isLikelyOssThumbnailPixelSize,
    isLikelyVideoDisplayUrl,
    probeHttpImageDimensions,
    OSS_THUMBNAIL_URL_SETTING_KEY,
} from '../../utils/globalOssMaterial';
import { isLikelyVideoRefUrl, isOssHostedVideoUrl } from '../../utils/agentAliyunOssMedia';
import { resolveInputImageAssetIdForDownstream } from '../../utils/editImageHistoryLocalCache';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { LOCAL_ASSET_REF_PREFIX } from '../../utils/connectedReferenceStripUtils';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import {
    apiConfigManager,
    TOPAZ_UPSCALE_IMAGE_MODEL_ID,
    TOPAZ_UPSCALE_VIDEO_MODEL_ID,
} from '../../config';
import { getFalPrefix, normalizeFalRequestUrl, pollFalUntilImages, pollFalUntilVideo } from '../../utils/falComflyApi';
import { JimengCliPendingError, JIMENG_CLI_UPSCALE_RESOLUTIONS, JIMENG_VIDEO_UPSCALE_MODELS, jimengVideoUpscaleResolutions, runJimengCliImageUpscale, runJimengCliVideoUpscale } from '../../services/jimengCliGeneration';
import { JIMENG_CLI_BUILTIN_PROXY_URL } from '../../utils/jimengCliUrl';
import {
    buildFluxVideoUpscaleInput,
    FLUX_VIDEO_UPSCALE_API_PATH,
    FLUX_VIDEO_UPSCALE_CREATIVITY_OPTIONS,
    FLUX_VIDEO_UPSCALE_MODEL_ID,
    FLUX_VIDEO_UPSCALE_MODEL_OPTIONS,
    FLUX_VIDEO_UPSCALE_RESOLUTIONS,
    FLUX_VIDEO_UPSCALE_SAFETY_MAX,
    FLUX_VIDEO_UPSCALE_SAFETY_MIN,
    mapFluxVideoUpscaleFactor,
    normalizeFluxVideoUpscaleCreativity,
    normalizeFluxVideoUpscaleResolution,
    normalizeFluxVideoUpscaleSafetyTolerance,
} from '../../utils/fluxVideoUpscaleFal';
import {
    buildTopazVideoUpscaleInput,
    findTopazVideoModelOption,
    getDefaultTopazVideoModelForLine,
    getTopazVideoModelsForLine,
    normalizeTopazVideoCreativity,
    normalizeTopazVideoRealism,
    normalizeTopazVideoSharp,
    normalizeTopazVideoSoftness,
    resolveTopazVideoApiPath,
    resolveTopazVideoLine,
    resolveTopazVideoModel,
    TOPAZ_VIDEO_LINE_OPTIONS,
    TOPAZ_VIDEO_SHARP_DEFAULT,
    TOPAZ_VIDEO_SOFTNESS_MAX,
    TOPAZ_VIDEO_SOFTNESS_MIN,
} from '../../utils/topazVideoUpscaleFal';
import {
    buildSeedvr2ImageUpscaleInput,
    clampSeedvr2NoiseScale,
    clampSeedvr2UpscaleFactor,
    normalizeSeedvr2OutputFormat,
    normalizeSeedvr2Seed,
    normalizeSeedvr2TargetResolution,
    normalizeSeedvr2UpscaleMode,
    SEEDVR2_FACTOR_CHOICES,
    SEEDVR2_IMAGE_UPSCALE_API_PATH,
    SEEDVR2_IMAGE_UPSCALE_MODEL_ID,
    SEEDVR2_NOISE_MAX,
    SEEDVR2_NOISE_MIN,
    SEEDVR2_NOISE_STEP,
    SEEDVR2_OUTPUT_FORMATS,
    SEEDVR2_TARGET_RESOLUTIONS,
} from '../../utils/seedvr2ImageUpscaleFal';
import {
    buildNanoBanana3UpsampleInput,
    NANO_BANANA_3_UPSAMPLE_API_PATH,
    NANO_BANANA_3_UPSAMPLE_MODEL_ID,
    NANO_BANANA_3_UPSAMPLE_OUTPUT_FORMATS,
    NANO_BANANA_3_UPSAMPLE_RESOLUTIONS,
    normalizeNanoBanana3UpsampleOutputFormat,
    normalizeNanoBanana3UpsampleResolution,
} from '../../utils/nanoBanana3UpsampleFal';
import {
    FAL_SAFETY_TOLERANCE_LABELS,
    FAL_SAFETY_TOLERANCE_OPTIONS,
    resolveFalSafetyTolerance,
} from '../../utils/falNanoBananaCommon';
import {
    buildTopazImageUpscaleInput,
    clampTopazBloomCreativity,
    getTopazImageFamily,
    normalizeTopazEnhancementStrength,
    resolveTopazImageApiPath,
    resolveTopazImageModel,
    TOPAZ_ENHANCEMENT_STRENGTHS,
    TOPAZ_IMAGE_FACTOR_CHOICES,
    TOPAZ_IMAGE_MODEL_GROUPS,
    TOPAZ_IMAGE_MODEL_OPTIONS,
} from '../../utils/topazUpscaleFal';
import { normalizeUpscaleFalChannel, resolveSoonFalUpscaleCredentials, UPSCALE_FAL_CHANNEL_OPTIONS } from '../../utils/soonFalUpscale';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { applyCanvasNodeCompactMediaFitLive } from '../../utils/canvasNodeMediaFitLive';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { parsePreviewSizeLabel } from './genImageVideo/utils/compactPreviewUtils';
import { stripOssImageProcessParams } from '../../utils/ossThumbLodUrl';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { CompactMediaResultToolbar } from './compactMedia/CompactMediaResultToolbar';
import { CompactMediaPreviewFailCard } from './compactMedia/CompactMediaPreviewFailCard';
import { getCompactMediaEmptyHint } from './compactMedia/compactMediaEmptyHint';
import { useCompactMediaResultActions } from './compactMedia/useCompactMediaResultActions';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function formatTopazSizeLabel(w: number, h: number): string {
    return `${Math.round(w)}×${Math.round(h)}`;
}

function preferTopazOriginalUrl(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const stripped = stripOssImageProcessParams(raw) || raw;
    // thumbnails/ → images/（常见 OSS 原图路径）
    return stripped.replace(/\/thumbnails\//i, '/images/');
}

/**
 * 探测原图像素尺寸。绝不把缩略图常见边长（≤560）当成真实分辨率写回。
 * 包边可用返回的 aspectFitDims（可能来自缩略图比例）。
 */
async function probeTopazMediaDimensions(
    urls: Array<string | null | undefined>,
    kind: 'image' | 'video',
): Promise<{ w: number; h: number; fromThumb?: boolean } | null> {
    const seen = new Set<string>();
    let thumbFallback: { w: number; h: number } | null = null;

    for (const raw of urls) {
        const url = String(raw || '').trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const candidates = [preferTopazOriginalUrl(url), url].filter(Boolean);
        for (const candidate of candidates) {
            if (seen.has(`probe:${candidate}`) && candidate !== url) continue;
            seen.add(`probe:${candidate}`);
            try {
                if (kind === 'image') {
                    const mapped = getOriginalDimensionsForDisplayUrl(candidate);
                    if (
                        mapped &&
                        mapped.width > 0 &&
                        mapped.height > 0 &&
                        !isLikelyOssThumbnailPixelSize(mapped.width, mapped.height)
                    ) {
                        return { w: mapped.width, h: mapped.height };
                    }
                }

                if (kind === 'video') {
                    const src = getVideoDisplayUrl(candidate) || candidate;
                    const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
                        const video = document.createElement('video');
                        video.preload = 'metadata';
                        video.muted = true;
                        const done = (value: { w: number; h: number } | null) => {
                            video.onloadedmetadata = null;
                            video.onerror = null;
                            video.removeAttribute('src');
                            try {
                                video.load();
                            } catch {
                                /* 探测结束即拆掉解码器，避免 4K 文件留在内存里 */
                            }
                            resolve(value);
                        };
                        video.onloadedmetadata = () => {
                            if (video.videoWidth > 0 && video.videoHeight > 0) {
                                done({ w: video.videoWidth, h: video.videoHeight });
                            } else {
                                done(null);
                            }
                        };
                        video.onerror = () => done(null);
                        video.src = src;
                    });
                    if (dims && !isLikelyOssThumbnailPixelSize(dims.w, dims.h)) return dims;
                    if (dims && !thumbFallback) thumbFallback = dims;
                    continue;
                }

                if (/^https?:\/\//i.test(candidate)) {
                    const httpDims = await probeHttpImageDimensions(candidate);
                    if (httpDims && httpDims.width > 0 && httpDims.height > 0) {
                        if (!isLikelyOssThumbnailPixelSize(httpDims.width, httpDims.height)) {
                            return { w: httpDims.width, h: httpDims.height };
                        }
                        if (!thumbFallback) {
                            thumbFallback = { w: httpDims.width, h: httpDims.height };
                        }
                    }
                }

                const imgDims = await new Promise<{ w: number; h: number } | null>((resolve) => {
                    const img = new Image();
                    img.onload = () => {
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                            resolve({ w: img.naturalWidth, h: img.naturalHeight });
                        } else {
                            resolve(null);
                        }
                    };
                    img.onerror = () => resolve(null);
                    img.src = candidate;
                });
                if (imgDims && !isLikelyOssThumbnailPixelSize(imgDims.w, imgDims.h)) return imgDims;
                if (imgDims && !thumbFallback) thumbFallback = imgDims;
            } catch {
                /* try next */
            }
        }
    }
    return thumbFallback ? { ...thumbFallback, fromThumb: true } : null;
}

function resolveTopazConnectedVideoInput(
    nodeId: string,
    connections: Connection[],
    nodes: CanvasNode[],
    fallbackUrl: string,
): { url: string; assetId?: string } {
    const conn = connections.find((c) => c.to === nodeId && (!c.inputType || c.inputType === 'default'));
    const upstream = conn ? nodes.find((n) => n.id === conn.from) : undefined;
    if (!upstream) return { url: fallbackUrl };

    const mediaType = upstream.settings?.mediaType as string | undefined;
    const isVideoUpstream =
        upstream.type === 'gen-video' ||
        upstream.type === 'video-input' ||
        (upstream.type === 'preview' && upstream.previewType === 'video') ||
        (upstream.type === 'input-image' && mediaType === 'video');

    const upstreamSettings = upstream.settings as
        | { _contentAssetId?: string; _localCacheAssetId?: string }
        | undefined;
    let assetId =
        resolveInputImageAssetIdForDownstream(upstream) ||
        upstream._contentAssetId ||
        upstreamSettings?._contentAssetId ||
        upstreamSettings?._localCacheAssetId;

    const fallback = String(fallbackUrl || '').trim();
    if (!isVideoUpstream && !isLikelyVideoRefUrl(fallback) && !fallback.startsWith(LOCAL_ASSET_REF_PREFIX)) {
        return { url: fallback, assetId };
    }

    const ossVideo =
        getCanvasNodeOssOriginalUrl(upstream, 'video') ||
        (upstream.type === 'input-image' ? deriveInputImageOssOriginalUrl(upstream) : undefined) ||
        (upstream.type === 'gen-video' || upstream.type === 'gen-image'
            ? getGenNodeOssOriginalUrl(upstream)
            : undefined);

    if (ossVideo && (isOssHostedVideoUrl(ossVideo) || isLikelyVideoRefUrl(ossVideo))) {
        return { url: ossVideo, assetId };
    }

    // 本地缓存：优先 local-asset 句柄（勿把封面/blob 交给 Fal；读盘走 assetId）
    const aid = String(assetId || '').trim();
    if (fallback.startsWith(LOCAL_ASSET_REF_PREFIX)) {
        return { url: fallback, assetId: aid || fallback.slice(LOCAL_ASSET_REF_PREFIX.length) };
    }
    if (aid) {
        return { url: `${LOCAL_ASSET_REF_PREFIX}${aid}`, assetId: aid };
    }
    return { url: fallback, assetId };
}

interface TopazUpscaleNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    getConnectedInputImages: (nodeId: string) => string[];
    generateId: () => string;
    globalApiKey?: string;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    enableGenerationNodeAnimation?: boolean;
    embedded?: boolean;
    setLightboxItem?: (item: LightboxItem) => void;
    setLightboxOpen?: React.Dispatch<React.SetStateAction<boolean>>;
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}

type FactorChoice = (typeof TOPAZ_IMAGE_FACTOR_CHOICES)[number];

const FRAME_INTERPOLATION_OPTIONS = [
    { value: 'none', label: '不补帧' },
    { value: 'hq', label: '高画质补帧' },
] as const;

function resolveTopazApiCredentials(mode: 'image' | 'video', globalApiKeyFallback = '') {
    const configId = mode === 'video' ? TOPAZ_UPSCALE_VIDEO_MODEL_ID : TOPAZ_UPSCALE_IMAGE_MODEL_ID;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(configId);
    return {
        configId,
        baseUrl,
        apiKey: apiConfigManager.getEffectiveApiKey(configId) || globalApiKeyFallback,
        falPrefix: getFalPrefix(baseUrl),
    };
}

/** FLUX 超分走同一套 Comfly /fal；Key 优先本项，缺省回退 Topaz 视频放大 */
function resolveFluxVideoUpscaleCredentials(globalApiKeyFallback = '') {
    const fluxKey = apiConfigManager.getEffectiveApiKey(FLUX_VIDEO_UPSCALE_MODEL_ID);
    const topazKey = apiConfigManager.getEffectiveApiKey(TOPAZ_UPSCALE_VIDEO_MODEL_ID);
    const apiKey = fluxKey || topazKey || globalApiKeyFallback;
    const configId = fluxKey ? FLUX_VIDEO_UPSCALE_MODEL_ID : TOPAZ_UPSCALE_VIDEO_MODEL_ID;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(configId);
    return {
        configId,
        baseUrl,
        apiKey,
        falPrefix: getFalPrefix(baseUrl),
    };
}

/** SeedVR2 走同一套 Comfly /fal；Key 优先本项，缺省回退 Topaz 图像放大 */
function resolveSeedvr2ImageUpscaleCredentials(globalApiKeyFallback = '') {
    const seedvrKey = apiConfigManager.getEffectiveApiKey(SEEDVR2_IMAGE_UPSCALE_MODEL_ID);
    const topazKey = apiConfigManager.getEffectiveApiKey(TOPAZ_UPSCALE_IMAGE_MODEL_ID);
    const apiKey = seedvrKey || topazKey || globalApiKeyFallback;
    const configId = seedvrKey ? SEEDVR2_IMAGE_UPSCALE_MODEL_ID : TOPAZ_UPSCALE_IMAGE_MODEL_ID;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(configId);
    return {
        configId,
        baseUrl,
        apiKey,
        falPrefix: getFalPrefix(baseUrl),
    };
}

/** Nano Banana 3 放大走同一套 Comfly /fal；Key 优先本项，缺省回退 Topaz 图像放大 */
function resolveNanoBanana3UpsampleCredentials(globalApiKeyFallback = '') {
    const ownKey = apiConfigManager.getEffectiveApiKey(NANO_BANANA_3_UPSAMPLE_MODEL_ID);
    const topazKey = apiConfigManager.getEffectiveApiKey(TOPAZ_UPSCALE_IMAGE_MODEL_ID);
    const apiKey = ownKey || topazKey || globalApiKeyFallback;
    const configId = ownKey ? NANO_BANANA_3_UPSAMPLE_MODEL_ID : TOPAZ_UPSCALE_IMAGE_MODEL_ID;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(configId);
    return {
        configId,
        baseUrl,
        apiKey,
        falPrefix: getFalPrefix(baseUrl),
    };
}

type VideoEnhanceProvider = 'topaz' | 'flux' | 'jimeng-cli' | 'runninghub';
type ImageEnhanceProvider = 'topaz' | 'seedvr2' | 'nano-banana-3' | 'jimeng-cli' | 'runninghub';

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

export const TopazUpscaleNodeInline: React.FC<TopazUpscaleNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    setConnections: _setConnections,
    getConnectedInputImages,
    generateId,
    globalApiKey = '',
    setHistory,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    onGenPromptPanelUiChange,
    enableGenerationNodeAnimation = true,
    embedded = false,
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
    const showGeneratingOverlay =
        isGenerating || Boolean(node.isGenerating) || progressFadeOut;

    useEffect(() => {
        const nowGenerating = isGenerating || Boolean(node.isGenerating);
        if (wasGeneratingRef.current && !nowGenerating) {
            setProgressFadeOut(true);
        }
        wasGeneratingRef.current = nowGenerating;
    }, [isGenerating, node.isGenerating]);
    const [error, setError] = useState<string | null>(null);
    const [isModelOpen, setIsModelOpen] = useState(false);
    const [isImageProviderOpen, setIsImageProviderOpen] = useState(false);
    const [isVideoModelOpen, setIsVideoModelOpen] = useState(false);
    const [isFrameInterpOpen, setIsFrameInterpOpen] = useState(false);
    const [displayInputUrl, setDisplayInputUrl] = useState<string | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [canvasZoom, setCanvasZoom] = useState(() => getLatestCanvasView().zoom || 1);
    const [resultDisplayUrl, setResultDisplayUrl] = useState<string | null>(null);
    const [resultIntrinsic, setResultIntrinsic] = useState<{ w: number; h: number } | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const settingsHostRef = useRef<HTMLDivElement | null>(null);
    const settingsCardRef = useRef<HTMLDivElement | null>(null);
    const settingsOpenRef = useRef(false);
    settingsOpenRef.current = settingsOpen;
    /** 勾选后：输入图/视频先上传图床（Cloudinary / 阿里云 OSS），以公网 URL 调用 Topaz API */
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
    const modelListRef = React.useRef<HTMLDivElement | null>(null);
    const imageProviderDropdownRef = React.useRef<HTMLDivElement | null>(null);
    const videoModelDropdownRef = React.useRef<HTMLDivElement | null>(null);
    const videoModelListRef = React.useRef<HTMLDivElement | null>(null);
    const frameInterpDropdownRef = React.useRef<HTMLDivElement | null>(null);
    const frameInterpListRef = React.useRef<HTMLDivElement | null>(null);

    const selectedModel = resolveTopazImageModel(node.settings?.topazModel);
    const selectedFactor: FactorChoice = Number(node.settings?.topazFactor) === 4 ? 4 : 2;
    const outputFormat = (node.settings?.topazFormat as 'jpeg' | 'png') || 'jpeg';
    const imageFamily = getTopazImageFamily(selectedModel);
    const bloomCreativity = clampTopazBloomCreativity(
        (node.settings as Record<string, unknown> | undefined)?.topazBloomCreativity,
    );
    const colorPreservation = Boolean(
        (node.settings as Record<string, unknown> | undefined)?.topazColorPreservation,
    );
    const redefinePrompt = String(
        (node.settings as Record<string, unknown> | undefined)?.topazRedefinePrompt || '',
    );
    const enhancementStrength = normalizeTopazEnhancementStrength(
        (node.settings as Record<string, unknown> | undefined)?.topazEnhancementStrength,
    );
    const imageEnhanceProviderRaw = String(
        (node.settings as Record<string, unknown> | undefined)?.imageEnhanceProvider ||
            (node.settings as Record<string, unknown> | undefined)?.topazProvider ||
            'topaz',
    );
    const imageEnhanceProvider: ImageEnhanceProvider =
        imageEnhanceProviderRaw === 'jimeng-cli' ? 'jimeng-cli' :
        imageEnhanceProviderRaw === 'runninghub' ? 'runninghub' :
        imageEnhanceProviderRaw === 'nano-banana-3' ? 'nano-banana-3' :
        imageEnhanceProviderRaw === 'seedvr2' || imageEnhanceProviderRaw === 'SeedVR2'
            ? 'seedvr2'
            : 'topaz';
    const upscaleFalChannel = normalizeUpscaleFalChannel(
        (node.settings as Record<string, unknown> | undefined)?.upscaleFalChannel,
    );
    const jimengUpscaleResolution = JIMENG_CLI_UPSCALE_RESOLUTIONS.find(
        (value) => value === String(node.settings?.jimengUpscaleResolution || '').toUpperCase(),
    ) || '4K';
    const seedvrUpscaleMode = normalizeSeedvr2UpscaleMode(
        (node.settings as Record<string, unknown> | undefined)?.seedvrUpscaleMode,
    );
    const seedvrUpscaleFactor = clampSeedvr2UpscaleFactor(
        (node.settings as Record<string, unknown> | undefined)?.seedvrUpscaleFactor ??
            (node.settings as Record<string, unknown> | undefined)?.topazFactor ??
            2,
    );
    const seedvrTargetResolution = normalizeSeedvr2TargetResolution(
        (node.settings as Record<string, unknown> | undefined)?.seedvrTargetResolution,
    );
    const seedvrNoiseScale = clampSeedvr2NoiseScale(
        (node.settings as Record<string, unknown> | undefined)?.seedvrNoiseScale,
    );
    const seedvrOutputFormat = normalizeSeedvr2OutputFormat(
        (node.settings as Record<string, unknown> | undefined)?.seedvrOutputFormat ??
            (node.settings as Record<string, unknown> | undefined)?.topazFormat,
    );
    const nb3Resolution = normalizeNanoBanana3UpsampleResolution(
        (node.settings as Record<string, unknown> | undefined)?.nb3UpsampleResolution,
    );
    const nb3OutputFormat = normalizeNanoBanana3UpsampleOutputFormat(
        (node.settings as Record<string, unknown> | undefined)?.nb3UpsampleOutputFormat,
    );
    const nb3SafetyTolerance = resolveFalSafetyTolerance(
        (node.settings as Record<string, unknown> | undefined)?.nb3UpsampleSafetyTolerance,
    );
    const seedvrSeedRaw = (node.settings as Record<string, unknown> | undefined)?.seedvrSeed;
    const seedvrSeed =
        seedvrSeedRaw === '' || seedvrSeedRaw == null ? '' : String(seedvrSeedRaw);
    const inputUrl = getConnectedInputImages(node.id)[0] || null;
    const connectedUpstreamInput = useMemo(() => {
        if (!inputUrl) return { url: null as string | null, assetId: undefined as string | undefined };
        const resolved = resolveTopazConnectedVideoInput(node.id, connections, nodes, inputUrl);
        return { url: resolved.url, assetId: resolved.assetId };
    }, [inputUrl, node.id, connections, nodes]);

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
    /** 用户在图片输入 HD 菜单中选择的模式；未设置时默认为图像（兼容旧画布） */
    const superResMode = (node.settings?.superResMode as 'image' | 'video') || 'image';
    const videoResolution = (node.settings?.videoResolution as string) || '1080P';
    const videoEnhanceProviderRaw = String(
        (node.settings as Record<string, unknown> | undefined)?.videoEnhanceProvider || 'topaz',
    );
    const videoEnhanceProvider: VideoEnhanceProvider =
        superResMode === 'video' && videoEnhanceProviderRaw === 'jimeng-cli'
            ? 'jimeng-cli'
            : superResMode === 'video' && videoEnhanceProviderRaw === 'runninghub'
            ? 'runninghub'
            : superResMode === 'video' && videoEnhanceProviderRaw === 'flux'
            ? 'flux'
            : 'topaz';
    const isJimengEnhance = (superResMode === 'video' ? videoEnhanceProvider : imageEnhanceProvider) === 'jimeng-cli';
    const jimengVideoModel = JIMENG_VIDEO_UPSCALE_MODELS.find(item => item.id === node.settings?.jimengVideoUpscaleModel) || JIMENG_VIDEO_UPSCALE_MODELS[0];
    const jimengVideoResolutions = jimengVideoUpscaleResolutions(jimengVideoModel.id);
    const jimengVideoResolution = jimengVideoResolutions.find(value => value === videoResolution) || '2K';
    useEffect(() => {
        if (!isJimengEnhance) return;
        setIsGenerating(Boolean(node.isGenerating));
        setError(node.errorMsg || null);
    }, [isJimengEnhance, node.isGenerating, node.errorMsg]);
    const frameInterpolationMode = (node.settings?.frameInterpolationMode as string) || 'none';
    const targetFps = Math.max(16, Math.min(60, Number(node.settings?.targetFps ?? 30)));
    const slowMotionFactor = (node.settings?.slowMotionFactor as string) || '1x';
    const topazVideoModel = resolveTopazVideoModel(
        (node.settings?.topazVideoModel as string) || 'Proteus',
    );
    const topazVideoLine = resolveTopazVideoLine(
        String((node.settings as Record<string, unknown> | undefined)?.topazVideoLine || ''),
        topazVideoModel,
    );
    const topazVideoModelsForLine = getTopazVideoModelsForLine(topazVideoLine);
    const topazSt = (node.settings as Record<string, unknown> | undefined) || {};
    const topazCreativePrompt = String(topazSt.topazCreativePrompt || topazSt.topazAstraPrompt || '');
    const topazCreativity = normalizeTopazVideoCreativity(
        topazSt.topazCreativity ?? topazSt.topazAstraCreativity,
    );
    const topazRealism = normalizeTopazVideoRealism(topazSt.topazRealism ?? topazSt.topazAstraRealism);
    const topazSharp = normalizeTopazVideoSharp(topazSt.topazSharp ?? topazSt.topazAstraSharp);
    const topazSoftness = normalizeTopazVideoSoftness(topazSt.topazSoftness);
    const fluxVideoModelRaw = String(
        (node.settings as Record<string, unknown> | undefined)?.fluxVideoModel || 'FLUX 3',
    );
    const fluxVideoModel = FLUX_VIDEO_UPSCALE_MODEL_OPTIONS.some((m) => m.api === fluxVideoModelRaw)
        ? fluxVideoModelRaw
        : 'FLUX 3';
    const fluxCreativity = normalizeFluxVideoUpscaleCreativity(
        (node.settings as Record<string, unknown> | undefined)?.fluxCreativity,
    );
    const fluxUpscalePrompt = String(
        (node.settings as Record<string, unknown> | undefined)?.fluxUpscalePrompt || '',
    );
    const fluxSafetyTolerance = normalizeFluxVideoUpscaleSafetyTolerance(
        (node.settings as Record<string, unknown> | undefined)?.fluxSafetyTolerance,
    );
    const fluxVideoResolution = normalizeFluxVideoUpscaleResolution(videoResolution);

    const setVideoEnhanceProvider = useCallback(
        (provider: VideoEnhanceProvider) => {
            const currentRes = String(node.settings?.videoResolution || '');
            const fluxOrTopazResOk = (FLUX_VIDEO_UPSCALE_RESOLUTIONS as readonly string[]).includes(
                currentRes,
            );
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    videoEnhanceProvider: provider,
                    ...(provider === 'jimeng-cli' && !jimengVideoResolutions.includes(currentRes)
                        ? { videoResolution: '2K' }
                        : {}),
                    ...(provider !== 'jimeng-cli' && !fluxOrTopazResOk
                        ? { videoResolution: '1080P' }
                        : {}),
                },
            });
            setIsVideoModelOpen(false);
            setIsFrameInterpOpen(false);
        },
        [node.id, node.settings, updateNode],
    );

    useEffect(() => {
        if (!inputUrl) {
            setDisplayInputUrl(null);
            return;
        }
        if (embedded) {
            // Embedded editors already supply an owned snapshot of the exact original.
            setDisplayInputUrl(inputUrl);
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
                    { mediaType: superResMode === 'video' ? 'video' : 'image' },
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
    }, [embedded, inputUrl, node.id, connections, nodes, superResMode]);

    useEffect(() => {
        const targetName = superResMode === 'video' ? '视频增强' : '图片增强';
        if (node.nodeName !== targetName) {
            updateNode(node.id, { nodeName: targetName });
        }
    }, [superResMode, node.id, node.nodeName, updateNode]);

    const isSelected = selectedNodeId === node.id;
    const resultContentRaw = typeof node.content === 'string' ? node.content.trim() : '';

    /** 视频增强结果：封面（轻壳/默认展示） */
    const videoPosterSrc = useMemo(() => {
        if (superResMode !== 'video') return '';
        const st = (node.settings || {}) as Record<string, unknown>;
        for (const raw of [
            (node as { videoPosterUrl?: string }).videoPosterUrl,
            st.videoPosterUrl,
            st[OSS_THUMBNAIL_URL_SETTING_KEY],
            st._canvasDisplayPreviewUrl,
            resultContentRaw,
        ]) {
            const u = String(raw || '').trim();
            if (u && isLikelyImageDisplayUrl(u) && !isLikelyVideoDisplayUrl(u)) return u;
        }
        return '';
    }, [superResMode, node, resultContentRaw]);

    /** 视频增强结果：可播地址（悬停/选中播放） */
    const videoPlaybackSrc = useMemo(() => {
        if (superResMode !== 'video') return '';
        const st = (node.settings || {}) as Record<string, unknown>;
        const generated = Array.isArray(st.generatedImages)
            ? (st.generatedImages as Array<{ fullUrl?: string; url?: string }>)[0]
            : undefined;
        for (const raw of [
            st._localVideoPlaybackUrl,
            st._ossRemoteUrl,
            generated?.fullUrl,
            generated?.url,
            (node as { selectedPreviewVideo?: string }).selectedPreviewVideo,
            resultContentRaw,
        ]) {
            const u = String(raw || '').trim();
            if (!u) continue;
            if (isLikelyVideoDisplayUrl(u) || isLikelyVideoRefUrl(u) || isOssHostedVideoUrl(u)) {
                return getVideoDisplayUrl(u) || u;
            }
            if (isTauriAssetProtocolUrl(u) && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u)) {
                return u;
            }
        }
        return '';
    }, [superResMode, node, resultContentRaw]);

    const playVideoSrc =
        superResMode === 'video'
            ? videoPlaybackSrc ||
              (resultDisplayUrl && isLikelyVideoDisplayUrl(resultDisplayUrl)
                  ? getVideoDisplayUrl(resultDisplayUrl) || resultDisplayUrl
                  : '')
            : '';
    const isVideoResultPlayable = superResMode === 'video' && Boolean(playVideoSrc);
    const [readyVideo, setReadyVideo] = useState<HTMLVideoElement | null>(null);
    const pointerOnNode = useCanvasNodePointerHover(node.id, isVideoResultPlayable && !embedded);
    const { mounted: hoverVideoMounted, playing: hoverVideoPlaying } = useCanvasHoverPlayback(
        node.id,
        pointerOnNode && isVideoResultPlayable && !embedded,
    );
    const selectedPlaybackOwned = useCanvasSelectedPlayback(
        node.id,
        isVideoResultPlayable && isSelected,
    );
    const shouldMountVideoPlayer =
        isVideoResultPlayable && (hoverVideoMounted || selectedPlaybackOwned);
    const hasVideoFrame = Boolean(
        readyVideo?.isConnected &&
            readyVideo.getAttribute('src') === playVideoSrc &&
            readyVideo.readyState >= 2,
    );

    const resultPreviewUrl =
        superResMode === 'video'
            ? playVideoSrc || resultDisplayUrl || videoPosterSrc || ''
            : resultDisplayUrl || '';
    const hasResultPreview = Boolean(resultDisplayUrl || videoPosterSrc || videoPlaybackSrc);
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
        resultUrl: resultPreviewUrl,
        mediaType: superResMode === 'video' ? 'video' : 'image',
        onDownloadSelected,
        setLightboxItem,
        setLightboxOpen,
    });

    const openSettingsPanel = useCallback(() => {
        if (!embedded) {
            selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, { forceSingle: true });
            setGenPromptPanelOpen(node.id, true);
            onGenPromptPanelUiChange?.(node.id, true);
        }
        setSettingsOpen(true);
    }, [embedded, node.id, onGenPromptPanelUiChange, setSelectedNodeId, setSelectedNodeIds]);

    const closeSettingsPanel = useCallback(() => {
        setSettingsOpen(false);
        if (!embedded) {
            setGenPromptPanelOpen(node.id, false);
            onGenPromptPanelUiChange?.(node.id, false);
        }
        setIsModelOpen(false);
        setIsImageProviderOpen(false);
        setIsVideoModelOpen(false);
        setIsFrameInterpOpen(false);
    }, [embedded, node.id, onGenPromptPanelUiChange]);

    const wasSelectedRef = useRef(false);
    useEffect(() => {
        if (isSelected && !wasSelectedRef.current) {
            openSettingsPanel();
        } else if (!isSelected && settingsOpenRef.current) {
            closeSettingsPanel();
        }
        wasSelectedRef.current = isSelected;
        // 仅跟随选中边沿；避免 click-outside 关闭后因 callback 身份变化被重新打开
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional edge trigger
    }, [isSelected]);

    useEffect(() => {
        return () => {
            if (embedded) return;
            setGenPromptPanelOpen(node.id, false);
            onGenPromptPanelUiChange?.(node.id, false);
        };
    }, [embedded, node.id, onGenPromptPanelUiChange]);

    useEffect(() => {
        if (embedded) return;
        setCanvasZoom(getLatestCanvasView().zoom || 1);
        return subscribeCanvasView((view) => {
            setCanvasZoom(view.zoom || 1);
        });
    }, [embedded]);

    useEffect(() => {
        if (!settingsOpen || embedded) return;
        const onDown = (e: MouseEvent) => {
            const t = e.target as Node | null;
            if (!t) return;
            if (rootRef.current?.contains(t)) return;
            if (settingsHostRef.current?.contains(t)) return;
            // RoundedSelect renders its options in a portal outside the settings card.
            if (t instanceof Element && t.closest('.rounded-select-menu') && settingsHostRef.current?.querySelector('.rounded-select [aria-expanded="true"]')) return;
            closeSettingsPanel();
        };
        window.addEventListener('mousedown', onDown, true);
        return () => window.removeEventListener('mousedown', onDown, true);
    }, [embedded, settingsOpen, closeSettingsPanel]);

    const settingsBoundary = useFloatingPromptPanelBoundary({
        hostRef: settingsHostRef,
        open: settingsOpen && !embedded,
        zoom: canvasZoom,
        remeasureKey: `${settingsOpen}:${superResMode}:${videoEnhanceProvider}:${imageEnhanceProvider}:${seedvrUpscaleMode}:${topazVideoLine}:${topazVideoModel}`,
        stabilizeNodeId: node.id,
    });
    // 与绘画提示词浮层一致：1/zoom 同帧直写，避免 React commit 落后导致缩放抖动
    useApplyCanvasLockedUiScale(settingsCardRef, '50% 0%', settingsOpen && !embedded);

    const applyResultMediaFit = useCallback(
        (mw: number, mh: number) => {
            if (!(mw > 0) || !(mh > 0)) return;
            setResultIntrinsic({ w: mw, h: mh });
            // 强制按素材比例改框，忽略残留 hasCustomSize（增强节点回传应自动包边）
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

    // 结果预览：解析 content_ref / 本地缓存，并做智适应包边（优先原图像素，避免缩略图方图）
    useEffect(() => {
        if (!resultContentRaw) {
            setResultDisplayUrl(null);
            setResultIntrinsic(null);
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
            if (cancelled) return;
            setResultDisplayUrl(url);

            const settings = (node.settings || {}) as Record<string, unknown>;
            const cached = parsePreviewSizeLabel(settings.previewActualSize);
            if (cached && !isLikelyOssThumbnailPixelSize(cached.w, cached.h)) {
                applyResultMediaFit(cached.w, cached.h);
                return;
            }

            const generated = Array.isArray(settings.generatedImages)
                ? (settings.generatedImages as Array<{ fullUrl?: string }>)[0]
                : undefined;
            const originalCandidates = [
                settings._ossRemoteUrl,
                settings.previewOssRemoteUrl,
                generated?.fullUrl,
                getGenNodeOssOriginalUrl(node),
                getCanvasNodeOssOriginalUrl(node, superResMode === 'video' ? 'video' : 'image'),
                url,
            ];
            const dims = await probeTopazMediaDimensions(
                originalCandidates.map((v) => (typeof v === 'string' ? v : '')),
                superResMode === 'video' ? 'video' : 'image',
            );
            if (cancelled || !dims) return;
            // 缩略图像素也可用于包边比例；分辨率文案仅写真实原图像素
            applyResultMediaFit(dims.w, dims.h);
            if (!dims.fromThumb) {
                const sizeLabel = formatTopazSizeLabel(dims.w, dims.h);
                if (String(settings.previewActualSize || '') !== sizeLabel) {
                    updateNode(node.id, {
                        settings: {
                            ...settings,
                            previewActualSize: sizeLabel,
                            previewSize: sizeLabel,
                            hasCustomSize: undefined,
                        },
                    });
                }
            } else if (cached && isLikelyOssThumbnailPixelSize(cached.w, cached.h)) {
                // 清掉误写入的缩略图分辨率（如 512×286）
                updateNode(node.id, {
                    settings: {
                        ...settings,
                        previewActualSize: undefined,
                        previewSize: undefined,
                    },
                });
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        applyResultMediaFit,
        node.id,
        node.settings,
        resultContentRaw,
        superResMode,
        updateNode,
    ]);

    useEffect(() => {
        if (!isModelOpen) return;
        const onDown = () => setIsModelOpen(false);
        window.addEventListener('mousedown', onDown);
        return () => window.removeEventListener('mousedown', onDown);
    }, [isModelOpen]);

    useEffect(() => {
        if (!isImageProviderOpen) return;
        const onDown = (e: MouseEvent) => {
            const el = imageProviderDropdownRef.current;
            if (el && !el.contains(e.target as Node)) setIsImageProviderOpen(false);
        };
        window.addEventListener('mousedown', onDown);
        return () => window.removeEventListener('mousedown', onDown);
    }, [isImageProviderOpen]);

    useEffect(() => {
        if (!isVideoModelOpen) return;
        const onDown = (e: MouseEvent) => {
            const el = videoModelDropdownRef.current;
            if (el && !el.contains(e.target as Node)) setIsVideoModelOpen(false);
        };
        window.addEventListener('mousedown', onDown);
        return () => window.removeEventListener('mousedown', onDown);
    }, [isVideoModelOpen]);

    useEffect(() => {
        if (!isFrameInterpOpen) return;
        const onDown = (e: MouseEvent) => {
            const el = frameInterpDropdownRef.current;
            if (el && !el.contains(e.target as Node)) setIsFrameInterpOpen(false);
        };
        window.addEventListener('mousedown', onDown);
        return () => window.removeEventListener('mousedown', onDown);
    }, [isFrameInterpOpen]);

    useEffect(() => {
        if (!isModelOpen || !modelListRef.current) return;
        const el = modelListRef.current;
        const onWheel = (event: WheelEvent) => {
            // 鼠标在模型列表上时，滚轮只用于列表滚动，不触发画布缩放
            event.preventDefault();
            event.stopPropagation();
            el.scrollTop += event.deltaY;
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            el.removeEventListener('wheel', onWheel);
        };
    }, [isModelOpen]);

    useEffect(() => {
        if (!isVideoModelOpen || !videoModelListRef.current) return;
        const el = videoModelListRef.current;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            event.stopPropagation();
            el.scrollTop += event.deltaY;
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            el.removeEventListener('wheel', onWheel);
        };
    }, [isVideoModelOpen]);

    useEffect(() => {
        if (!isFrameInterpOpen || !frameInterpListRef.current) return;
        const el = frameInterpListRef.current;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            event.stopPropagation();
            el.scrollTop += event.deltaY;
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            el.removeEventListener('wheel', onWheel);
        };
    }, [isFrameInterpOpen]);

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

    const handleGenerateImage = useCallback(async () => {
        if (!inputUrl) {
            setError('请先连接输入图片');
            return;
        }
        const isSeedvr = imageEnhanceProvider === 'seedvr2';
        const isNb3 = imageEnhanceProvider === 'nano-banana-3';
        const isJimeng = imageEnhanceProvider === 'jimeng-cli';
        const rhTool = imageEnhanceProvider === 'runninghub' ? resolveRunningHubTool('imageUpscale', String(node.settings?.rhToolModel || '')) : undefined;
        const useSoonFal = !isJimeng && !rhTool && upscaleFalChannel === 'soon';
        const { apiKey: topazApiKey, falPrefix } = isJimeng ? { apiKey: '', falPrefix: '' } : rhTool
            ? { apiKey: resolveRunningHubToolKey(rhTool.id), falPrefix: '' }
            : useSoonFal
            ? resolveSoonFalUpscaleCredentials()
            : isSeedvr
            ? resolveSeedvr2ImageUpscaleCredentials(globalApiKey)
            : isNb3
            ? resolveNanoBanana3UpsampleCredentials(globalApiKey)
            : resolveTopazApiCredentials('image', globalApiKey);
        if (!isJimeng && !topazApiKey) {
            setError(
                rhTool ? '请先在「模型接口配置」中为 RunningHub 模型填写 API Key（企业级-共享）' : useSoonFal
                    ? '请先在 API 设置中配置 Soon 渠道 Key（建议同步 fal 分组密钥）'
                    : isSeedvr
                    ? '请先在「模型接口配置」→ 图像 中为 Topaz图像放大 或 SeedVR2图像放大 填写 API Key'
                    : isNb3
                    ? '请先在「模型接口配置」→ 图像 中为 Topaz图像放大 或 Nano Banana 3 放大 - Fal 填写 API Key'
                    : '请先在「模型接口配置」→ 图像 中为 Topaz图像放大 填写 API Key',
            );
            return;
        }
        setError(null);
        setProgressFadeOut(false);
        setIsGenerating(true);
        updateNode(node.id, { isGenerating: true, errorMsg: '', settings: {
            ...nodeSettingsRef.current, jimengSubmitId: undefined, jimengPending: false,
        } });
        const startedAt = Date.now();
        const historyId = setHistory ? generateId() : '';
        const modelLabel = TOPAZ_IMAGE_MODEL_OPTIONS.find((m) => m.value === selectedModel)?.label || selectedModel;
        const seedvrPrompt =
            seedvrUpscaleMode === 'target'
                ? `SeedVR2 高清放大 ${seedvrTargetResolution}`
                : `SeedVR2 高清放大 ${seedvrUpscaleFactor}x`;
        if (setHistory) {
            const pendingItem: HistoryItem = {
                id: historyId,
                url: '',
                type: 'image',
                prompt: rhTool ? `RunningHub ${rhTool.label}` : isJimeng ? `即梦智能超清 ${jimengUpscaleResolution}` : isSeedvr ? seedvrPrompt : isNb3 ? `Nano Banana 3 放大 ${nb3Resolution}` : `Topaz 高清放大 ${selectedFactor}x`,
                time: new Date().toLocaleTimeString(),
                status: 'generating',
                progress: 5,
                modelName: (rhTool ? `${rhTool.label} · RH` : isJimeng ? '即梦智能超清（CLI）' : isSeedvr ? 'SeedVR2' : isNb3 ? 'Nano Banana 3 Upsample' : `Topazlabs / ${modelLabel}`) + (useSoonFal ? ' · Soon' : ''),
                ...(isJimeng ? { apiConfig: { modelId: 'jimeng-cli-upscale', baseUrl: JIMENG_CLI_BUILTIN_PROXY_URL, apiKey: 'jimeng-cli' }, jimengStatus: { message: '正在准备超清原图' } } : {}),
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
                { assetId: connectedUpstreamInput.assetId, mediaType: 'image' },
            );
            if (!requestImageUrl) throw new Error('无法读取输入原图');
            let imageUrls: string[];
            if (rhTool) {
                imageUrls = (await runRunningHubTask({ modelId: rhTool.id, apiKey: topazApiKey, prompt: '', images: [requestImageUrl],
                    resolution: resolveRunningHubToolResolution(rhTool, String(node.settings?.rhToolResolution || '')),
                    onQueued: (taskId) => setHistory?.((prev) => prev.map((h) => h.id === historyId ? { ...h, remoteTaskId: taskId } : h)),
                })).map((item) => item.url);
            } else if (isJimeng) {
                imageUrls = await runJimengCliImageUpscale({
                    image: requestImageUrl,
                    assetId: connectedUpstreamInput.assetId,
                    resolution: jimengUpscaleResolution,
                    onSubmitted: (submitId) => {
                        const settings = { ...nodeSettingsRef.current, jimengSubmitId: submitId, jimengKind: 'image', jimengPending: true };
                        nodeSettingsRef.current = settings;
                        updateNode(node.id, { settings });
                        setHistory?.((prev) => prev.map((h) => h.id === historyId ? { ...h, remoteTaskId: submitId } : h));
                    },
                    onProgress: (message) => {
                        setHistory?.((prev) => prev.map((h) => h.id === historyId ? { ...h, jimengStatus: { message, checkedAt: Date.now() } } : h));
                        updateNode(node.id, { settings: { ...nodeSettingsRef.current, progressMessage: message } });
                    },
                });
            } else {
                if (useOssForApi) {
                    const { resolveGenReferenceUrlsForApi } = await import('../../utils/agentAliyunOssMedia');
                    [requestImageUrl] = await resolveGenReferenceUrlsForApi([requestImageUrl], {
                        useOss: true,
                        metaByIndex: [{ type: 'image', assetId: connectedUpstreamInput.assetId }],
                    });
                } else if (!requestImageUrl.startsWith('data:image/') && !isRemoteHttpUrl(requestImageUrl)) {
                    // 本地缓存：asset.localhost / blob / local-asset 等 Fal 云端无法下载，物化为 data URI
                    if (requestImageUrl.startsWith('blob:') || isTauriAssetProtocolUrl(requestImageUrl)) {
                        requestImageUrl = await blobUrlToDataUrl(requestImageUrl);
                    } else {
                        const { resolveImageUrlForFalApi } = await import('../../utils/falComflyApi');
                        requestImageUrl = await resolveImageUrlForFalApi(requestImageUrl);
                    }
                }

                const modelPath = isSeedvr
                    ? SEEDVR2_IMAGE_UPSCALE_API_PATH
                    : isNb3
                    ? NANO_BANANA_3_UPSAMPLE_API_PATH
                    : resolveTopazImageApiPath(selectedModel);
                const submitUrl = `${falPrefix}/${modelPath}`;
                const body = isNb3
                    ? buildNanoBanana3UpsampleInput({
                        imageUrls: [requestImageUrl],
                        resolution: nb3Resolution,
                        outputFormat: nb3OutputFormat,
                        safetyTolerance: nb3SafetyTolerance,
                        syncMode: false,
                    })
                    : isSeedvr
                    ? buildSeedvr2ImageUpscaleInput({
                        imageUrl: requestImageUrl,
                        upscaleMode: seedvrUpscaleMode,
                        upscaleFactor: seedvrUpscaleFactor,
                        targetResolution: seedvrTargetResolution,
                        noiseScale: seedvrNoiseScale,
                        outputFormat: seedvrOutputFormat,
                        seed: normalizeSeedvr2Seed(seedvrSeed),
                    })
                    : buildTopazImageUpscaleInput({
                        imageUrl: requestImageUrl,
                        model: selectedModel,
                        upscaleFactor: selectedFactor,
                        outputFormat,
                        bloomCreativity,
                        colorPreservation,
                        redefinePrompt,
                        enhancementStrength,
                    });
                const submitResp = await fetchWithTauriProxy(submitUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${topazApiKey}`,
                    },
                    body: JSON.stringify(body),
                });
                const submitData = await submitResp.json() as Record<string, any>;
                if (!submitResp.ok) throw new Error(String(submitData?.error || submitData?.message || '提交失败'));

                imageUrls = await pollFalUntilImages({
                    falPrefix,
                    apiKey: topazApiKey,
                    modelPath,
                    submitData,
                });
            }
            const resultUrl = String(imageUrls[0] || '');
            if (!resultUrl) throw new Error('未获取到高清结果');
            const taskRefId = historyId || `topaz_img_${generateId()}`;
            const {
                tryResolveGenResultForGlobalOss,
                buildHistoryItemPatchFromGlobalOss,
            } = await import('../../utils/globalOssMaterial');
            const ossPack = await tryResolveGenResultForGlobalOss([resultUrl], taskRefId, false);
            let resultAssetId = `topaz_img_${generateId()}`;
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
            // displayUrl 可能是预览缩略图：优先用 mapped 原尺寸 / resultUrl 原图
            const resultDims = await probeTopazMediaDimensions(
                [displayUrl, resultUrl, ossPack?.remoteUrls?.[0]],
                'image',
            );
            const sizeLabel =
                resultDims && !resultDims.fromThumb
                    ? formatTopazSizeLabel(resultDims.w, resultDims.h)
                    : undefined;
            updateNode(node.id, {
                content: displayUrl,
                _contentAssetId: ossPack ? undefined : resultAssetId,
                isGenerating: false,
                errorMsg: '',
                settings: {
                    ...nodeSettingsRef.current,
                    jimengPending: false,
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
            if (resultDims) {
                applyResultMediaFit(resultDims.w, resultDims.h);
            }

            if (setHistory) {
                setHistory((prev) => prev.map((h) => (
                    h.id === historyId
                        ? {
                            ...h,
                            url: resultUrl,
                            status: 'completed',
                            progress: 100,
                            durationMs: Math.max(0, Date.now() - startedAt),
                            generationTime: `${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
                            errorMsg: '',
                            _assetId: ossPack ? h._assetId : resultAssetId,
                            ...historyCloudPatch,
                        }
                        : h
                )));
            }
            if (!ossPack && historyId) {
                void import('../../utils/historyOssBackup')
                    .then(({ scheduleHistoryOssAutoUpload }) => scheduleHistoryOssAutoUpload(historyId, [resultAssetId]))
                    .catch(() => {});
            }
        } catch (e) {
            const errMsg = e instanceof Error ? e.message : '高清放大失败';
            setError(errMsg);
            if (e instanceof JimengCliPendingError) {
                updateNode(node.id, { isGenerating: false, errorMsg: errMsg,
                    settings: { ...nodeSettingsRef.current, jimengSubmitId: e.submitId, jimengPending: true } });
                setHistory?.((prev) => prev.map((h) => h.id === historyId
                    ? { ...h, status: 'generating', remoteTaskId: e.submitId, errorMsg: errMsg, jimengStatus: { message: errMsg, checkedAt: Date.now() } } : h));
                return;
            }
            updateNode(node.id, { isGenerating: false, errorMsg: errMsg,
                ...(isJimeng ? { settings: { ...nodeSettingsRef.current, jimengPending: false } } : {}) });
            if (setHistory && historyId) {
                setHistory((prev) => prev.map((h) => (
                    h.id === historyId
                        ? { ...h, status: 'failed', progress: 0, errorMsg: errMsg }
                        : h
                )));
            }
        } finally {
            setIsGenerating(false);
        }
    }, [
        applyResultMediaFit,
        imageEnhanceProvider,
        upscaleFalChannel,
        jimengUpscaleResolution,
        inputUrl,
        globalApiKey,
        bloomCreativity,
        colorPreservation,
        redefinePrompt,
        enhancementStrength,
        selectedFactor,
        selectedModel,
        outputFormat,
        seedvrNoiseScale,
        seedvrOutputFormat,
        seedvrSeed,
        seedvrTargetResolution,
        seedvrUpscaleFactor,
        seedvrUpscaleMode,
        nb3Resolution,
        nb3OutputFormat,
        nb3SafetyTolerance,
        updateNode,
        node.id,
        node.width,
        node.settings,
        nodes,
        setNodes,
        generateId,
        setHistory,
        connectedUpstreamInput.assetId,
        connections,
    ]);

    const pickVideoUrl = (obj: Record<string, unknown>): string =>
        String(
            (obj?.video as { url?: string } | undefined)?.url ||
                (obj?.output as { video?: { url?: string } } | undefined)?.video?.url ||
                (obj?.data as { video?: { url?: string } } | undefined)?.video?.url ||
                obj?.video_url ||
                obj?.url ||
                '',
        );

    const handleGenerateVideo = useCallback(async () => {
        if (!inputUrl) {
            setError('请先连接输入视频');
            return;
        }
        const isFlux = videoEnhanceProvider === 'flux';
        const isJimeng = videoEnhanceProvider === 'jimeng-cli';
        const rhTool = videoEnhanceProvider === 'runninghub' ? resolveRunningHubTool('videoUpscale', String(node.settings?.rhToolModel || '')) : undefined;
        if (isJimeng && nodeSettingsRef.current?.jimengPending) {
            setError('即梦超清任务尚未结束，请在历史记录中刷新原任务');
            return;
        }
        const { apiKey: topazApiKey, falPrefix, baseUrl } = isJimeng ? { apiKey: '', falPrefix: '', baseUrl: '' } : rhTool
            ? { apiKey: resolveRunningHubToolKey(rhTool.id), falPrefix: '', baseUrl: '' }
            : isFlux
            ? resolveFluxVideoUpscaleCredentials(globalApiKey)
            : resolveTopazApiCredentials('video', globalApiKey);
        if (!isJimeng && !topazApiKey) {
            setError(
                rhTool ? '请先在「模型接口配置」中为 RunningHub 模型填写 API Key（企业级-共享）' : isFlux
                    ? '请先在「模型接口配置」→ 视频 中为 Topaz视频放大 或 FLUX 超分 填写 API Key'
                    : '请先在「模型接口配置」→ 视频 中为 Topaz视频放大 填写 API Key',
            );
            return;
        }
        setError(null);
        setProgressFadeOut(false);
        setIsGenerating(true);
        nodeSettingsRef.current = { ...nodeSettingsRef.current, jimengSubmitId: undefined, jimengPending: false, progressMessage: '' };
        updateNode(node.id, { isGenerating: true, errorMsg: '', settings: nodeSettingsRef.current });
        const startedAt = Date.now();
        const historyId = setHistory ? generateId() : '';
        if (setHistory) {
            const pendingItem: HistoryItem = {
                id: historyId,
                url: '',
                type: 'video',
                prompt: rhTool ? `RunningHub ${rhTool.label}` : isJimeng ? `${jimengVideoModel.label} ${jimengVideoResolution}` : isFlux
                    ? `FLUX 超分 ${fluxVideoResolution}`
                    : `Topaz 视频高清 ${videoResolution}`,
                time: new Date().toLocaleTimeString(),
                status: 'generating',
                progress: 5,
                modelName: rhTool ? `${rhTool.label} · RH` : isJimeng ? '即梦视频智能超清（CLI）' : isFlux ? `FLUX 超分 / ${fluxVideoModel}` : `Topazlabs / ${topazVideoModel}`,
                ...(isJimeng ? { apiConfig: { modelId: 'jimeng-cli-video-upscale', baseUrl: JIMENG_CLI_BUILTIN_PROXY_URL, apiKey: 'jimeng-cli' }, jimengStatus: { message: '正在准备超清原视频' } } : {}),
                sourceNodeId: node.id,
                startTime: startedAt,
            };
            setHistory((prev) => [pendingItem, ...(isGlobalOssUploadEnabled() ? prev : prev.slice(0, 99))]);
        }

        try {
            const useOssForApi =
                Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss) ||
                isGlobalOssUploadEnabled();
            const { url: resolvedVideoUrl, assetId: upstreamAssetId } = resolveTopazConnectedVideoInput(
                node.id,
                connections,
                nodes,
                inputUrl,
            );
            let requestVideoUrl = resolvedVideoUrl;
            if (requestVideoUrl.startsWith('content_ref:')) {
                await contentStore.init();
                const contentId = contentStore.extractId(requestVideoUrl);
                const resolved = await contentStore.get(contentId);
                if (!resolved) throw new Error('无法读取输入视频');
                requestVideoUrl = resolved;
            }
            let resultUrl = '';
            if (rhTool) {
                const rhResolution = resolveRunningHubToolResolution(rhTool, String(node.settings?.rhToolResolution || ''));
                const sized = isRunningHubSizedTool(rhTool)
                    ? runningHubOutputSize(rhResolution, await probeTopazMediaDimensions([requestVideoUrl, displayInputUrl], 'video'))
                    : undefined;
                const results = await runRunningHubTask({ modelId: rhTool.id, apiKey: topazApiKey, prompt: '', videos: [requestVideoUrl],
                    resolution: rhResolution, overrides: sized,
                    onQueued: (taskId) => setHistory?.((prev) => prev.map((h) => h.id === historyId ? { ...h, remoteTaskId: taskId } : h)),
                });
                resultUrl = (results.find((item) => /^(mp4|mov|webm)$/i.test(item.outputType || '') || /\.(mp4|mov|webm)(?:[?#]|$)/i.test(item.url)) || results[0]).url;
            } else if (isJimeng) {
                [resultUrl] = await runJimengCliVideoUpscale({
                    video: requestVideoUrl, assetId: upstreamAssetId, resolution: jimengVideoResolution, model: jimengVideoModel.id,
                    onSubmitted: (submitId) => {
                        const settings = { ...nodeSettingsRef.current, jimengSubmitId: submitId, jimengKind: 'video', jimengPending: true };
                        nodeSettingsRef.current = settings;
                        updateNode(node.id, { settings });
                        setHistory?.((prev) => prev.map((h) => h.id === historyId ? { ...h, remoteTaskId: submitId } : h));
                    },
                    onProgress: (message) => {
                        setHistory?.((prev) => prev.map((h) => h.id === historyId ? { ...h, jimengStatus: { message, checkedAt: Date.now() } } : h));
                        updateNode(node.id, { settings: { ...nodeSettingsRef.current, progressMessage: message } });
                    },
                });
            } else {
                if (useOssForApi) {
                    const { resolveGenReferenceUrlsForApi } = await import('../../utils/agentAliyunOssMedia');
                    [requestVideoUrl] = await resolveGenReferenceUrlsForApi([requestVideoUrl], {
                        useOss: true,
                        metaByIndex: [{ type: 'video', assetId: upstreamAssetId }],
                    });
                } else if (requestVideoUrl && !isRemoteHttpUrl(requestVideoUrl)) {
                    // 本地缓存：勿 fetch(local-asset://)，走读盘 + 中转站 /v1/upload 拿公网 URL
                    const { resolveChatReferenceVideoUrlForApi } = await import('../../utils/agentAliyunOssMedia');
                    requestVideoUrl = await resolveChatReferenceVideoUrlForApi(requestVideoUrl, {
                        useOss: false,
                        apiKey: topazApiKey,
                        baseUrl,
                        assetId: upstreamAssetId,
                    });
                }

                const looksLikeUploadedOrHostedVideo =
                    isLikelyVideoRefUrl(requestVideoUrl) ||
                    isOssHostedVideoUrl(requestVideoUrl) ||
                    (isRemoteHttpUrl(requestVideoUrl) &&
                        !/\/thumbnails\//i.test(requestVideoUrl) &&
                        !/\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(requestVideoUrl));
                if (!looksLikeUploadedOrHostedVideo) {
                    throw new Error('请先连接有效视频素材（当前连线可能是图片或视频封面）');
                }

                const upscaleMap: Record<string, number> = { '720P': 1, '1080P': 1, '2K': 2, '4K': 4 };
                const upscale_factor = upscaleMap[videoResolution] ?? 1;
                const slowFactorMap: Record<string, number> = { '1x': 1, '2x': 2, '3x': 3, '5x': 5 };
                const slowFactor = slowFactorMap[slowMotionFactor] ?? 1;
                const effectiveTargetFps = Math.max(16, Math.min(60, Math.round(targetFps * slowFactor)));
                let body: Record<string, unknown>;
                let modelPath = FLUX_VIDEO_UPSCALE_API_PATH;
                if (isFlux) {
                    const sourceDims = await probeTopazMediaDimensions(
                        [requestVideoUrl, displayInputUrl],
                        'video',
                    );
                    body = buildFluxVideoUpscaleInput({
                        videoUrl: requestVideoUrl,
                        upscaleFactor: mapFluxVideoUpscaleFactor(
                            fluxVideoResolution,
                            sourceDims?.w,
                            sourceDims?.h,
                        ),
                        creativity: fluxCreativity,
                        prompt: fluxUpscalePrompt,
                        safetyTolerance: fluxSafetyTolerance,
                    });
                } else {
                    body = buildTopazVideoUpscaleInput({
                        videoUrl: requestVideoUrl,
                        model: topazVideoModel,
                        upscaleFactor: upscale_factor,
                        targetFps: frameInterpolationMode !== 'none' ? effectiveTargetFps : undefined,
                        astraCreativity: topazCreativity,
                        astraPrompt: topazCreativePrompt,
                        astraRealism: topazSt.topazRealism ?? topazSt.topazAstraRealism,
                        astraSharp: topazSt.topazSharp ?? topazSt.topazAstraSharp ?? TOPAZ_VIDEO_SHARP_DEFAULT,
                        softness: topazSoftness,
                        compression: topazSt.compression,
                        noise: topazSt.noise,
                        halo: topazSt.halo,
                        grain: topazSt.grain,
                        recoverDetail: topazSt.recoverDetail,
                    });
                    modelPath = resolveTopazVideoApiPath(topazVideoModel);
                }
                const submitUrl = `${falPrefix}/${modelPath}`;
                const submitResp = await fetchWithTauriProxy(submitUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${topazApiKey}`,
                    },
                    body: JSON.stringify(body),
                });
                const submitData = (await submitResp.json()) as Record<string, unknown>;
                if (!submitResp.ok) throw new Error(String(submitData?.error || submitData?.message || '提交失败'));

                resultUrl = pickVideoUrl(submitData);
                if (isFlux) {
                    resultUrl = await pollFalUntilVideo({
                        falPrefix,
                        apiKey: topazApiKey,
                        modelPath,
                        submitData,
                    });
                } else {
                    const requestId = String(submitData?.request_id || submitData?.requestId || '');
                    const responseUrl = normalizeFalRequestUrl(
                        String(submitData?.response_url || (submitData?.data as Record<string, unknown> | undefined)?.response_url || ''),
                        falPrefix,
                    );
                    let pollUrl = normalizeFalRequestUrl(String(submitData?.status_url || ''), falPrefix);
                    if (!pollUrl && responseUrl) pollUrl = `${responseUrl}/status`;
                    if (!pollUrl && requestId) pollUrl = `${falPrefix}/${modelPath}/requests/${encodeURIComponent(requestId)}/status`;

                    if (!resultUrl && pollUrl) {
                        const pollStarted = Date.now();
                        while (!resultUrl) {
                            if (Date.now() - pollStarted > 20 * 60 * 1000) {
                                throw new Error('视频高清超时，请稍后重试');
                            }
                            const pollResp = await fetchWithTauriProxy(pollUrl, {
                                headers: { Authorization: `Bearer ${topazApiKey}` },
                            });
                            const pollData = (await pollResp.json()) as Record<string, unknown>;
                            const status = String(pollData?.status || pollData?.state || '').toUpperCase();
                            resultUrl = pickVideoUrl(pollData);
                            if (status === 'COMPLETED' && resultUrl) break;
                            if (resultUrl) break;
                            if (status === 'FAILED' || status === 'ERROR' || status === 'CANCELED') {
                                throw new Error(String(pollData?.error || pollData?.message || '任务失败'));
                            }
                            if (status === 'COMPLETED' && !resultUrl && responseUrl) {
                                const resultResp = await fetchWithTauriProxy(responseUrl, {
                                    headers: { Authorization: `Bearer ${topazApiKey}` },
                                });
                                const resultData = (await resultResp.json()) as Record<string, unknown>;
                                resultUrl = pickVideoUrl(resultData);
                            }
                            await new Promise((r) => setTimeout(r, 1500));
                        }
                    }
                }

            }
            if (!resultUrl) throw new Error(isFlux ? '未获取到 FLUX 超分视频' : '未获取到高清视频');
            const taskRefId = historyId || `topaz_video_${generateId()}`;
            const {
                tryResolveGenResultForGlobalOss,
                buildHistoryItemPatchFromGlobalOss,
                pickGenVideoPlaybackUrl,
                pickOssVideoImagePosterUrl: pickPoster,
            } = await import('../../utils/globalOssMaterial');
            const ossPack = await tryResolveGenResultForGlobalOss([resultUrl], taskRefId, true);
            const historyCloudPatch: Partial<HistoryItem> = ossPack
                ? buildHistoryItemPatchFromGlobalOss(ossPack, { type: 'video' })
                : {};

            let historyPosterUrl = '';
            let historyPlaybackUrl = resultUrl;
            let historyAssetId: string | undefined;

            // —— 对齐 gen-video：content/轻壳绑封面；播放走 _localVideoPlaybackUrl / _ossRemoteUrl ——
            if (ossPack) {
                const playbackUrl = pickGenVideoPlaybackUrl(ossPack, resultUrl, null);
                const posterUrl = pickPoster(String(ossPack.displayUrls?.[0] || '').trim()) || '';
                historyPosterUrl = posterUrl;
                historyPlaybackUrl = playbackUrl;
                const resultDims = await probeTopazMediaDimensions(
                    [resultUrl, ossPack.remoteUrls?.[0], playbackUrl, posterUrl],
                    'video',
                );
                const sizeLabel =
                    resultDims && !resultDims.fromThumb
                        ? formatTopazSizeLabel(resultDims.w, resultDims.h)
                        : typeof ossPack.imageWidth === 'number' &&
                            typeof ossPack.imageHeight === 'number' &&
                            ossPack.imageWidth > 0 &&
                            ossPack.imageHeight > 0 &&
                            !isLikelyOssThumbnailPixelSize(ossPack.imageWidth, ossPack.imageHeight)
                          ? formatTopazSizeLabel(ossPack.imageWidth, ossPack.imageHeight)
                          : undefined;
                updateNode(node.id, {
                    content: posterUrl || '',
                    previewType: 'video',
                    selectedPreviewVideo: playbackUrl,
                    videoPosterUrl: posterUrl || undefined,
                    _contentAssetId: undefined,
                    isGenerating: false,
                    errorMsg: '',
                    settings: {
                        ...(nodeSettingsRef.current || {}),
                        ...(isJimeng ? { jimengPending: false, progressMessage: '超清完成' } : {}),
                        ...(isFlux ? { videoEnhanceProvider: 'flux' as const } : {}),
                        ...(ossPack.ossSettings || {}),
                        ...(ossPack.generatedImages?.length
                            ? { generatedImages: ossPack.generatedImages }
                            : {}),
                        ...(posterUrl ? { videoPosterUrl: posterUrl } : {}),
                        ...(sizeLabel
                            ? {
                                  previewActualSize: sizeLabel,
                                  previewSize: sizeLabel,
                                  hasCustomSize: undefined,
                              }
                            : {}),
                    },
                });
                if (resultDims) applyResultMediaFit(resultDims.w, resultDims.h);
                else if (sizeLabel) {
                    const parsed = parsePreviewSizeLabel(sizeLabel);
                    if (parsed) applyResultMediaFit(parsed.w, parsed.h);
                }
            } else {
                const resultAssetId = taskRefId;
                historyAssetId = resultAssetId;
                try {
                    await downloadUrlToLocal(resultUrl, resultAssetId, `topaz_video_${resultAssetId}.mp4`);
                } catch (err) {
                    console.error('[TopazVideo] 本地视频落盘失败:', err);
                }

                let posterDisplayUrl = '';
                let videoPixels: { w: number; h: number } | null = null;
                try {
                    const { ensureHistoryVideoPreviewThumbnailForAssetId } = await import(
                        '../../utils/historyOssBackup'
                    );
                    const dims = await ensureHistoryVideoPreviewThumbnailForAssetId(resultAssetId);
                    if (dims?.width && dims?.height) {
                        videoPixels = { w: dims.width, h: dims.height };
                    }
                    const { readHistoryHybridListThumbnail } = await import('../../utils/globalOssMaterial');
                    posterDisplayUrl =
                        (await readHistoryHybridListThumbnail({
                            id: resultAssetId,
                            _assetId: resultAssetId,
                        })) || '';
                    if (!posterDisplayUrl) {
                        const { ensureLocalPreviewDisplayUrl } = await import(
                            '../../utils/historyLocalAssetResolve'
                        );
                        posterDisplayUrl =
                            (await ensureLocalPreviewDisplayUrl(resultAssetId, {
                                maxDim: 512,
                                allowVideoOriginal: false,
                            })) || '';
                    }
                } catch (posterErr) {
                    console.warn('[TopazVideo] 本地封面生成失败（不影响按需播放）:', posterErr);
                }

                let playbackUrl = '';
                try {
                    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                    await localCacheManager.ensureRestored();
                    playbackUrl =
                        (await localCacheManager.getConvertFileSrcForAsset(resultAssetId)) || '';
                } catch {
                    /* ignore */
                }
                if (!playbackUrl) {
                    playbackUrl = getVideoDisplayUrl(resultUrl) || resultUrl;
                }

                historyPosterUrl = posterDisplayUrl;
                historyPlaybackUrl = playbackUrl;

                const probed = await probeTopazMediaDimensions(
                    [playbackUrl, resultUrl, posterDisplayUrl],
                    'video',
                );
                if (probed && !probed.fromThumb) {
                    videoPixels = { w: probed.w, h: probed.h };
                }
                const sizeLabel =
                    videoPixels &&
                    !isLikelyOssThumbnailPixelSize(videoPixels.w, videoPixels.h)
                        ? formatTopazSizeLabel(videoPixels.w, videoPixels.h)
                        : undefined;

                updateNode(node.id, {
                    content: posterDisplayUrl || '',
                    previewType: 'video',
                    selectedPreviewVideo: playbackUrl,
                    videoPosterUrl: posterDisplayUrl || undefined,
                    _contentAssetId: resultAssetId,
                    isGenerating: false,
                    errorMsg: '',
                    settings: {
                        ...(nodeSettingsRef.current || {}),
                        ...(isJimeng ? { jimengPending: false, progressMessage: '超清完成' } : {}),
                        ...(isFlux ? { videoEnhanceProvider: 'flux' as const } : {}),
                        _assetId: resultAssetId,
                        _localCacheAssetId: resultAssetId,
                        _contentAssetId: resultAssetId,
                        ...(playbackUrl ? { _localVideoPlaybackUrl: playbackUrl } : {}),
                        ...(posterDisplayUrl
                            ? {
                                  videoPosterUrl: posterDisplayUrl,
                                  _canvasDisplayPreviewUrl: posterDisplayUrl,
                                  _useCanvasPreviewDisplay: true,
                              }
                            : {}),
                        generatedImages: [
                            {
                                id: `${resultAssetId}_v0`,
                                fullUrl: playbackUrl,
                                url: posterDisplayUrl || playbackUrl,
                                thumbUrl: posterDisplayUrl || playbackUrl,
                                createdAt: Date.now(),
                            },
                        ],
                        ...(sizeLabel
                            ? {
                                  previewActualSize: sizeLabel,
                                  previewSize: sizeLabel,
                                  hasCustomSize: undefined,
                              }
                            : {}),
                    },
                });
                if (videoPixels) applyResultMediaFit(videoPixels.w, videoPixels.h);
            }

            if (setHistory && historyId) {
                // 历史列表只认封面图；原片走 _assetId / originalUrl / _ossRemoteUrl（对齐 gen-video）
                const listCover = historyPosterUrl || '';
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === historyId
                            ? {
                                  ...h,
                                  status: 'completed',
                                  progress: 100,
                                  durationMs: Math.max(0, Date.now() - startedAt),
                                  generationTime: `${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
                                  errorMsg: '',
                                  ...(ossPack
                                      ? {
                                            ...historyCloudPatch,
                                            // 云端 patch 已含 thumbnail/videoPoster；再保险写一遍封面
                                            ...(listCover
                                                ? {
                                                      thumbnailUrl: listCover,
                                                      videoPosterUrl: listCover,
                                                  }
                                                : {}),
                                        }
                                      : {
                                            // 列表 url 绑封面，禁止把 mp4 当缩略图
                                            url: listCover || h.url,
                                            originalUrl: historyPlaybackUrl || resultUrl,
                                            _assetId: historyAssetId || taskRefId,
                                            ...(listCover
                                                ? {
                                                      thumbnailUrl: listCover,
                                                      videoPosterUrl: listCover,
                                                  }
                                                : {}),
                                        }),
                              }
                            : h,
                    ),
                );
            }
            if (!ossPack && historyId) {
                void import('../../utils/historyOssBackup')
                    .then(({ scheduleHistoryOssAutoUpload }) =>
                        scheduleHistoryOssAutoUpload(historyId, [taskRefId]),
                    )
                    .catch(() => {});
            }
        } catch (e) {
            const errMsg = e instanceof Error ? e.message : isFlux ? 'FLUX 超分失败' : '视频高清失败';
            setError(errMsg);
            if (e instanceof JimengCliPendingError) {
                updateNode(node.id, { isGenerating: false, errorMsg: errMsg,
                    settings: { ...nodeSettingsRef.current, jimengSubmitId: e.submitId, jimengPending: true } });
                setHistory?.((prev) => prev.map((h) => h.id === historyId
                    ? { ...h, status: 'generating', remoteTaskId: e.submitId, errorMsg: errMsg, jimengStatus: { message: errMsg, checkedAt: Date.now() } } : h));
                return;
            }
            updateNode(node.id, { isGenerating: false, errorMsg: errMsg,
                ...(isJimeng ? { settings: { ...nodeSettingsRef.current, jimengPending: false } } : {}) });
            if (setHistory && historyId) {
                setHistory((prev) =>
                    prev.map((h) => (h.id === historyId ? { ...h, status: 'failed', progress: 0, errorMsg: errMsg } : h)),
                );
            }
        } finally {
            setIsGenerating(false);
        }
    }, [
        applyResultMediaFit,
        displayInputUrl,
        fluxCreativity,
        fluxSafetyTolerance,
        fluxUpscalePrompt,
        fluxVideoModel,
        fluxVideoResolution,
        inputUrl,
        globalApiKey,
        videoEnhanceProvider,
        jimengVideoResolution,
        jimengVideoModel,
        videoResolution,
        frameInterpolationMode,
        targetFps,
        slowMotionFactor,
        topazVideoModel,
        topazVideoLine,
        topazCreativePrompt,
        topazCreativity,
        topazRealism,
        topazSharp,
        topazSoftness,
        topazSt,
        updateNode,
        node.id,
        node.width,
        node.settings,
        nodes,
        setNodes,
        generateId,
        setHistory,
        connections,
        connectedUpstreamInput.assetId,
    ]);

    const handleGenerate = useCallback(async () => {
        if (superResMode === 'video') {
            return handleGenerateVideo();
        }
        return handleGenerateImage();
    }, [superResMode, handleGenerateVideo, handleGenerateImage]);


    const panelWidth = superResMode === 'video' ? 472 : 400;
    const dropdownListClass = isDark
        ? 'bg-[#1f1f1f] border-white/20 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.28)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/25 hover:[&::-webkit-scrollbar-thumb]:bg-white/35'
        : 'bg-white border-zinc-200 [scrollbar-width:thin] [scrollbar-color:rgba(113,113,122,0.35)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-zinc-500/35 hover:[&::-webkit-scrollbar-thumb]:bg-zinc-500/50';
    const fieldClass = `h-9 w-full rounded-lg border px-3 text-sm flex items-center justify-between gap-2 ${
        isDark ? 'border-white/20 bg-[#1f1f1f] text-white' : 'border-zinc-300 bg-white text-zinc-900'
    }`;
    const labelClass = `text-xs shrink-0 w-[4.5rem] ${isDark ? 'text-white/70' : 'text-zinc-500'}`;
    const segmentActive = isDark
        ? 'bg-white text-black border-white'
        : 'bg-zinc-900 text-white border-zinc-900';
    const segmentIdle = isDark
        ? 'border-white/20 text-white/90 hover:bg-white/5'
        : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50';
    const emptyHint = getCompactMediaEmptyHint(
        superResMode === 'video' ? 'video' : 'image',
        Boolean(inputUrl),
    );
    const canGenerate = Boolean(inputUrl) && !isGenerating && !(isJimengEnhance && node.settings?.jimengPending);
    useAgentRunRequest(node, canGenerate, '请先连接一张输入图片（或等待上一次即梦任务完成）', handleGenerate, updateNode);

    const handlePreviewPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        if (e.ctrlKey || e.metaKey) return;
        const target = e.target as HTMLElement;
        if (target.closest('[data-simple-video-controls], [data-simple-video-center-play]')) return;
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
            {isSelected && hasResultPreview ? (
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
                data-topaz-preview
                className={`relative w-full h-full rounded-2xl overflow-hidden border cursor-pointer ${getViewportMediaShellClass(isDark)}`}
                onPointerDown={handlePreviewPointerDown}
            >
                {resultDisplayUrl || videoPosterSrc || videoPlaybackSrc ? (
                    <div className="flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden">
                        {superResMode === 'video' ? (
                            (() => {
                                // 与 gen-video / 视频素材对齐：共用单槽播放预算，卸载/取消选中即释放解码器。
                                const wrapClass = `relative overflow-hidden rounded-2xl ${
                                    resultIntrinsic && resultIntrinsic.h > resultIntrinsic.w
                                        ? 'h-full max-h-full w-auto max-w-full min-h-0 min-w-0'
                                        : 'h-auto max-h-full w-full max-w-full min-h-0 min-w-0'
                                }`;
                                const wrapStyle = resultIntrinsic
                                    ? { aspectRatio: `${resultIntrinsic.w} / ${resultIntrinsic.h}` }
                                    : { width: '100%', height: '100%' as const };
                                return (
                                    <div className={wrapClass} style={wrapStyle}>
                                        {videoPosterSrc ? (
                                            <img
                                                src={videoPosterSrc}
                                                alt=""
                                                draggable={false}
                                                className={`h-full w-full object-contain pointer-events-none select-none rounded-2xl ${
                                                    shouldMountVideoPlayer && hasVideoFrame
                                                        ? 'opacity-0'
                                                        : 'opacity-100'
                                                }`}
                                                {...getCanvasImageLoadingProps(false)}
                                            />
                                        ) : !shouldMountVideoPlayer ? (
                                            <div
                                                className={`flex h-full w-full items-center justify-center rounded-2xl border ${getViewportMediaShellClass(isDark)}`}
                                            >
                                                <VideoIcon
                                                    size={44}
                                                    className={
                                                        isDark ? 'text-zinc-600' : 'text-zinc-400'
                                                    }
                                                />
                                            </div>
                                        ) : null}
                                        {shouldMountVideoPlayer ? (
                                            <SimpleVideoPlayer
                                                canvasHoverPlayback={!embedded}
                                                key={playVideoSrc}
                                                src={playVideoSrc}
                                                poster={videoPosterSrc || undefined}
                                                preload="metadata"
                                                defaultMuted
                                                defaultControlsVisible={
                                                    hoverVideoPlaying ? false : hasVideoFrame
                                                }
                                                autoPlay={hoverVideoPlaying}
                                                loop={hoverVideoPlaying}
                                                showCenterPlayButton={!hoverVideoPlaying && isSelected}
                                                keyboardActive={isSelected && !settingsOpen}
                                                selected={isSelected}
                                                hovered={pointerOnNode}
                                                releaseOnUnmount
                                                className={`!absolute inset-0 ${
                                                    hasVideoFrame || videoPosterSrc
                                                        ? '!bg-transparent'
                                                        : `${getViewportMediaShellClass(isDark)} !bg-[#1f1f1f]/75`
                                                }`}
                                                videoClassName="object-contain"
                                                onLoadedData={(e) => {
                                                    if (e.currentTarget.readyState >= 2) {
                                                        setReadyVideo(e.currentTarget);
                                                    }
                                                }}
                                                onLoadedMetadata={(e) => {
                                                    const v = e.currentTarget;
                                                    if (
                                                        v.videoWidth > 0 &&
                                                        v.videoHeight > 0 &&
                                                        !isLikelyOssThumbnailPixelSize(
                                                            v.videoWidth,
                                                            v.videoHeight,
                                                        ) &&
                                                        (!resultIntrinsic ||
                                                            resultIntrinsic.w !== v.videoWidth ||
                                                            resultIntrinsic.h !== v.videoHeight)
                                                    ) {
                                                        applyResultMediaFit(
                                                            v.videoWidth,
                                                            v.videoHeight,
                                                        );
                                                    }
                                                }}
                                                onCanPlay={(e) => {
                                                    if (e.currentTarget.readyState >= 2) {
                                                        setReadyVideo(e.currentTarget);
                                                    }
                                                }}
                                                onMouseDown={(e) => {
                                                    if (e.ctrlKey || e.metaKey) e.stopPropagation();
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        ) : null}
                                    </div>
                                );
                            })()
                        ) : (
                            <img
                                key={`${resultDisplayUrl || ''}:${previewNonce}`}
                                src={resultDisplayUrl || ''}
                                alt={tUi("增强结果")}
                                className="max-h-full max-w-full object-contain"
                                draggable={false}
                                onError={markPreviewFailed}
                                onLoad={(e) => {
                                    const img = e.currentTarget;
                                    const mapped = getOriginalDimensionsForDisplayUrl(img.src);
                                    const w = mapped?.width || img.naturalWidth;
                                    const h = mapped?.height || img.naturalHeight;
                                    if (!(w > 0 && h > 0)) return;
                                    const fromThumb =
                                        !mapped && isLikelyOssThumbnailPixelSize(w, h);
                                    applyResultMediaFit(w, h);
                                    if (fromThumb) return;
                                    const cached = parsePreviewSizeLabel(
                                        (node.settings as Record<string, unknown> | undefined)
                                            ?.previewActualSize,
                                    );
                                    if (
                                        cached &&
                                        !isLikelyOssThumbnailPixelSize(cached.w, cached.h)
                                    ) {
                                        return;
                                    }
                                    updateNode(node.id, {
                                        settings: {
                                            ...(node.settings || {}),
                                            previewActualSize: formatTopazSizeLabel(w, h),
                                            previewSize: formatTopazSizeLabel(w, h),
                                            hasCustomSize: undefined,
                                        },
                                    });
                                }}
                            />
                        )}
                    </div>
                ) : embedded && superResMode === 'image' && displayInputUrl ? (
                    <img src={displayInputUrl} alt={tUi("超清原图")} draggable={false} className="h-full w-full object-contain" />
                ) : (
                    <div
                        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-xs ${
                            isDark ? 'text-white/55' : 'text-zinc-500'
                        }`}
                    >
                        {superResMode === 'video' ? <VideoIcon size={22} className="opacity-70" /> : <ImageIcon size={22} className="opacity-70" />}
                        <span>{emptyHint}</span>
                    </div>
                )}

                {showGeneratingOverlay && (
                    <div
                        data-compact-gen-progress-layer
                        className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none transition-opacity duration-400 ease-out ${
                            progressFadeOut && !isGenerating && !node.isGenerating
                                ? 'opacity-0'
                                : 'opacity-100'
                        }`}
                        onTransitionEnd={(e) => {
                            if (e.propertyName !== 'opacity') return;
                            if (progressFadeOut && !isGenerating && !node.isGenerating) {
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

                {previewFailed && hasResultPreview ? (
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
                className={embedded ? 'relative mt-4 w-full' : settingsOpen ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
                style={{
                    width: `min(${panelWidth}px, 90vw)`,
                    maxWidth: `min(${panelWidth}px, 90vw)`,
                    boxSizing: 'border-box',
                    ...(embedded ? { width: '100%', maxWidth: '100%' } : settingsBoundary.style),
                }}
                onMouseDown={(e) => {
                    e.stopPropagation();
                    if (!embedded) selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
                        forceSingle: true,
                    });
                }}
            >
                <div
                    ref={settingsCardRef}
                    data-upscale-settings
                    className={`rounded-2xl border ${superResMode === 'video' ? 'p-4' : 'p-3'} ${
                        isDark
                            ? 'border-white/15 bg-[#1f1f1f] text-white'
                            : 'border-zinc-200 bg-white text-zinc-900'
                    }`}
                    style={{
                        // transform 由 useApplyCanvasLockedUiScale 同帧直写，勿用 React style
                        transition: 'none',
                        width: '100%',
                    }}
                >
                    {!embedded && <div className={superResMode === 'video' ? 'mb-4 flex items-center gap-3' : 'mb-3 flex items-center gap-2'}>
                        {superResMode === 'video' ? (
                            <div className={`flex min-w-0 flex-1 flex-wrap gap-1 rounded-xl p-1 ${isDark ? 'bg-black/25' : 'bg-zinc-100'}`}>
                                {(
                                    [
                                        { id: 'topaz' as const, label: '高清放大', visible: true },
                                        { id: 'flux' as const, label: 'FLUX 超分', visible: true },
                                        { id: 'jimeng-cli' as const, label: '即梦 CLI', visible: true },
                                        { id: 'runninghub' as const, label: 'RunningHub', visible: true },
                                    ] as const
                                )
                                    .filter((tab) => tab.visible)
                                    .map((tab) => (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            aria-pressed={videoEnhanceProvider === tab.id}
                                            className={`h-8 flex-auto whitespace-nowrap rounded-lg px-2 text-xs font-medium leading-none transition-colors ${
                                                videoEnhanceProvider === tab.id
                                                    ? isDark ? 'bg-white/15 text-white shadow-sm' : 'bg-white text-zinc-900 shadow-sm'
                                                    : isDark ? 'text-white/65 hover:bg-white/5 hover:text-white' : 'text-zinc-600 hover:bg-white/70'
                                            }`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setVideoEnhanceProvider(tab.id);
                                            }}
                                        >
                                            {tUi(tab.label)}
                                        </button>
                                    ))}
                            </div>
                        ) : (
                            <span
                                className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium ${
                                    isDark
                                        ? 'border-white/20 bg-[#121212] text-white'
                                        : 'border-zinc-300 bg-white text-zinc-900'
                                }`}
                            >
                                {tUi("高清放大")}</span>
                        )}
                        <div
                            className={`h-8 w-8 shrink-0 overflow-hidden rounded-md border ${
                                isDark ? 'border-white/15 bg-black/30' : 'border-zinc-200 bg-zinc-50'
                            }`}
                        >
                            {displayInputUrl &&
                            (superResMode !== 'video' ||
                                (isLikelyImageDisplayUrl(displayInputUrl) &&
                                    !isLikelyVideoDisplayUrl(displayInputUrl))) ? (
                                    <img
                                        src={displayInputUrl}
                                        alt={tUi("输入")}
                                        className="h-full w-full object-cover"
                                        draggable={false}
                                    />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center opacity-40">
                                    {superResMode === 'video' ? (
                                        <VideoIcon size={12} />
                                    ) : (
                                        <ImageIcon size={12} />
                                    )}
                                </div>
                            )}
                        </div>
                    </div>}

                    {superResMode === 'image' ? (
                        <div data-upscale-parameters={imageEnhanceProvider} className="space-y-2.5">
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("模型选择")}</span>
                                <div className="relative flex-1 min-w-0" ref={imageProviderDropdownRef}>
                                    <button
                                        type="button"
                                        aria-label={tUi("超清模型")}
                                        className={fieldClass}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsImageProviderOpen((v) => !v);
                                            setIsModelOpen(false);
                                            setIsVideoModelOpen(false);
                                            setIsFrameInterpOpen(false);
                                        }}
                                    >
                                        <span className="truncate text-left">
                                            {imageEnhanceProvider === 'runninghub' ? 'RunningHub' : imageEnhanceProvider === 'jimeng-cli' ? tUi("即梦智能超清（CLI）") : imageEnhanceProvider === 'seedvr2' ? 'SeedVR2' : imageEnhanceProvider === 'nano-banana-3' ? 'Nano Banana 3 · Fal' : 'Topazlabs'}
                                        </span>
                                        <ChevronDown
                                            size={14}
                                            className={`shrink-0 transition-transform ${isImageProviderOpen ? 'rotate-180' : ''}`}
                                        />
                                    </button>
                                    {isImageProviderOpen && (
                                        <div
                                            className={`absolute z-40 left-0 right-0 ${embedded ? 'bottom-full mb-1 min-w-[220px]' : 'top-full mt-1'} overflow-y-auto rounded-lg border p-1 ${dropdownListClass}`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            {(
                                                [
                                                    { id: 'topaz' as const, label: 'Topazlabs' },
                                                    { id: 'seedvr2' as const, label: 'SeedVR2' },
                                                    { id: 'nano-banana-3' as const, label: 'Nano Banana 3 · Fal' },
                                                    { id: 'jimeng-cli' as const, label: '即梦智能超清（CLI）' },
                                                    { id: 'runninghub' as const, label: 'RunningHub' },
                                                ] as const
                                            ).map((item) => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    className={`w-full text-left px-2 py-1.5 text-sm rounded ${
                                                        imageEnhanceProvider === item.id
                                                            ? isDark
                                                                ? 'bg-white/15'
                                                                : 'bg-zinc-100'
                                                            : ''
                                                    } ${isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'}`}
                                                    onClick={() => {
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                imageEnhanceProvider: item.id,
                                                                topazProvider: item.label,
                                                            },
                                                        });
                                                        setIsImageProviderOpen(false);
                                                    }}
                                                >
                                                    {tUi(item.label)}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {(imageEnhanceProvider === 'topaz' || imageEnhanceProvider === 'seedvr2' || imageEnhanceProvider === 'nano-banana-3') && (
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("渠道")}</span>
                                    <div className="flex flex-1 gap-2">
                                        {UPSCALE_FAL_CHANNEL_OPTIONS.map((item) => (
                                            <button
                                                key={item.id}
                                                type="button"
                                                disabled={isGenerating}
                                                aria-pressed={upscaleFalChannel === item.id}
                                                className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                    upscaleFalChannel === item.id ? segmentActive : segmentIdle
                                                }`}
                                                onClick={() => updateNode(node.id, { settings: {
                                                    ...node.settings, upscaleFalChannel: item.id,
                                                } })}
                                            >
                                                {tUi(item.label)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {imageEnhanceProvider === 'runninghub' ? (
                                <RunningHubToolFields tool="imageUpscale" modelId={String(node.settings?.rhToolModel || '')}
                                    resolution={String(node.settings?.rhToolResolution || '')} isDark={isDark} disabled={isGenerating}
                                    labelClass={labelClass} fieldClass={fieldClass} dropdownListClass={dropdownListClass}
                                    segmentActive={segmentActive} segmentIdle={segmentIdle}
                                    onChange={(patch) => updateNode(node.id, { settings: { ...node.settings, ...patch } })} />
                            ) : imageEnhanceProvider === 'jimeng-cli' ? (
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("目标画质")}</span>
                                    <div className="flex flex-1 gap-2">
                                        {JIMENG_CLI_UPSCALE_RESOLUTIONS.map((resolution) => (
                                            <button
                                                key={resolution}
                                                disabled={isGenerating}
                                                type="button"
                                                aria-pressed={jimengUpscaleResolution === resolution}
                                                className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                    jimengUpscaleResolution === resolution ? segmentActive : segmentIdle
                                                }`}
                                                onClick={() => updateNode(node.id, { settings: {
                                                    ...node.settings, jimengUpscaleResolution: resolution,
                                                } })}
                                            >
                                                {resolution}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ) : imageEnhanceProvider === 'nano-banana-3' ? (
                                <>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("目标分辨率")}</span>
                                        <div className="flex flex-1 gap-2">
                                            {NANO_BANANA_3_UPSAMPLE_RESOLUTIONS.map((v) => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    disabled={isGenerating}
                                                    aria-pressed={nb3Resolution === v}
                                                    className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                        nb3Resolution === v ? segmentActive : segmentIdle
                                                    }`}
                                                    title={v === '8K' ? tUi("8K 要求输入图至少为 2K 档") : undefined}
                                                    onClick={() =>
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                imageEnhanceProvider: 'nano-banana-3',
                                                                nb3UpsampleResolution: v,
                                                            },
                                                        })
                                                    }
                                                >
                                                    {v}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("输出格式")}</span>
                                        <div className="flex flex-1 gap-2">
                                            {NANO_BANANA_3_UPSAMPLE_OUTPUT_FORMATS.map((v) => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    disabled={isGenerating}
                                                    aria-pressed={nb3OutputFormat === v}
                                                    className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                        nb3OutputFormat === v ? segmentActive : segmentIdle
                                                    }`}
                                                    onClick={() =>
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                imageEnhanceProvider: 'nano-banana-3',
                                                                nb3UpsampleOutputFormat: v,
                                                            },
                                                        })
                                                    }
                                                >
                                                    {v}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("审核松紧")}</span>
                                        <div className="flex flex-1 gap-2">
                                            {FAL_SAFETY_TOLERANCE_OPTIONS.map((v) => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    disabled={isGenerating}
                                                    aria-pressed={nb3SafetyTolerance === v}
                                                    className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                        nb3SafetyTolerance === v ? segmentActive : segmentIdle
                                                    }`}
                                                    title={`safety_tolerance=${v}`}
                                                    onClick={() =>
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                imageEnhanceProvider: 'nano-banana-3',
                                                                nb3UpsampleSafetyTolerance: v,
                                                            },
                                                        })
                                                    }
                                                >
                                                    {tUi(FAL_SAFETY_TOLERANCE_LABELS[v])}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            ) : imageEnhanceProvider === 'seedvr2' ? (
                                <>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("放大模式")}</span>
                                        <div className="flex flex-1 gap-2">
                                            {(
                                                [
                                                    { id: 'factor' as const, label: '倍数' },
                                                    { id: 'target' as const, label: '目标分辨率' },
                                                ] as const
                                            ).map((item) => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                        seedvrUpscaleMode === item.id ? segmentActive : segmentIdle
                                                    }`}
                                                    title={
                                                        item.id === 'factor'
                                                            ? tUi("按倍率放大（upscale_mode=factor）")
                                                            : tUi("按目标分辨率放大（upscale_mode=target）")
                                                    }
                                                    onClick={() =>
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                imageEnhanceProvider: 'seedvr2',
                                                                seedvrUpscaleMode: item.id,
                                                            },
                                                        })
                                                    }
                                                >
                                                    {tUi(item.label)}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {seedvrUpscaleMode === 'target' ? (
                                        <div className="flex items-center gap-2">
                                            <span className={labelClass}>{tUi("目标分辨率")}</span>
                                            <div className="grid flex-1 grid-cols-4 gap-1.5">
                                                {SEEDVR2_TARGET_RESOLUTIONS.map((res) => (
                                                    <button
                                                        key={res}
                                                        type="button"
                                                        className={`h-8 rounded-lg text-[11px] border transition-colors ${
                                                            seedvrTargetResolution === res
                                                                ? segmentActive
                                                                : segmentIdle
                                                        }`}
                                                        onClick={() =>
                                                            updateNode(node.id, {
                                                                settings: {
                                                                    ...node.settings,
                                                                    imageEnhanceProvider: 'seedvr2',
                                                                    seedvrTargetResolution: res,
                                                                },
                                                            })
                                                        }
                                                    >
                                                        {res}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-2">
                                            <span className={labelClass}>{tUi("放大倍数")}</span>
                                            <div className="grid flex-1 grid-cols-4 gap-1.5">
                                                {SEEDVR2_FACTOR_CHOICES.map((v) => (
                                                    <button
                                                        key={v}
                                                        type="button"
                                                        className={`h-8 rounded-lg text-xs border transition-colors ${
                                                            seedvrUpscaleFactor === v ? segmentActive : segmentIdle
                                                        }`}
                                                        onClick={() =>
                                                            updateNode(node.id, {
                                                                settings: {
                                                                    ...node.settings,
                                                                    imageEnhanceProvider: 'seedvr2',
                                                                    seedvrUpscaleFactor: v,
                                                                },
                                                            })
                                                        }
                                                    >
                                                        {v}x
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("噪声强度")}</span>
                                        <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <input
                                                type="range"
                                                min={SEEDVR2_NOISE_MIN}
                                                max={SEEDVR2_NOISE_MAX}
                                                step={SEEDVR2_NOISE_STEP}
                                                value={seedvrNoiseScale}
                                                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-white' : 'accent-zinc-800'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onPointerDown={(e) => e.stopPropagation()}
                                                onChange={(e) =>
                                                    updateNode(node.id, {
                                                        settings: {
                                                            ...node.settings,
                                                            imageEnhanceProvider: 'seedvr2',
                                                            seedvrNoiseScale: clampSeedvr2NoiseScale(
                                                                e.target.value,
                                                            ),
                                                        },
                                                    })
                                                }
                                            />
                                            <span
                                                className={`w-10 shrink-0 text-right text-[11px] tabular-nums ${
                                                    isDark ? 'text-white/70' : 'text-zinc-500'
                                                }`}
                                            >
                                                {seedvrNoiseScale.toFixed(3)}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("输出格式")}</span>
                                        <div className="flex flex-1 gap-2">
                                            {SEEDVR2_OUTPUT_FORMATS.map((fmt) => (
                                                <button
                                                    key={fmt}
                                                    type="button"
                                                    className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                        seedvrOutputFormat === fmt ? segmentActive : segmentIdle
                                                    }`}
                                                    onClick={() =>
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                imageEnhanceProvider: 'seedvr2',
                                                                seedvrOutputFormat: fmt,
                                                            },
                                                        })
                                                    }
                                                >
                                                    {fmt}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("随机种子")}</span>
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            placeholder={tUi("可选")}
                                            value={seedvrSeed}
                                            className={`h-9 min-w-0 flex-1 rounded-lg border px-3 text-sm ${
                                                isDark
                                                    ? 'border-white/20 bg-[#1f1f1f] text-white placeholder:text-white/35'
                                                    : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
                                            }`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(e) =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        imageEnhanceProvider: 'seedvr2',
                                                        seedvrSeed: e.target.value,
                                                    },
                                                })
                                            }
                                        />
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("放大风格")}</span>
                                        <div className="relative flex-1 min-w-0">
                                            <button
                                                type="button"
                                                className={fieldClass}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setIsModelOpen((v) => !v);
                                                    setIsImageProviderOpen(false);
                                                    setIsVideoModelOpen(false);
                                                    setIsFrameInterpOpen(false);
                                                }}
                                            >
                                                <span className="truncate text-left">
                                                    {TOPAZ_IMAGE_MODEL_OPTIONS.find((m) => m.value === selectedModel)?.label || tUi("通用")}
                                                </span>
                                                <ChevronDown
                                                    size={14}
                                                    className={`shrink-0 transition-transform ${isModelOpen ? 'rotate-180' : ''}`}
                                                />
                                            </button>
                                            {isModelOpen && (
                                                <div
                                                    ref={modelListRef}
                                                    className={`absolute z-40 left-0 right-0 top-full mt-1 max-h-64 overflow-y-auto rounded-lg border p-1 ${dropdownListClass}`}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                >
                                                    {TOPAZ_IMAGE_MODEL_GROUPS.map((group) => (
                                                        <div key={group.id}>
                                                            <div
                                                                className={`px-2 py-1 text-[10px] ${
                                                                    isDark ? 'text-white/35' : 'text-zinc-400'
                                                                }`}
                                                            >
                                                                {tUi(group.label)}
                                                            </div>
                                                            {TOPAZ_IMAGE_MODEL_OPTIONS.filter((item) => item.family === group.id).map(
                                                                (item) => (
                                                                    <button
                                                                        key={item.value}
                                                                        type="button"
                                                                        className={`w-full text-left px-2 py-1.5 text-sm rounded ${
                                                                            selectedModel === item.value
                                                                                ? isDark
                                                                                    ? 'bg-white/15'
                                                                                    : 'bg-zinc-100'
                                                                                : ''
                                                                        } ${isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'}`}
                                                                        onClick={() => {
                                                                            updateNode(node.id, {
                                                                                settings: {
                                                                                    ...node.settings,
                                                                                    topazModel: item.value,
                                                                                    ...(item.family === 'transparent'
                                                                                        ? { topazFormat: 'png', topazFactor: 4 }
                                                                                        : {}),
                                                                                },
                                                                            });
                                                                            setIsModelOpen(false);
                                                                        }}
                                                                    >
                                                                        {tUi(item.label)}
                                                                    </button>
                                                                ),
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {imageFamily === 'transparent' ? (
                                        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                                            {tUi("固定 4× PNG，保留透明通道")}</p>
                                    ) : (
                                        <div className="flex items-center gap-2">
                                            <span className={labelClass}>{tUi("放大倍数")}</span>
                                            <div className="flex flex-1 gap-2">
                                                {TOPAZ_IMAGE_FACTOR_CHOICES.map((v) => (
                                                    <button
                                                        key={v}
                                                        type="button"
                                                        className={`flex-1 h-8 rounded-lg text-sm border transition-colors ${
                                                            selectedFactor === v ? segmentActive : segmentIdle
                                                        }`}
                                                        onClick={() =>
                                                            updateNode(node.id, {
                                                                settings: { ...node.settings, topazFactor: v },
                                                            })
                                                        }
                                                    >
                                                        {v}x
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {selectedModel === 'Bloom 2' ? (
                                        <>
                                            <div className="flex items-center gap-2">
                                                <span className={labelClass}>{tUi("创意度")}</span>
                                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                                    <input
                                                        type="range"
                                                        min={1}
                                                        max={9}
                                                        step={1}
                                                        value={bloomCreativity}
                                                        className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-white' : 'accent-zinc-800'}`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        onPointerDown={(e) => e.stopPropagation()}
                                                        onChange={(e) =>
                                                            updateNode(node.id, {
                                                                settings: {
                                                                    ...node.settings,
                                                                    topazBloomCreativity: clampTopazBloomCreativity(e.target.value),
                                                                },
                                                            })
                                                        }
                                                    />
                                                    <span
                                                        className={`w-6 shrink-0 text-right text-[11px] tabular-nums ${
                                                            isDark ? 'text-white/70' : 'text-zinc-500'
                                                        }`}
                                                    >
                                                        {bloomCreativity}
                                                    </span>
                                                </div>
                                            </div>
                                            <label
                                                className={`flex items-center gap-2 text-xs ${isDark ? 'text-white/70' : 'text-zinc-600'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                <input
                                                    type="checkbox"
                                                    className="h-3 w-3 cursor-pointer"
                                                    checked={colorPreservation}
                                                    onChange={(e) =>
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                topazColorPreservation: e.target.checked,
                                                            },
                                                        })
                                                    }
                                                />
                                                {tUi("保留原图颜色")}</label>
                                        </>
                                    ) : null}

                                    {selectedModel === 'Wonder 3' || selectedModel === 'Wonder 3.5' ? (
                                        <div className="flex items-center gap-2">
                                            <span className={labelClass}>{tUi("增强强度")}</span>
                                            <div className="flex flex-1 gap-2">
                                                {TOPAZ_ENHANCEMENT_STRENGTHS.map((item) => (
                                                    <button
                                                        key={item}
                                                        type="button"
                                                        className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                            enhancementStrength === item ? segmentActive : segmentIdle
                                                        }`}
                                                        onClick={() =>
                                                            updateNode(node.id, {
                                                                settings: {
                                                                    ...node.settings,
                                                                    topazEnhancementStrength: item,
                                                                },
                                                            })
                                                        }
                                                    >
                                                        {item === 'low' ? tUi("低") : item === 'medium' ? tUi("中") : tUi("高")}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ) : null}

                                    {selectedModel === 'Redefine' ? (
                                        <div className="flex items-start gap-2">
                                            <span className={`${labelClass} pt-2`}>{tUi("提示词")}</span>
                                            <textarea
                                                value={redefinePrompt}
                                                rows={2}
                                                placeholder={tUi("可选，引导 Redefine 重建细节")}
                                                className={`min-h-[2.5rem] flex-1 resize-none rounded-lg border px-3 py-2 text-sm leading-snug ${
                                                    isDark
                                                        ? 'border-white/20 bg-[#1f1f1f] text-white placeholder:text-white/35'
                                                        : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
                                                }`}
                                                onClick={(e) => e.stopPropagation()}
                                                onChange={(e) =>
                                                    updateNode(node.id, {
                                                        settings: {
                                                            ...node.settings,
                                                            topazRedefinePrompt: e.target.value,
                                                        },
                                                    })
                                                }
                                            />
                                        </div>
                                    ) : null}
                                </>
                            )}
                        </div>
                    ) : videoEnhanceProvider === 'runninghub' ? (
                        <div data-upscale-parameters="runninghub-video" className="space-y-2.5">
                            <RunningHubToolFields tool="videoUpscale" modelId={String(node.settings?.rhToolModel || '')}
                                resolution={String(node.settings?.rhToolResolution || '')} isDark={isDark} disabled={isGenerating}
                                labelClass={labelClass} fieldClass={fieldClass} dropdownListClass={dropdownListClass}
                                segmentActive={segmentActive} segmentIdle={segmentIdle}
                                onChange={(patch) => updateNode(node.id, { settings: { ...node.settings, ...patch } })} />
                        </div>
                    ) : videoEnhanceProvider === 'jimeng-cli' ? (
                        <div data-upscale-parameters="jimeng-cli-video"
                            className={`grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3 text-xs ${isDark ? 'text-white/70' : 'text-zinc-600'}`}>
                            <span>{tUi("超清模型")}</span>
                            <RoundedSelect isDark={isDark} aria-label="超清模型" value={jimengVideoModel.id}
                                className={`border !p-0 text-xs font-normal tracking-[0.04em] transition-colors [&_.rounded-select-button]:rounded-lg [&_.rounded-select-button]:h-9 [&_button.rounded-select-button]:!px-3.5 ${
                                    isDark ? 'border-white/15 bg-white/5 text-white hover:border-white/30' : 'border-zinc-200 bg-white text-zinc-900 hover:border-zinc-400'
                                }`}
                                onValueChange={model => {
                                    const resolution = jimengVideoUpscaleResolutions(model).includes(jimengVideoResolution) ? jimengVideoResolution : '2K';
                                    updateNode(node.id, { settings: { ...node.settings, jimengVideoUpscaleModel: model, videoResolution: resolution } });
                                }}>
                                {JIMENG_VIDEO_UPSCALE_MODELS.map(item => <option key={item.id} value={item.id}>{tUi(item.label)}</option>)}
                            </RoundedSelect>
                            <span>{tUi("分辨率")}</span>
                            <div className="flex flex-wrap gap-1.5">
                                {jimengVideoResolutions.map(resolution => <button key={resolution} type="button"
                                    aria-pressed={jimengVideoResolution === resolution}
                                    className={`h-8 flex-auto whitespace-nowrap rounded-lg border px-2 text-xs font-medium transition-colors ${
                                        jimengVideoResolution === resolution ? segmentActive : segmentIdle
                                    }`}
                                    onClick={e => { e.stopPropagation(); updateNode(node.id, { settings: { ...node.settings, videoResolution: resolution } }); }}
                                >{resolution}</button>)}
                            </div>
                        </div>
                    ) : videoEnhanceProvider === 'flux' ? (
                        <div className="space-y-2.5">
                            <p className={`text-[11px] leading-relaxed ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                                {tUi("FLUX 3 超分，最长约 20 秒 / 50MB，提升至 1080p、2K 或 4K")}</p>
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("模型选择")}</span>
                                <div className="relative flex-1 min-w-0" ref={videoModelDropdownRef}>
                                    <button
                                        type="button"
                                        className={fieldClass}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsVideoModelOpen((v) => !v);
                                            setIsModelOpen(false);
                                            setIsFrameInterpOpen(false);
                                        }}
                                    >
                                        <span className="truncate text-left">
                                            {FLUX_VIDEO_UPSCALE_MODEL_OPTIONS.find((m) => m.api === fluxVideoModel)
                                                ?.label ?? fluxVideoModel}
                                        </span>
                                        <ChevronDown
                                            size={14}
                                            className={`shrink-0 transition-transform ${isVideoModelOpen ? 'rotate-180' : ''}`}
                                        />
                                    </button>
                                    {isVideoModelOpen && (
                                        <div
                                            ref={videoModelListRef}
                                            className={`absolute z-40 left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border p-1 ${dropdownListClass}`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            {FLUX_VIDEO_UPSCALE_MODEL_OPTIONS.map((item) => (
                                                <button
                                                    key={item.api}
                                                    type="button"
                                                    className={`w-full text-left px-2 py-1.5 text-sm rounded truncate ${
                                                        fluxVideoModel === item.api
                                                            ? isDark
                                                                ? 'bg-white/15'
                                                                : 'bg-zinc-100'
                                                            : ''
                                                    } ${isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'}`}
                                                    onClick={() => {
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                videoEnhanceProvider: 'flux',
                                                                fluxVideoModel: item.api,
                                                            },
                                                        });
                                                        setIsVideoModelOpen(false);
                                                    }}
                                                >
                                                    {tUi(item.label)}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("分辨率")}</span>
                                <div className="flex flex-1 gap-2">
                                    {FLUX_VIDEO_UPSCALE_RESOLUTIONS.map((res) => (
                                        <button
                                            key={res}
                                            type="button"
                                            className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                fluxVideoResolution === res ? segmentActive : segmentIdle
                                            }`}
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        videoEnhanceProvider: 'flux',
                                                        videoResolution: res,
                                                    },
                                                })
                                            }
                                        >
                                            {res}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("超分模式")}</span>
                                <div className="flex flex-1 gap-2">
                                    {FLUX_VIDEO_UPSCALE_CREATIVITY_OPTIONS.map((item) => (
                                        <button
                                            key={item.value}
                                            type="button"
                                            className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                fluxCreativity === item.value ? segmentActive : segmentIdle
                                            }`}
                                            title={
                                                item.value === 0
                                                    ? tUi("忠实原片（creativity=0）")
                                                    : tUi("创意增强细节（creativity=1）")
                                            }
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        videoEnhanceProvider: 'flux',
                                                        fluxCreativity: item.value,
                                                    },
                                                })
                                            }
                                        >
                                            {tUi(item.label)}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-start gap-2">
                                <span className={`${labelClass} pt-2`}>{tUi("提示词")}</span>
                                <textarea
                                    value={fluxUpscalePrompt}
                                    rows={2}
                                    placeholder={tUi("可选，用于引导创意增强细节")}
                                    className={`min-h-[2.5rem] flex-1 resize-none rounded-lg border px-3 py-2 text-sm leading-snug ${
                                        isDark
                                            ? 'border-white/20 bg-[#1f1f1f] text-white placeholder:text-white/35'
                                            : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
                                    }`}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                        updateNode(node.id, {
                                            settings: {
                                                ...node.settings,
                                                videoEnhanceProvider: 'flux',
                                                fluxUpscalePrompt: e.target.value,
                                            },
                                        })
                                    }
                                />
                            </div>

                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("安全等级")}</span>
                                <div className="flex flex-1 gap-1">
                                    {Array.from(
                                        { length: FLUX_VIDEO_UPSCALE_SAFETY_MAX - FLUX_VIDEO_UPSCALE_SAFETY_MIN + 1 },
                                        (_, i) => FLUX_VIDEO_UPSCALE_SAFETY_MIN + i,
                                    ).map((level) => (
                                        <button
                                            key={level}
                                            type="button"
                                            className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                fluxSafetyTolerance === level ? segmentActive : segmentIdle
                                            }`}
                                            title={tUi("safety_tolerance={0}，越低越严格", level)}
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        videoEnhanceProvider: 'flux',
                                                        fluxSafetyTolerance: level,
                                                    },
                                                })
                                            }
                                        >
                                            {level}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <p className={`text-[10px] ${isDark ? 'text-white/35' : 'text-zinc-400'}`}>
                                {tUi("安全等级越低越严格，默认 2")}</p>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("产品线")}</span>
                                <div className="flex flex-1 gap-1.5">
                                    {TOPAZ_VIDEO_LINE_OPTIONS.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            title={item.hint}
                                            className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                topazVideoLine === item.id ? segmentActive : segmentIdle
                                            }`}
                                            onClick={() => {
                                                const nextModel = getTopazVideoModelsForLine(item.id).some(
                                                    (m) => m.api === topazVideoModel,
                                                )
                                                    ? topazVideoModel
                                                    : getDefaultTopazVideoModelForLine(item.id);
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        topazVideoLine: item.id,
                                                        topazVideoModel: nextModel,
                                                    },
                                                });
                                            }}
                                        >
                                            {tUi(item.label)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <p className={`text-[11px] leading-relaxed ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                                {TOPAZ_VIDEO_LINE_OPTIONS.find((item) => item.id === topazVideoLine)?.hint}
                            </p>

                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("模型选择")}</span>
                                <div className="relative flex-1 min-w-0" ref={videoModelDropdownRef}>
                                    <button
                                        type="button"
                                        className={fieldClass}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsVideoModelOpen((v) => !v);
                                            setIsModelOpen(false);
                                            setIsFrameInterpOpen(false);
                                        }}
                                    >
                                        <span className="truncate text-left">
                                            {findTopazVideoModelOption(topazVideoModel)?.label ?? topazVideoModel}
                                        </span>
                                        <ChevronDown
                                            size={14}
                                            className={`shrink-0 transition-transform ${isVideoModelOpen ? 'rotate-180' : ''}`}
                                        />
                                    </button>
                                    {isVideoModelOpen && (
                                        <div
                                            ref={videoModelListRef}
                                            className={`absolute z-40 left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border p-1 ${dropdownListClass}`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            {FLUX_VIDEO_UPSCALE_MODEL_OPTIONS.map((item) => (
                                                <button
                                                    key={item.api}
                                                    type="button"
                                                    className={`w-full text-left px-2 py-1.5 text-sm rounded truncate ${
                                                        isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'
                                                    }`}
                                                    title={tUi("切换到 FLUX 超分（blackforestlabs/flux-video-upscale）")}
                                                    onClick={() => {
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                videoEnhanceProvider: 'flux',
                                                                fluxVideoModel: item.api,
                                                            },
                                                        });
                                                        setIsVideoModelOpen(false);
                                                    }}
                                                >
                                                    {tUi(item.label)}
                                                </button>
                                            ))}
                                            <div
                                                className={`my-1 h-px ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`}
                                                aria-hidden
                                            />
                                            {topazVideoModelsForLine.map((item) => (
                                                <button
                                                    key={item.api}
                                                    type="button"
                                                    className={`w-full text-left px-2 py-1.5 text-sm rounded truncate ${
                                                        topazVideoModel === item.api
                                                            ? isDark
                                                                ? 'bg-white/15'
                                                                : 'bg-zinc-100'
                                                            : ''
                                                    } ${isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'}`}
                                                    title={item.api}
                                                    onClick={() => {
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                topazVideoLine,
                                                                topazVideoModel: item.api,
                                                            },
                                                        });
                                                        setIsVideoModelOpen(false);
                                                    }}
                                                >
                                                    {tUi(item.label)}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {topazVideoLine === 'creative' ? (
                                <>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("创意度")}</span>
                                        <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <input
                                                type="range"
                                                min={0}
                                                max={1}
                                                step={0.05}
                                                value={topazCreativity}
                                                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-white' : 'accent-zinc-800'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onPointerDown={(e) => e.stopPropagation()}
                                                onChange={(e) =>
                                                    updateNode(node.id, {
                                                        settings: {
                                                            ...node.settings,
                                                            topazCreativity: normalizeTopazVideoCreativity(e.target.value),
                                                        },
                                                    })
                                                }
                                            />
                                            <span
                                                className={`w-8 shrink-0 text-right text-[11px] tabular-nums ${
                                                    isDark ? 'text-white/70' : 'text-zinc-500'
                                                }`}
                                            >
                                                {topazCreativity.toFixed(2)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("真实感")}</span>
                                        <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <input
                                                type="range"
                                                min={0}
                                                max={1}
                                                step={0.05}
                                                value={topazRealism ?? 0.5}
                                                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-white' : 'accent-zinc-800'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onPointerDown={(e) => e.stopPropagation()}
                                                onChange={(e) =>
                                                    updateNode(node.id, {
                                                        settings: {
                                                            ...node.settings,
                                                            topazRealism: normalizeTopazVideoRealism(e.target.value),
                                                        },
                                                    })
                                                }
                                            />
                                            <span
                                                className={`w-8 shrink-0 text-right text-[11px] tabular-nums ${
                                                    isDark ? 'text-white/70' : 'text-zinc-500'
                                                }`}
                                            >
                                                {(topazRealism ?? 0.5).toFixed(2)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("锐度")}</span>
                                        <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <input
                                                type="range"
                                                min={0}
                                                max={1}
                                                step={0.05}
                                                value={topazSharp}
                                                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-white' : 'accent-zinc-800'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onPointerDown={(e) => e.stopPropagation()}
                                                onChange={(e) =>
                                                    updateNode(node.id, {
                                                        settings: {
                                                            ...node.settings,
                                                            topazSharp: normalizeTopazVideoSharp(e.target.value),
                                                        },
                                                    })
                                                }
                                            />
                                            <span
                                                className={`w-8 shrink-0 text-right text-[11px] tabular-nums ${
                                                    isDark ? 'text-white/70' : 'text-zinc-500'
                                                }`}
                                            >
                                                {topazSharp.toFixed(2)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-2">
                                        <span className={`${labelClass} pt-2`}>{tUi("提示词")}</span>
                                        <textarea
                                            value={topazCreativePrompt}
                                            rows={2}
                                            placeholder={tUi("可选，引导 Astra 2 生成细节")}
                                            className={`min-h-[2.5rem] flex-1 resize-none rounded-lg border px-3 py-2 text-sm leading-snug ${
                                                isDark
                                                    ? 'border-white/20 bg-[#1f1f1f] text-white placeholder:text-white/35'
                                                    : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
                                            }`}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(e) =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        topazCreativePrompt: e.target.value,
                                                    },
                                                })
                                            }
                                        />
                                    </div>
                                </>
                            ) : null}

                            {topazVideoLine === 'generative' && topazVideoModel === 'Starlight Precise 2.6' ? (
                                <div className="flex items-center gap-2">
                                    <span className={labelClass}>{tUi("柔化")}</span>
                                    <div className="flex min-w-0 flex-1 items-center gap-2">
                                        <input
                                            type="range"
                                            min={TOPAZ_VIDEO_SOFTNESS_MIN}
                                            max={TOPAZ_VIDEO_SOFTNESS_MAX}
                                            step={0.5}
                                            value={topazSoftness ?? 3}
                                            className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-white' : 'accent-zinc-800'}`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onChange={(e) =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        topazSoftness: normalizeTopazVideoSoftness(e.target.value),
                                                    },
                                                })
                                            }
                                        />
                                        <span
                                            className={`w-8 shrink-0 text-right text-[11px] tabular-nums ${
                                                isDark ? 'text-white/70' : 'text-zinc-500'
                                            }`}
                                        >
                                            {(topazSoftness ?? 3).toFixed(1)}
                                        </span>
                                    </div>
                                </div>
                            ) : null}

                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("分辨率")}</span>
                                <div className="flex flex-1 gap-2">
                                    {(['1080P', '2K', '4K'] as const).map((res) => (
                                        <button
                                            key={res}
                                            type="button"
                                            className={`flex-1 h-8 rounded-lg text-xs border transition-colors ${
                                                videoResolution === res ||
                                                (res === '1080P' && videoResolution === '720P')
                                                    ? segmentActive
                                                    : segmentIdle
                                            }`}
                                            onClick={() =>
                                                updateNode(node.id, {
                                                    settings: { ...node.settings, videoResolution: res },
                                                })
                                            }
                                        >
                                            {res}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <span className={labelClass}>{tUi("补帧模式")}</span>
                                <div className="relative flex-1 min-w-0" ref={frameInterpDropdownRef}>
                                    <button
                                        type="button"
                                        className={fieldClass}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsFrameInterpOpen((v) => !v);
                                            setIsModelOpen(false);
                                            setIsVideoModelOpen(false);
                                        }}
                                    >
                                        <span className="truncate text-left">
                                            {FRAME_INTERPOLATION_OPTIONS.find((m) => m.value === frameInterpolationMode)
                                                ?.label ?? tUi("不补帧")}
                                        </span>
                                        <ChevronDown
                                            size={14}
                                            className={`shrink-0 transition-transform ${isFrameInterpOpen ? 'rotate-180' : ''}`}
                                        />
                                    </button>
                                    {isFrameInterpOpen && (
                                        <div
                                            ref={frameInterpListRef}
                                            className={`absolute z-40 left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border p-1 ${dropdownListClass}`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            {FRAME_INTERPOLATION_OPTIONS.map((item) => (
                                                <button
                                                    key={item.value}
                                                    type="button"
                                                    className={`w-full text-left px-2 py-1.5 text-sm rounded truncate ${
                                                        frameInterpolationMode === item.value
                                                            ? isDark
                                                                ? 'bg-white/15'
                                                                : 'bg-zinc-100'
                                                            : ''
                                                    } ${isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'}`}
                                                    onClick={() => {
                                                        updateNode(node.id, {
                                                            settings: {
                                                                ...node.settings,
                                                                frameInterpolationMode: item.value,
                                                            },
                                                        });
                                                        setIsFrameInterpOpen(false);
                                                    }}
                                                >
                                                    {tUi(item.label)}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {frameInterpolationMode !== 'none' && (
                                <>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("帧率")}</span>
                                        <RoundedSelect isDark={isDark}
                                            value={String(targetFps)}
                                            onValueChange={(selectedValue) =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        targetFps: Number(selectedValue),
                                                    },
                                                })
                                            }
                                            className={`h-9 flex-1 rounded-lg border px-2 text-sm ${
                                                isDark
                                                    ? 'border-white/20 bg-[#1f1f1f] text-white'
                                                    : 'border-zinc-300 bg-white text-zinc-900'
                                            }`}
                                        >
                                            {[24, 30, 48, 60].map((fps) => (
                                                <option key={fps} value={fps}>
                                                    {fps}fps
                                                </option>
                                            ))}
                                        </RoundedSelect>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={labelClass}>{tUi("减速强度")}</span>
                                        <RoundedSelect isDark={isDark}
                                            value={slowMotionFactor}
                                            onValueChange={(selectedValue) =>
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        slowMotionFactor: selectedValue,
                                                    },
                                                })
                                            }
                                            className={`h-9 flex-1 rounded-lg border px-2 text-sm ${
                                                isDark
                                                    ? 'border-white/20 bg-[#1f1f1f] text-white'
                                                    : 'border-zinc-300 bg-white text-zinc-900'
                                            }`}
                                        >
                                            {['1x', '2x', '3x', '5x'].map((x) => (
                                                <option key={x} value={x}>
                                                    {x}
                                                </option>
                                            ))}
                                        </RoundedSelect>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {error ? <div className="mt-2 text-[11px] text-red-400">{error}</div> : null}
                    {isJimengEnhance && Boolean(node.settings?.jimengPending) && <div role="status" className="mt-2 text-[11px] text-zinc-400">
                        {String(node.settings?.progressMessage || '任务处理中，可在历史记录中刷新进度')}
                    </div>}

                    <div data-upscale-actions className="mt-3 flex items-center justify-end gap-2">
                        {embedded && <span className="mr-auto text-xs text-zinc-500">{tUi("生成后作为新作品保存在对话中")}</span>}
                        {videoEnhanceProvider === 'jimeng-cli' && (
                            <span className={`mr-auto text-[11px] leading-4 ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                                {tUi("使用即梦 CLI 账号，生成前确认积分。")}
                            </span>
                        )}
                        {renderOssToggle()}

                        <button
                            type="button"
                            disabled={!canGenerate}
                            title={
                                superResMode === 'video'
                                    ? videoEnhanceProvider === 'jimeng-cli'
                                        ? tUi("开始即梦视频智能超清")
                                        : videoEnhanceProvider === 'flux'
                                          ? tUi("开始 FLUX 超分")
                                          : tUi("开始视频高清")
                                    : imageEnhanceProvider === 'jimeng-cli' ? tUi("开始即梦智能超清") : imageEnhanceProvider === 'seedvr2'
                                      ? tUi("开始 SeedVR2 放大")
                                      : imageEnhanceProvider === 'nano-banana-3'
                                      ? tUi("开始 Nano Banana 3 放大")
                                      : tUi("开始高清放大")
                            }
                            aria-label={
                                superResMode === 'video'
                                    ? videoEnhanceProvider === 'jimeng-cli'
                                        ? tUi("开始即梦视频智能超清")
                                        : videoEnhanceProvider === 'flux'
                                          ? tUi("开始 FLUX 超分")
                                          : tUi("开始视频高清")
                                    : imageEnhanceProvider === 'jimeng-cli' ? tUi("开始即梦智能超清") : imageEnhanceProvider === 'seedvr2'
                                      ? tUi("开始 SeedVR2 放大")
                                      : imageEnhanceProvider === 'nano-banana-3'
                                      ? tUi("开始 Nano Banana 3 放大")
                                      : tUi("开始高清放大")
                            }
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
                            {embedded && <span>{isGenerating ? tUi("生成中") : tUi("生成")}</span>}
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

