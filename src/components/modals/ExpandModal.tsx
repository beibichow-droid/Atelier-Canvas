import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { submitExpandImage, type ExpandSubmissionContext, type ExpandTaskCallbacks } from '../../app/generation/expandImage/expandImageSubmission';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Image as ImageIcon, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode } from '../../types';
import {
    getResolutionsForModel,
} from '../../config/api.constants';
import { contentStore } from '../../utils/contentStore';
import { DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import {
    buildExpandToolImageConfigList,
} from '../../utils/paintToolModelIds';
import { resolveInputImageNodeContentForCrop, isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { resolveImageUrlForDisplay } from '../../utils/helpers';
import { cloneImageUrlToOwnedBlobUrl } from '../../utils/image';
import { resolveGenNodeOriginalUrlForCropExpand } from '../../utils/genNodeOutputUrl';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { canvasScreenDeltaToWorld } from '../../utils/canvasRenderScale';
import { getCoverDisplayRectLocal } from '../../utils/imageCoverLayout';
import { apiConfigManager } from '../../config';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { ModelBrandLogo } from '../UI/ModelBrandLogo';
import { GenNodePortalDropdownMenu } from '../UI/GenNodePortalDropdownMenu';
import { GenModelChannelBar, GenModelChannelRail, GenModelChannelSubBar } from '../nodes/genImageVideo/GenModelChannelBar';
import { useModelChannelStyle } from '../../utils/modelChannelStyle';
import { formatGenModelChannelLabel, useGenModelChannelFilter } from '../nodes/genImageVideo/useGenModelChannelFilter';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { collectNonEmptyChannelValues } from '../../utils/modelChannelVisibility';
import { DROPDOWN_OPTION_KEY_ATTR } from '../../utils/dropdownScrollToSelected';
import { shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import {
    applyImageModelMemoryToNodeSettings,
    getModelSettings,
    normalizeGptImage2NodeSettings,
    saveModelSettings,
} from '../../utils/modelSettingsMemory';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { GptImage2SizeControls } from '../nodes/GptImage2SizeControls';
import { GenRatioResolutionPopover } from '../UI/GenRatioResolutionPopover';
import { ExpandRatioBar } from './expand/ExpandRatioBar';
import { ExpandFrame } from './expand/ExpandFrame';
import {
    clampExpandScale,
    getExpandPresetScales,
    getExpandRequestRatio,
    type ExpandAspectPreset,
    type ExpandHandle,
} from './expand/expandGeometry';
import {
    getGptImageFamilyQualityOptions,
    getGptImageFamilyQualityLabels,
    isGptImage2ApiModel,
    isGptImage2OfficialSizeUiModel,
    resolveGptImageFamilyApiQuality,
} from '../../utils/gptImage2OfficialSize';
import {
    GPT_IMAGE_2_FAL_QUALITY_LABELS,
    isGptImage2FalModel,
    isGptImage25FalModel,
    isAnyGptImageFalModel,
    normalizeAnyGptImageFalNodeSettings,
} from '../../utils/gptImage2Fal';
import { isMuseImageFalModel, normalizeMuseImageFalNodeSettings } from '../../utils/museImageFal';
import { isMaiImage25ProFalModel, normalizeMaiImage25ProFalNodeSettings } from '../../utils/maiImage25ProFal';
import { isQwenImage3FalModel, normalizeQwenImage3FalNodeSettings } from '../../utils/qwenImage3Fal';
import { isMiniMaxH3ImageFalModel, normalizeMiniMaxH3ImageFalNodeSettings } from '../../utils/minimaxH3ImageFal';
import { isSeedream50LiteFalModel, normalizeSeedream50LiteFalNodeSettings } from '../../utils/seedream50LiteFal';
import { isSeedream50ProFalModel, normalizeSeedream50ProFalNodeSettings } from '../../utils/seedream50ProFal';
import { isSeedream55FalModel, normalizeSeedream55FalNodeSettings } from '../../utils/seedream55Fal';
import { isGrokImagineImage20FalModel, normalizeGrokImagineImage20FalNodeSettings } from '../../utils/grokImagineImage20Fal';
import { isGrokImagineImageFalModel, normalizeGrokImagineImageFalNodeSettings } from '../../utils/grokImagineImageFal';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    getMediaHostingProvider,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
} from '../../utils/mediaHostingOss';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const EXPAND_TOOLBAR_NODE_ID = 'expand-toolbar';

function resolveExpandUiResolution(modelId: string, preferred?: string | null): string {
    const opts = getResolutionsForModel(modelId);
    if (!opts.length) return '';
    const pref = String(preferred || '').trim();
    if (pref && opts.includes(pref)) return pref;
    const mem = getModelSettings(modelId);
    if (mem?.resolution && opts.includes(mem.resolution)) return mem.resolution;
    return opts[0];
}

/** Chat 底栏那种无框触发器 */
function expandBareBtnClass(isDark: boolean, open = false): string {
    return `node-dropdown-button flex min-w-0 max-w-full items-center gap-1 h-7 px-1.5 rounded-md text-[11px] font-medium border-0 bg-transparent transition-colors ${
        open
            ? isDark
                ? 'bg-white/10 text-white'
                : 'bg-black/8 text-zinc-950'
            : isDark
              ? 'text-white/78 hover:bg-white/8 hover:text-white'
              : 'text-zinc-700 hover:bg-black/5 hover:text-zinc-950'
    }`;
}

/** OSS 勾选仍用轻描边，避免和文字按钮挤在一起看不清 */
function expandDropdownBtnClass(isDark: boolean, open = false): string {
    return `node-dropdown-button flex items-center gap-1.5 h-7 px-2.5 rounded-[9px] text-[11px] font-medium border whitespace-nowrap transition-colors ${
        open
            ? isDark
                ? 'bg-white/12 text-white border-white/45'
                : 'bg-black/10 text-zinc-950 border-zinc-400'
            : isDark
              ? 'bg-transparent hover:bg-white/5 text-white border-white/30 hover:border-white/45'
              : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;
}

interface ExpandModalProps {
    embedded?: boolean;
    documentSession?: GenerationDocumentSession;
    isOpen: boolean;
    onClose: () => void;
    imageUrl: string;
    isDark: boolean;
    sourceNode?: CanvasNode;
    nodes?: CanvasNode[];
    view?: { x: number; y: number; zoom: number };
    canvasPortalEl?: HTMLElement | null;
    runExpandImage: (
        originalImageUrl: string,
        targetRatio: string,
        prompt: string,
        config: ApiConfig,
        scale?: number,
        scaleW?: number,
        scaleH?: number,
        resolution?: string,
        gptOptions?: {
            quality?: string;
            background?: string;
            outputFormat?: string;
            moderation?: string;
            sourceOffsetXRatio?: number;
            sourceOffsetYRatio?: number;
            onRemoteTaskId?: (remoteTaskId: string) => void;
            onProgress?: (progress: number) => void;
            platformGroup?: string;
            genUseAliyunOss?: boolean;
        }
    ) => Promise<string[] | null>;
    imageConfigs: ApiConfig[];
    onSuccess?: (urls: string[], modelId?: string, modelName?: string) => void;
    onStartGenerate?: (modelId?: string, modelName?: string, context?: ExpandSubmissionContext) => ExpandTaskCallbacks | null | void;
    onRemoteTaskId?: (remoteTaskId: string) => void;
    onProgress?: (progress: number) => void;
    onError?: (err: Error) => void;
}

export const ExpandModal: React.FC<ExpandModalProps> = ({
    embedded = false,
    documentSession,
    isOpen,
    onClose,
    imageUrl,
    isDark,
    sourceNode,
    nodes,
    view,
    canvasPortalEl,
    runExpandImage,
    imageConfigs,
    onSuccess,
    onStartGenerate,
    onRemoteTaskId,
    onProgress,
    onError,
}) => {
    useUiLanguage();
    const isSplitChannelStyle = useModelChannelStyle() === 'split';
    const [resolvedImageUrl, setResolvedImageUrl] = useState('');
    const [imageResolveRevision, setImageResolveRevision] = useState(0);
    const [isResolvingImage, setIsResolvingImage] = useState(false);
    const [imageNaturalSize, setImageNaturalSize] = useState<{ w: number; h: number } | null>(null);
    const [scaleW, setScaleW] = useState(1.5);
    const [scaleH, setScaleH] = useState(1.5);
    const [expandScale, setExpandScale] = useState(1.5);
    const [subjectOffset, setSubjectOffset] = useState({ x: 0, y: 0 });
    const [frameOffset, setFrameOffset] = useState({ x: 0, y: 0 });
    const [aspectPreset, setAspectPreset] = useState<ExpandAspectPreset>('original');
    const [isFrameInteracting, setIsFrameInteracting] = useState(false);
    const [prompt, setPrompt] = useState('');
    const [configId, setConfigId] = useState('');
    const [expandSettings, setExpandSettings] = useState<Record<string, unknown>>({});
    const [expandGenUseAliyunOss, setExpandGenUseAliyunOss] = useState(false);
    const [expandGlobalOssEnabled, setExpandGlobalOssEnabled] = useState(false);
    const [expandOssConfigured, setExpandOssConfigured] = useState(false);
    const [expandMediaHostingProvider, setExpandMediaHostingProvider] = useState(getMediaHostingProvider());
    const [activeDropdown, setActiveDropdown] = useState<{ nodeId: string; type: string } | null>(null);
    const [loading, setLoading] = useState(false);
    const submissionInFlightRef = useRef(false);
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const dragRef = useRef<{
        handle: ExpandHandle;
        startX: number;
        startY: number;
        startW: number;
        startH: number;
        previewScale: number;
        startFrameOffset: { x: number; y: number };
        startSubjectOffset: { x: number; y: number };
    } | null>(null);
    const imageLoadRetryRef = useRef(0);
    const ownedExpandBlobRef = useRef<string | null>(null);
    const subjectDragRef = useRef<{ startX: number; startY: number; startOffsetX: number; startOffsetY: number } | null>(null);
    const useCanvasPortal = Boolean(canvasPortalEl && sourceNode && view);
    const embeddedStageRef = useRef<HTMLDivElement>(null);
    const [embeddedStageSize, setEmbeddedStageSize] = useState({ width: 720, height: 340 });
    useEffect(() => {
        if (!embedded || !isOpen || !embeddedStageRef.current) return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry.contentRect.width > 0) setEmbeddedStageSize({ width: entry.contentRect.width, height: entry.contentRect.height });
        });
        observer.observe(embeddedStageRef.current);
        return () => observer.disconnect();
    }, [embedded, isOpen]);

    const isModelDropdownOpen =
        activeDropdown?.nodeId === EXPAND_TOOLBAR_NODE_ID && activeDropdown?.type === 'model';
    const isScaleDropdownOpen =
        activeDropdown?.nodeId === EXPAND_TOOLBAR_NODE_ID && activeDropdown?.type === 'expand_scale';
    const liveSourceNode = useMemo(() => {
        if (!sourceNode) return undefined;
        return nodes?.find((n) => n.id === sourceNode.id) ?? sourceNode;
    }, [nodes, sourceNode]);

    const imageConfigList = useMemo(
        () =>
            buildExpandToolImageConfigList(imageConfigs, false, {
                includeJimengNative: true,
            }),
        [imageConfigs],
    );
    const {
        visibleModels: channelImageConfigs,
        selectedChannel: expandChannel,
        onSelectChannel: onSelectExpandChannel,
        menuWidth: expandChannelMenuWidth,
        activeGatewayHidden: expandActiveGatewayHidden,
    } = useGenModelChannelFilter(imageConfigList);
    const expandNonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(imageConfigList, resolveGenModelChannel),
        [imageConfigList],
    );
    const expandModelBtnRef = useRef<HTMLButtonElement>(null);
    const expandModelOptionKeys = useMemo(
        () => channelImageConfigs.map((c) => c.id),
        [channelImageConfigs],
    );

    const effectiveConfigId = configId || imageConfigList[0]?.id || '';
    const currentConfig =
        imageConfigs.find((c) => c.id === effectiveConfigId) || imageConfigList.find((c) => c.id === effectiveConfigId);
    const currentModel = currentConfig?.id || currentConfig?.modelName || '';
    const expandTriggerLabel = currentConfig
        ? formatGenModelChannelLabel(currentConfig)
        : 'Model';
    const isExpandGpt2SizeToolbar = isGptImage2OfficialSizeUiModel(currentModel);
    useOpenRouterSendPlatform();
    const showExpandThirdPartyPlatformUi =
        !!currentConfig && shouldShowGatewayKeyPicker(currentConfig, globalBaseUrl);
    const expandPlatformGroup = String(expandSettings.platformGroup || PLATFORM_GROUP_AUTO).trim() || PLATFORM_GROUP_AUTO;
    const resolutionOptions = getResolutionsForModel(currentModel);
    const expandRatio = String(expandSettings.ratio || expandSettings.gptImage2AspectRatio || 'Auto');
    const expandResolution = String(expandSettings.resolution || expandSettings.gptImage2Resolution || '');

    const patchExpandSettings = useCallback((patch: Record<string, unknown>) => {
        setExpandSettings((prev) => ({ ...prev, ...patch }));
    }, []);

    const expandQualityOptions = useMemo(() => {
        const show =
            isGptImage2FalModel(currentModel) ||
            isGptImage25FalModel(currentModel) ||
            isGptImage2ApiModel(currentModel) ||
            ((currentModel.includes('gpt-image') || currentModel.includes('gpt-4o-image')) &&
                !isGptImage2ApiModel(currentModel));
        if (!show) return undefined;
        const values =
            isGptImage2ApiModel(currentModel) || isGptImage25FalModel(currentModel)
                ? [...getGptImageFamilyQualityOptions(currentModel)]
                : isGptImage2FalModel(currentModel)
                  ? ['auto', 'high', 'medium', 'low']
                  : ['standard', 'hd'];
        return values.map((q) => ({
            value: q,
            label: isGptImage2FalModel(currentModel)
                ? GPT_IMAGE_2_FAL_QUALITY_LABELS[q] || q
                : isGptImage2ApiModel(currentModel) || isGptImage25FalModel(currentModel)
                  ? getGptImageFamilyQualityLabels(currentModel)[q] || q
                  : q === 'hd'
                    ? 'HD'
                    : 'Std',
        }));
    }, [currentModel]);

    const selectedExpandQuality = useMemo(() => {
        if (!expandQualityOptions?.length) return undefined;
        if (isGptImage2ApiModel(currentModel) || isGptImage25FalModel(currentModel)) {
            return resolveGptImageFamilyApiQuality(
                currentModel,
                expandSettings.gptImageQuality as string,
                getModelSettings(currentModel)?.gptImageQuality,
            );
        }
        return String(
            (expandSettings.gptImageQuality as string) ||
                (isGptImage2FalModel(currentModel) ? 'high' : 'standard'),
        );
    }, [expandQualityOptions, currentModel, expandSettings.gptImageQuality]);

    const applyExpandQuality = useCallback(
        (q: string) => {
            patchExpandSettings({ gptImageQuality: q });
            saveModelSettings(currentModel, { gptImageQuality: q });
        },
        [currentModel, patchExpandSettings],
    );

    const applyModelSelection = useCallback((id: string) => {
        setConfigId(id);
        const newSettings: Record<string, unknown> = { model: id };
        applyImageModelMemoryToNodeSettings(id, getModelSettings(id), newSettings);
        if (isAnyGptImageFalModel(id)) {
            normalizeAnyGptImageFalNodeSettings(id, newSettings);
            newSettings.ratio = 'Auto';
            newSettings.gptImage2AspectRatio = 'Auto';
            newSettings.gptImage2Resolution = 'auto';
            newSettings.gptImage2CustomSize = undefined;
        } else if (isGptImage2OfficialSizeUiModel(id)) {
            normalizeGptImage2NodeSettings(newSettings);
            newSettings.ratio = 'Auto';
            newSettings.gptImage2AspectRatio = 'Auto';
            newSettings.gptImage2Resolution = 'auto';
            newSettings.gptImage2CustomSize = undefined;
        } else if (isMuseImageFalModel(id)) {
            normalizeMuseImageFalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isMaiImage25ProFalModel(id)) {
            normalizeMaiImage25ProFalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isQwenImage3FalModel(id)) {
            normalizeQwenImage3FalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isMiniMaxH3ImageFalModel(id)) {
            normalizeMiniMaxH3ImageFalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isSeedream50LiteFalModel(id)) {
            normalizeSeedream50LiteFalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isSeedream50ProFalModel(id)) {
            normalizeSeedream50ProFalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isSeedream55FalModel(id)) {
            normalizeSeedream55FalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isGrokImagineImage20FalModel(id)) {
            normalizeGrokImagineImage20FalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else if (isGrokImagineImageFalModel(id)) {
            normalizeGrokImagineImageFalNodeSettings(newSettings);
            newSettings.ratio = 'Auto';
        } else {
            newSettings.ratio = 'Auto';
        }
        setExpandSettings(newSettings);
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        setScaleW(1.5);
        setScaleH(1.5);
        setExpandScale(1.5);
        setSubjectOffset({ x: 0, y: 0 });
        setFrameOffset({ x: 0, y: 0 });
        setAspectPreset('original');
        setIsFrameInteracting(false);
        setPrompt('');
        setActiveDropdown(null);
        const id = imageConfigList[0]?.id;
        if (!id) return;
        applyModelSelection(id);
        setExpandGenUseAliyunOss(
            Boolean((liveSourceNode?.settings as Record<string, unknown> | undefined)?.genUseAliyunOss),
        );
    }, [isOpen, imageUrl, imageConfigList, applyModelSelection]);

    useEffect(() => {
        const sync = () => {
            setExpandGlobalOssEnabled(isGlobalOssUploadEnabled());
            setExpandOssConfigured(isMediaHostingOssConfigured());
            setExpandMediaHostingProvider(getMediaHostingProvider());
        };
        sync();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    useEffect(() => {
        if (!isOpen || !effectiveConfigId || isExpandGpt2SizeToolbar) return;
        if (!resolutionOptions.length) return;
        const current = String(expandSettings.resolution || '');
        if (!current || !resolutionOptions.includes(current)) {
            const next = resolveExpandUiResolution(effectiveConfigId, current);
            if (next) {
                patchExpandSettings({ resolution: next });
            }
        }
    }, [
        isOpen,
        effectiveConfigId,
        isExpandGpt2SizeToolbar,
        resolutionOptions,
        expandSettings.resolution,
        patchExpandSettings,
    ]);

    useEffect(() => {
        if (!isOpen || !effectiveConfigId) return;
        // 智能扩图输出比例锁定「自适应」，用户不可单独改比例
        const aspectLocked =
            expandRatio === 'Auto' &&
            String(expandSettings.gptImage2AspectRatio || 'Auto') === 'Auto';
        const gpt2ResLocked =
            !isExpandGpt2SizeToolbar ||
            String(expandSettings.gptImage2Resolution || 'auto').toLowerCase() === 'auto';
        if (aspectLocked && gpt2ResLocked) return;
        patchExpandSettings({
            ratio: 'Auto',
            gptImage2AspectRatio: 'Auto',
            ...(isExpandGpt2SizeToolbar
                ? { gptImage2Resolution: 'auto', gptImage2CustomSize: undefined }
                : {}),
        });
    }, [
        isOpen,
        effectiveConfigId,
        isExpandGpt2SizeToolbar,
        expandRatio,
        expandSettings.gptImage2AspectRatio,
        expandSettings.gptImage2Resolution,
        patchExpandSettings,
    ]);

    useEffect(() => {
        if (!isOpen || !activeDropdown || activeDropdown.nodeId !== EXPAND_TOOLBAR_NODE_ID) return;
        const onDocPointerDown = (evt: PointerEvent) => {
            const target = evt.target as HTMLElement | null;
            if (!target) return;
            if (target.closest('.node-dropdown-menu, [data-expand-toolbar]')) return;
            setActiveDropdown(null);
        };
        window.addEventListener('pointerdown', onDocPointerDown, true);
        return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
    }, [isOpen, activeDropdown]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (activeDropdown) setActiveDropdown(null);
            else onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [isOpen, activeDropdown, onClose]);

    useEffect(() => {
        if (!isOpen) {
            if (ownedExpandBlobRef.current) {
                URL.revokeObjectURL(ownedExpandBlobRef.current);
                ownedExpandBlobRef.current = null;
            }
            return;
        }
        if (!imageUrl) return;
        let cancelled = false;
        setResolvedImageUrl('');
        setImageNaturalSize(null);
        setIsResolvingImage(true);

        const recoverFromSourceNode = async (): Promise<string> => {
            const anchor = sourceNode;
            if (!anchor) return '';
            if (anchor.type === 'input-image') {
                const fromCrop = await resolveInputImageNodeContentForCrop(anchor);
                if (fromCrop.startsWith('blob:') || fromCrop.startsWith('data:')) {
                    return cloneImageUrlToOwnedBlobUrl(fromCrop);
                }
                return fromCrop;
            }
            if (anchor.type === 'gen-image' || anchor.type === 'gen-video') {
                const st = (anchor.settings || {}) as Record<string, unknown>;
                const idx = Math.max(0, Number(st.selectedMjImageIndex ?? 0));
                const fromGen = await resolveGenNodeOriginalUrlForCropExpand(anchor, imageUrl, idx);
                if (fromGen?.startsWith('blob:') || fromGen?.startsWith('data:')) {
                    return cloneImageUrlToOwnedBlobUrl(fromGen);
                }
                return fromGen || '';
            }
            return '';
        };

        const commitOwnedBlob = (raw: string): string => {
            if (!raw.startsWith('blob:')) return raw;
            if (ownedExpandBlobRef.current && ownedExpandBlobRef.current !== raw) {
                URL.revokeObjectURL(ownedExpandBlobRef.current);
            }
            ownedExpandBlobRef.current = raw;
            return raw;
        };

        (async () => {
            let url = '';
            try {
                if (imageUrl.startsWith('blob:')) {
                    url = commitOwnedBlob(imageUrl);
                } else if (imageUrl.startsWith('data:')) {
                    url = imageUrl;
                } else if (isCanvasLocalCacheMode() && sourceNode) {
                    url = await recoverFromSourceNode();
                    if (url.startsWith('blob:')) url = commitOwnedBlob(url);
                } else if (
                    sourceNode &&
                    (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video')
                ) {
                    const st = (sourceNode.settings || {}) as Record<string, unknown>;
                    const idx = Math.max(0, Number(st.selectedMjImageIndex ?? 0));
                    const resolved = await resolveGenNodeOriginalUrlForCropExpand(sourceNode, imageUrl, idx);
                    if (resolved?.startsWith('blob:') || resolved?.startsWith('data:')) {
                        url = commitOwnedBlob(await cloneImageUrlToOwnedBlobUrl(resolved));
                    } else {
                        url = resolved || imageUrl;
                    }
                } else if (sourceNode?.type === 'input-image') {
                    const resolved = await resolveInputImageNodeContentForCrop(sourceNode);
                    if (resolved.startsWith('blob:') || resolved.startsWith('data:')) {
                        url = commitOwnedBlob(await cloneImageUrlToOwnedBlobUrl(resolved));
                    } else {
                        url = resolved;
                    }
                } else if (contentStore.isContentRef(imageUrl)) {
                    await contentStore.init();
                    const resolved = await contentStore.get(contentStore.extractId(imageUrl));
                    if (resolved?.startsWith('blob:') || resolved?.startsWith('data:')) {
                        url = commitOwnedBlob(await cloneImageUrlToOwnedBlobUrl(resolved));
                    } else if (resolved) {
                        url = resolved;
                    }
                } else {
                    url = (await resolveImageUrlForDisplay(imageUrl)) || imageUrl;
                }

                if (url && isCanvasLocalCacheMode() && isOssPublicHttpUrl(url)) {
                    url = '';
                }

                if (!url && sourceNode) {
                    const recovered = await recoverFromSourceNode();
                    if (recovered.startsWith('blob:')) {
                        url = commitOwnedBlob(recovered);
                    } else {
                        url = recovered;
                    }
                }
            } catch {
                try {
                    const recovered = await recoverFromSourceNode();
                    if (recovered.startsWith('blob:')) {
                        url = commitOwnedBlob(recovered);
                    } else {
                        url = recovered;
                    }
                } catch {
                    url = '';
                }
            }

            if (!cancelled) {
                setResolvedImageUrl(url);
                setIsResolvingImage(false);
            }
        })().catch(() => {
            if (!cancelled) {
                setResolvedImageUrl('');
                setIsResolvingImage(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [isOpen, imageUrl, sourceNode, imageResolveRevision]);

    const anchorNode = liveSourceNode ?? sourceNode;
    const nodeBoxWidth = anchorNode?.width || 260;
    const nodeBoxHeight = anchorNode?.height || 220;
    const naturalW = imageNaturalSize?.w ?? nodeBoxWidth;
    const naturalH = imageNaturalSize?.h ?? nodeBoxHeight;
    const coverDisplay = getCoverDisplayRectLocal(nodeBoxWidth, nodeBoxHeight, naturalW, naturalH);
    const baseWidth = coverDisplay.width;
    const baseHeight = coverDisplay.height;
    const frameW = baseWidth * scaleW;
    const frameH = baseHeight * scaleH;
    const maxOffsetX = Math.max(0, (frameW - baseWidth) / 2);
    const maxOffsetY = Math.max(0, (frameH - baseHeight) / 2);
    const clampedSubjectOffset = {
        x: Math.max(-maxOffsetX, Math.min(maxOffsetX, subjectOffset.x)),
        y: Math.max(-maxOffsetY, Math.min(maxOffsetY, subjectOffset.y)),
    };

    const worldEditorCenter = anchorNode
        ? {
              x: anchorNode.x + coverDisplay.left + coverDisplay.width / 2,
              y: anchorNode.y + coverDisplay.top + coverDisplay.height / 2,
          }
        : { x: 0, y: 0 };
    const frameWorldCenter = {
        x: worldEditorCenter.x + frameOffset.x,
        y: worldEditorCenter.y + frameOffset.y,
    };
    const previewScale = embedded ? dragRef.current?.previewScale ?? Math.min(1, Math.max(1, embeddedStageSize.width - 48) / frameW, Math.max(1, embeddedStageSize.height - 48) / frameH) : 1;
    const previewOffsetX = embedded && dragRef.current ? (frameOffset.x - dragRef.current.startFrameOffset.x) * previewScale : 0;
    const previewOffsetY = embedded && dragRef.current ? (frameOffset.y - dragRef.current.startFrameOffset.y) * previewScale : 0;
    const canvasZoom = embedded ? previewScale : view?.zoom && view.zoom > 0 ? view.zoom : 1;
    const hasExpansion = scaleW > 1.001 || scaleH > 1.001;
    const worldToolbarTop = frameWorldCenter.y + frameH / 2 + 20 / canvasZoom;

    const stopWheelPropagation = useCallback((e: React.WheelEvent) => {
        e.stopPropagation();
    }, []);

    const onHandleMouseDown = useCallback((e: React.MouseEvent, handle: ExpandHandle) => {
        e.preventDefault();
        e.stopPropagation();
        setIsFrameInteracting(true);
        setAspectPreset('custom');
        dragRef.current = {
            handle,
            startX: e.clientX,
            startY: e.clientY,
            startW: scaleW,
            startH: scaleH,
            previewScale: canvasZoom,
            startFrameOffset: frameOffset,
            startSubjectOffset: subjectOffset,
        };
        const onMove = (ev: MouseEvent) => {
            const d = dragRef.current;
            if (!d) return;
            const { dx: screenDx, dy: screenDy } = embedded
                ? { dx: (ev.clientX - d.startX) / canvasZoom, dy: (ev.clientY - d.startY) / canvasZoom }
                : canvasScreenDeltaToWorld(
                ev.clientX - d.startX,
                ev.clientY - d.startY,
                canvasZoom,
            );
            const dx = screenDx / Math.max(baseWidth, 1);
            const dy = screenDy / Math.max(baseHeight, 1);
            let nextW = d.startW;
            let nextH = d.startH;
            if (d.handle.includes('right')) nextW = clampExpandScale(d.startW + dx);
            if (d.handle.includes('left')) nextW = clampExpandScale(d.startW - dx);
            if (d.handle.includes('bottom')) nextH = clampExpandScale(d.startH + dy);
            if (d.handle.includes('top')) nextH = clampExpandScale(d.startH - dy);
            if (d.handle === 'left' || d.handle === 'right') nextH = d.startH;
            if (d.handle === 'top' || d.handle === 'bottom') nextW = d.startW;

            const widthDelta = (nextW - d.startW) * baseWidth;
            const heightDelta = (nextH - d.startH) * baseHeight;
            const nextFrameOffset = { ...d.startFrameOffset };
            const nextSubjectOffset = { ...d.startSubjectOffset };
            if (d.handle.includes('right')) {
                nextFrameOffset.x += widthDelta / 2;
                nextSubjectOffset.x -= widthDelta / 2;
            }
            if (d.handle.includes('left')) {
                nextFrameOffset.x -= widthDelta / 2;
                nextSubjectOffset.x += widthDelta / 2;
            }
            if (d.handle.includes('bottom')) {
                nextFrameOffset.y += heightDelta / 2;
                nextSubjectOffset.y -= heightDelta / 2;
            }
            if (d.handle.includes('top')) {
                nextFrameOffset.y -= heightDelta / 2;
                nextSubjectOffset.y += heightDelta / 2;
            }
            setScaleW(nextW);
            setScaleH(nextH);
            setFrameOffset(nextFrameOffset);
            setSubjectOffset(nextSubjectOffset);
        };
        const onUp = () => {
            dragRef.current = null;
            setIsFrameInteracting(false);
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [baseWidth, baseHeight, canvasZoom, embedded, scaleW, scaleH, frameOffset, subjectOffset]);

    const applyExpandAspect = useCallback((preset: ExpandAspectPreset) => {
        setAspectPreset(preset);
        const requestRatio = getExpandRequestRatio(preset);
        patchExpandSettings({
            ratio: requestRatio,
            gptImage2AspectRatio: requestRatio,
        });
        const next = getExpandPresetScales(baseWidth, baseHeight, preset, expandScale);
        setScaleW(next.scaleW);
        setScaleH(next.scaleH);
        setFrameOffset({ x: 0, y: 0 });
        setSubjectOffset({ x: 0, y: 0 });
        setActiveDropdown(null);
    }, [baseWidth, baseHeight, expandScale, patchExpandSettings]);

    const applyExpandScale = useCallback((nextScale: number) => {
        const safeScale = clampExpandScale(nextScale);
        setExpandScale(safeScale);
        setAspectPreset('original');
        const next = getExpandPresetScales(baseWidth, baseHeight, 'original', safeScale);
        setScaleW(next.scaleW);
        setScaleH(next.scaleH);
        setFrameOffset({ x: 0, y: 0 });
        setSubjectOffset({ x: 0, y: 0 });
        patchExpandSettings({
            ratio: 'Auto',
            gptImage2AspectRatio: 'Auto',
        });
        setActiveDropdown(null);
    }, [baseWidth, baseHeight, patchExpandSettings]);

    const onSubjectMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsFrameInteracting(true);
        subjectDragRef.current = { startX: e.clientX, startY: e.clientY, startOffsetX: subjectOffset.x, startOffsetY: subjectOffset.y };
        const onMove = (ev: MouseEvent) => {
            const d = subjectDragRef.current;
            if (!d) return;
            const { dx, dy } = embedded
                ? { dx: (ev.clientX - d.startX) / canvasZoom, dy: (ev.clientY - d.startY) / canvasZoom }
                : canvasScreenDeltaToWorld(ev.clientX - d.startX, ev.clientY - d.startY, canvasZoom);
            setSubjectOffset({
                x: d.startOffsetX + dx,
                y: d.startOffsetY + dy,
            });
        };
        const onUp = () => {
            subjectDragRef.current = null;
            setIsFrameInteracting(false);
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [canvasZoom, embedded, subjectOffset.x, subjectOffset.y]);

    const handleConfirm = useCallback(() => {
        if (!currentConfig || !resolvedImageUrl || submissionInFlightRef.current || !hasExpansion) return;
        submissionInFlightRef.current = true;
        setLoading(true);
        const modelId = currentConfig.modelName || currentConfig.id;
        const modelName = currentConfig.provider || currentConfig.modelName || currentConfig.id;
        const sourceOffsetXRatio = maxOffsetX <= 0 ? 0.5 : (clampedSubjectOffset.x + maxOffsetX) / (2 * maxOffsetX);
        const sourceOffsetYRatio = maxOffsetY <= 0 ? 0.5 : (clampedSubjectOffset.y + maxOffsetY) / (2 * maxOffsetY);

        const ratioSnapshot = getExpandRequestRatio(aspectPreset);
        let resolutionSnapshot =
            expandResolution || resolveExpandUiResolution(currentModel) || 'Auto';
        if (isExpandGpt2SizeToolbar) {
            resolutionSnapshot = String(
                expandSettings.gptImage2Resolution || expandSettings.resolution || resolutionSnapshot,
            );
        }

        const qualityValue = isGptImage2ApiModel(currentModel) || isGptImage25FalModel(currentModel)
            ? resolveGptImageFamilyApiQuality(currentModel, expandSettings.gptImageQuality as string,
                getModelSettings(currentModel)?.gptImageQuality)
            : String(expandSettings.gptImageQuality || (isGptImage2FalModel(currentModel) ? 'high' : 'standard'));

        void submitExpandImage({
            documentSession,
            imageUrl: resolvedImageUrl,
            onStart: context => onStartGenerate?.(modelId, modelName, context),
            onClose,
            fallback: { onSuccess: urls => onSuccess?.(urls, modelId, modelName), onError, onProgress, onRemoteTaskId },
            run: (requestUrl, callbacks) => runExpandImage(
            requestUrl,
            ratioSnapshot,
            prompt.trim() || '基于原图自然扩展画面，保持风格一致',
            currentConfig,
            aspectPreset === 'original' || aspectPreset === 'custom' ? expandScale : 1,
            scaleW,
            scaleH,
            resolutionSnapshot,
            {
                quality: qualityValue,
                background: String(expandSettings.gptImageBackground || 'auto'),
                outputFormat: String(expandSettings.gptImageOutputFormat || 'png'),
                moderation: String(expandSettings.gptImageModeration || 'auto'),
                sourceOffsetXRatio,
                sourceOffsetYRatio,
                onRemoteTaskId: callbacks.onRemoteTaskId,
                onProgress: callbacks.onProgress,
                platformGroup: expandPlatformGroup,
                genUseAliyunOss: expandGenUseAliyunOss,
            },
            ),
        }).finally(() => {
            submissionInFlightRef.current = false;
            setLoading(false);
        });
    }, [
        documentSession,
        currentConfig,
        currentModel,
        resolvedImageUrl,
        maxOffsetX,
        maxOffsetY,
        clampedSubjectOffset.x,
        clampedSubjectOffset.y,
        onStartGenerate,
        onClose,
        runExpandImage,
        expandRatio,
        aspectPreset,
        expandScale,
        expandResolution,
        isExpandGpt2SizeToolbar,
        expandSettings,
        prompt,
        scaleW,
        scaleH,
        expandPlatformGroup,
        expandGenUseAliyunOss,
        hasExpansion,
        onRemoteTaskId,
        onProgress,
        onSuccess,
        onError,
    ]);

    if (!isOpen) return null;

    const toolbarShellClass = `pointer-events-auto absolute z-[130] flex max-w-[calc(100vw-32px)] flex-col items-center overflow-visible`;
    const toolbarBarClass = `flex w-max max-w-[calc(100vw-32px)] items-center overflow-visible rounded-full border shadow-2xl backdrop-blur-xl ${
        isDark ? 'border-white/10 bg-[#171717]/95 text-zinc-100' : 'border-zinc-200 bg-white/95 text-zinc-800 shadow-md'
    }`;

    const editor = (
        <div data-expand-editor className={embedded ? 'relative flex flex-col gap-4' : 'absolute pointer-events-none'} style={useCanvasPortal ? { inset: 0 } : {}}>
            {!embedded && <div
                aria-hidden
                className="pointer-events-auto absolute z-[118] bg-black/15"
                style={embedded ? { inset: 0 } : { left: -100000, top: -100000, width: 200000, height: 200000 }}
                onMouseDown={(event) => event.stopPropagation()}
                onWheel={(event) => event.stopPropagation()}
            />}
            <div ref={embeddedStageRef} data-expand-stage style={embedded ? { position: 'relative', height: 'var(--sg-tool-preview-height, 340px)', overflow: 'hidden', borderRadius: 12, background: '#111112' } : { display: 'contents' }}>
            <div
                className="pointer-events-auto absolute z-[125]"
                style={
                    useCanvasPortal
                        ? { left: frameWorldCenter.x, top: frameWorldCenter.y, transform: 'translate(-50%, -50%)' }
                        : embedded
                          ? { left: `calc(50% + ${previewOffsetX}px)`, top: `calc(50% + ${previewOffsetY}px)`, transform: `translate(-50%, -50%) scale(${previewScale})` }
                          : { left: '50%', top: '42%', transform: 'translate(-50%, -50%)', position: 'fixed' }
                }
            >
                <ExpandFrame
                    width={frameW}
                    height={frameH}
                    baseWidth={baseWidth}
                    baseHeight={baseHeight}
                    imageUrl={resolvedImageUrl}
                    imageOffset={clampedSubjectOffset}
                    resolving={isResolvingImage}
                    showGrid={isFrameInteracting}
                    onImageMouseDown={onSubjectMouseDown}
                    onImageLoad={(event) => {
                        imageLoadRetryRef.current = 0;
                        const img = event.currentTarget;
                        const w = img.naturalWidth || img.width || 0;
                        const h = img.naturalHeight || img.height || 0;
                        if (w > 0 && h > 0) setImageNaturalSize({ w, h });
                    }}
                    onImageError={() => {
                        if (isResolvingImage || imageLoadRetryRef.current >= 2) return;
                        imageLoadRetryRef.current += 1;
                        setImageResolveRevision((revision) => revision + 1);
                    }}
                    onHandleMouseDown={onHandleMouseDown}
                />
            </div>
            </div>

            <div
                data-expand-toolbar
                className={toolbarShellClass}
                style={
                    useCanvasPortal
                        ? {
                              left: frameWorldCenter.x,
                              top: worldToolbarTop,
                              transform: `translateX(-50%) scale(${1 / canvasZoom})`,
                              transformOrigin: 'top center',
                          }
                        : embedded ? { position: 'relative', width: '100%', maxWidth: '100%' }
                        : { left: '50%', top: '75%', transform: 'translateX(-50%)', position: 'fixed' }
                }
                onMouseDown={(e) => e.stopPropagation()}
                onWheelCapture={stopWheelPropagation}
                data-model-select-area
            >
                <div
                    className={`${toolbarBarClass} expand-toolbar-row relative mb-2 min-h-[40px] shrink-0 flex-nowrap justify-start gap-1.5 px-2.5 py-1.5`}
                    data-model-select-area
                >
                    {!embedded && <><button
                        type="button"
                        onClick={onClose}
                        className={`h-8 w-8 inline-flex shrink-0 items-center justify-center rounded-full ${
                            isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-black/5 text-zinc-700'
                        }`}
                    >
                        <X size={16} />
                    </button>
                    <div className={`mx-0.5 h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-zinc-300'}`} />
                    </>}

                    <ExpandRatioBar
                        aspect={aspectPreset}
                        scale={expandScale}
                        baseWidth={baseWidth}
                        baseHeight={baseHeight}
                        isDark={isDark}
                        scaleMenuOpen={isScaleDropdownOpen}
                        onToggleScaleMenu={() => {
                            setActiveDropdown(
                                isScaleDropdownOpen
                                    ? null
                                    : { nodeId: EXPAND_TOOLBAR_NODE_ID, type: 'expand_scale' },
                            );
                        }}
                        onSelectScale={applyExpandScale}
                        onSelectAspect={applyExpandAspect}
                    />
                    <div className={`mx-0.5 h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-zinc-300'}`} />

                    {imageConfigList.length > 0 ? (
                        <div
                            className="relative min-w-0 max-w-[8.5rem] shrink"
                            data-model-select-area
                        >
                            <button
                                ref={expandModelBtnRef}
                                type="button"
                                title={currentConfig ? expandTriggerLabel : tUi("扩图模型")}
                                data-qiaodoumayi-gen-model="true"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveDropdown(
                                        isModelDropdownOpen
                                            ? null
                                            : { nodeId: EXPAND_TOOLBAR_NODE_ID, type: 'model' },
                                    );
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                                aria-label={tUi("扩图模型")}
                                className={`${expandBareBtnClass(isDark, isModelDropdownOpen)} w-full`}
                            >
                                <ModelBrandLogo
                                    modelId={currentModel}
                                    kind="image"
                                    isDark={isDark}
                                    config={currentConfig}
                                    size={13}
                                    fallback={
                                        <ImageIcon size={13} className="shrink-0 block" aria-hidden />
                                    }
                                />
                                <span className="min-w-0 flex-1 truncate text-left font-medium leading-none">
                                    {tUi(expandTriggerLabel)}
                                </span>
                            </button>
                            <GenNodePortalDropdownMenu
                                open={isModelDropdownOpen}
                                anchorRef={expandModelBtnRef}
                                isDark={isDark}
                                className="rounded-xl"
                                menuWidth={expandChannelMenuWidth}
                                maxHeight={360}
                                placement="above"
                                scrollToSelectedKey={effectiveConfigId}
                                orderedOptionKeys={expandModelOptionKeys}
                                sidebar={isSplitChannelStyle ? (
                                    <GenModelChannelRail
                                        isDark={isDark}
                                        selected={expandChannel}
                                        onSelect={onSelectExpandChannel}
                                        nonEmptyChannelValues={expandNonEmptyChannelValues}
                                    />
                                ) : undefined}
                                header={isSplitChannelStyle ? (
                                    <GenModelChannelSubBar
                                        isDark={isDark}
                                        selected={expandChannel}
                                    />
                                ) : (
                                    <GenModelChannelBar
                                        isDark={isDark}
                                        selected={expandChannel}
                                        onSelect={onSelectExpandChannel}
                                        nonEmptyChannelValues={expandNonEmptyChannelValues}
                                    />
                                )}
                            >
                                {channelImageConfigs.length === 0 ? (
                                    <div className={`px-2 py-3 text-center text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {expandActiveGatewayHidden ? tUi('当前网关已隐藏，请先切换至其他可见网关') : tUi("当前渠道下没有模型")}</div>
                                ) : channelImageConfigs.map((c) => (
                                    <button
                                        key={c.id}
                                        type="button"
                                        {...(effectiveConfigId === c.id
                                            ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const }
                                            : {})}
                                        {...{ [DROPDOWN_OPTION_KEY_ATTR]: c.id }}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            applyModelSelection(c.id);
                                            setActiveDropdown(null);
                                        }}
                                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                                            isDark
                                                ? 'hover:bg-zinc-800 text-zinc-300'
                                                : 'hover:bg-zinc-100 text-zinc-700'
                                        } ${effectiveConfigId === c.id ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                    >
                                        <span className="flex min-w-0 items-center gap-1.5 leading-none">
                                            <ModelBrandLogo
                                                modelId={c.id}
                                                kind="image"
                                                isDark={isDark}
                                                config={c}
                                                size={13}
                                                fallback={
                                                    <ImageIcon
                                                        size={13}
                                                        className="shrink-0 block"
                                                        aria-hidden
                                                    />
                                                }
                                            />
                                            <span className="font-medium whitespace-nowrap leading-none self-center">
                                                {formatGenModelChannelLabel(c)}
                                            </span>
                                        </span>
                                    </button>
                                ))}
                            </GenNodePortalDropdownMenu>
                        </div>
                    ) : null}

                    <div
                        className="ml-auto flex min-w-0 shrink flex-nowrap items-center justify-end gap-1 overflow-visible"
                    >
                        {!expandGlobalOssEnabled && expandOssConfigured ? (
                            <label
                                className={`${expandDropdownBtnClass(isDark)} cursor-pointer shrink-0`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title={getMediaHostingNodeToggleTitle(expandMediaHostingProvider)}
                            >
                                <input
                                    type="checkbox"
                                    checked={expandGenUseAliyunOss}
                                    onChange={(e) => setExpandGenUseAliyunOss(e.target.checked)}
                                    className="h-3 w-3 cursor-pointer"
                                />
                                <span>{getMediaHostingNodeToggleLabel(expandMediaHostingProvider)}</span>
                            </label>
                        ) : null}

                        {showExpandThirdPartyPlatformUi ? (
                            <div className="min-w-0 max-w-[5.75rem] shrink" onMouseDown={(e) => e.stopPropagation()}>
                                <PlatformGroupPicker
                                    platformGroup={expandPlatformGroup}
                                    modelName={currentConfig?.modelName || currentModel}
                                    modelId={currentModel}
                                    modelConfigId={currentConfig?.id}
                                    uiResolution={expandResolution}
                                    isDark={isDark}
                                    compact
                                    truncateHead3={false}
                                    buttonVariant="bare"
                                    menuPlacement="above"
                                    className="!max-w-full"
                                    onGroupChange={(group) => {
                                        patchExpandSettings({ platformGroup: group });
                                        saveModelSettings(currentModel, { platformGroup: group });
                                    }}
                                />
                            </div>
                        ) : null}

                        <div className="expand-toolbar-size-slot shrink-0 overflow-visible">
                            {isExpandGpt2SizeToolbar ? (
                                <GptImage2SizeControls
                                    variant="dropdown"
                                    nodeId={EXPAND_TOOLBAR_NODE_ID}
                                    isDark={isDark}
                                    currentModel={currentModel}
                                    settings={expandSettings}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    qualityOptions={expandQualityOptions}
                                    selectedQuality={selectedExpandQuality}
                                    onSelectQuality={applyExpandQuality}
                                    hideAspectRatio
                                    popoverButtonVariant="bare"
                                    onApply={(patch) => {
                                        patchExpandSettings({
                                            ...patch,
                                            ratio: 'Auto',
                                            gptImage2AspectRatio: 'Auto',
                                            gptImage2Resolution: 'auto',
                                        });
                                    }}
                                    onSaveModelMemory={(patch) =>
                                        saveModelSettings(currentModel, {
                                            ...patch,
                                            aspectRatio: 'Auto',
                                            gptImage2AspectRatio: 'Auto',
                                            gptImage2Resolution: 'auto',
                                        })
                                    }
                                />
                            ) : (
                                <GenRatioResolutionPopover
                                    nodeId={EXPAND_TOOLBAR_NODE_ID}
                                    isDark={isDark}
                                    dropdownType="expand_size"
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    selectedRatio="Auto"
                                    ratioOptions={['Auto']}
                                    onSelectRatio={() => {
                                        patchExpandSettings({ ratio: 'Auto', gptImage2AspectRatio: 'Auto' });
                                    }}
                                    hideRatioSection
                                    buttonVariant="bare"
                                    resolutionOptions={resolutionOptions}
                                    selectedResolution={
                                        resolutionOptions.includes(expandResolution)
                                            ? expandResolution
                                            : resolutionOptions[0]
                                    }
                                    onSelectResolution={(res) => {
                                        patchExpandSettings({
                                            resolution: res,
                                            ratio: 'Auto',
                                            gptImage2AspectRatio: 'Auto',
                                        });
                                        saveModelSettings(currentModel, { resolution: res, aspectRatio: 'Auto' });
                                    }}
                                    qualityOptions={expandQualityOptions}
                                    selectedQuality={selectedExpandQuality}
                                    onSelectQuality={applyExpandQuality}
                                />
                            )}
                        </div>

                    </div>
                </div>

                <div data-expand-composer className={`${toolbarBarClass} min-h-[48px] w-[min(840px,calc(100vw-32px))] gap-2 px-4 py-2`} style={embedded ? { width: '100%' } : undefined}>
                    <input
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                handleConfirm();
                            }
                        }}
                        placeholder={tUi("描述你想如何扩展画面，不填将基于原图生成")}
                        aria-label={tUi("扩图描述输入")}
                        className={`h-8 min-w-0 flex-1 bg-transparent text-[13px] outline-none ${
                            isDark
                                ? 'text-zinc-100 placeholder:text-zinc-500'
                                : 'text-zinc-800 placeholder:text-zinc-400'
                        }`}
                    />
                    <button
                        type="button"
                        disabled={loading || !hasExpansion}
                        title={hasExpansion ? tUi("开始扩图") : tUi("请先扩展至少一条边")}
                        onClick={handleConfirm}
                        aria-label={tUi("开始扩图")}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 ${
                            isDark
                                ? 'bg-white text-black hover:bg-zinc-200'
                                : 'bg-zinc-900 text-white hover:bg-black'
                        }`}
                    >
                        <ArrowUp size={16} strokeWidth={2.4} />
                    </button>
                </div>
            </div>
        </div>
    );

    if (useCanvasPortal && canvasPortalEl) return createPortal(editor, canvasPortalEl);
    if (embedded) return editor;
    return <div className="fixed inset-0 z-[120] bg-black/45">{editor}</div>;
};

export default ExpandModal;
