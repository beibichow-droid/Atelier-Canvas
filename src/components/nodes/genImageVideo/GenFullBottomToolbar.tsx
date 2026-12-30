import { isKlingOfficialModel } from '../../../config/klingOfficial';
import { downloadNb3SvgFile } from '../../../utils/nanoBanana3SvgDownload';
import { isOpenAiImageOfficialModel } from '../../../config/officialImageModels';
import { isMuseVideoModel, MUSE_VIDEO_VIP_RATIOS } from '../../../utils/museVideo';
import { museVideoChannelGroup } from '../../../utils/soonVideoApi';
import { MuseVideoSettings } from './MuseVideoSettings';
import {
    GoogleOfficialImageSettings,
    NanoBanana3FalSettings,
    formatGoogleOfficialImageSummary,
    formatNanoBanana3FalSummary,
} from './NanoBanana3FalSettings';
import {
    googleVeoOfficialSupportsReferenceAndExtend,
    isGoogleImageOfficialModel,
    isNanoBanana3OfficialModel,
} from '../../../config/googleOfficialModels';
import { getJimengCanvasFixedImageCount, getJimengCanvasModel } from '../../../utils/jimengCanvasModels';
import { KlingOfficialSettings } from '../../UI/KlingOfficialSettings';
import { prepareGenVideoResolutionChange, prepareGenVideoDurationChange } from './prepareGenVideoParamChange';
import { prepareGenVideoModeChange, prepareGenVideoFramesChange, listVideoGenModeOptions } from './prepareGenVideoModeChange';
import { resolveGenQualityControls, usesGenQualityMemory } from './resolveGenQualityControls';
import { prepareGenRatioChange, prepareGptImageSizeChange } from './prepareGenSizeChange';
import { GenModelPicker } from './GenModelPicker';
import { GEMINI_WEB_EFFORTS, geminiMediaMode, geminiVideoMode, geminiVideoSettings, geminiImageSettings } from '../../../config/geminiWebModels';
import { GenSlidingSegmentedRow } from '../../UI/SlidingSegmentedRow';
import { flowImageOptions, flowVideoOptions, isFlowWebModel, FLOW_THINKING_LEVELS } from '../../../config/flowWebModels';
import { GenSubmitButton } from './GenSubmitButton';
import { PromptEnhanceControl } from '../../UI/PromptEnhanceControl';
import { VoiceInputControl } from '../../../features/voiceInput';
import { prepareGenModelSelection } from './prepareGenModelSelection';

import React, { memo, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { apiConfigManager } from '../../../config';
import {
    SOON_MJ_LEGACY_API_MODEL,
    SOON_MJ_V9_API_MODEL,
    SOON_MJ_V9_BLEND_RATIOS,
    SOON_MJ_V9_QUALITIES,
    SOON_MJ_V9_RATIOS,
    isSoonStudioMjBaseUrl,
    resolveSoonMjV9Action,
    resolveSoonMjV9Quality,
} from '../../../utils/midjourneyV9Soon';
import { asElementRef } from '../../../utils/asElementRef';
import type { GenFullToolbarApi } from './genFullToolbarApi';

import {
    DROPDOWN_OPTION_SELECTED_ATTR,
    DROPDOWN_OPTION_KEY_ATTR,
} from '../../../utils/dropdownScrollToSelected';
import { flushSync } from 'react-dom';

import { Video, ImagePlus, ChevronDown, Check, Camera, SlidersHorizontal } from 'lucide-react';
import {
    isKlingV25TurboUiModel,
    isKlingV26UiModel,
    isKlingV3UiModel,
    isWan30VideoFamily,
    isWan30PrimeFalModel,
    showsKlingSubjectUiModel,
    showsKlingMultiShotUiModel,
    isSeedance20FalModel,
    isSeedance20FastFalModel,
    isSeedance25FlashFalModel,
    isSeedance25FalModel,
    isSeedance26FalModel,
    isSeedance26SoonModel,
    isSeedance25ApiWorkflowModel,
    supportsSeedream55Background,
    SEEDREAM_55_BACKGROUND_OPTIONS,
    SEEDREAM_55_BACKGROUND_LABELS,
    mapSeedream55Background,
    MJ_VERSIONS,
    isNanoBanana2FalModel,
    isGemini31FlashImageFalModel,
    isGemini31FlashLiteImageFalModel,
    isGeminiNanoBanana21FalModel,
    isNanoBananaFalModel,
    isAnyNanoBananaFalModel,
    isMuseImageFalModel,
    isMaiImage25ProFalModel,
    isFibo2GenerateFalModel,
    isQwenImage3FalModel,
    isMiniMaxH3ImageFalModel,
    isKlingV4ImageFalModel,
    isKlingV4LongImageFalModel,
    isVeoVideoUiModel,
} from '../../../config/api.constants';
import {
    KLING_V4_IMAGE_FAL_MODEL_ID,
    KLING_V4_IMAGE_FAL_RESULT_TYPES,
    KLING_V4_IMAGE_FAL_RESULT_TYPE_LABELS,
    KLING_V4_IMAGE_FAL_SERIES_AMOUNTS,
    resolveKlingV4ImageFalResultType,
    resolveKlingV4ImageFalSeriesAmount,
} from '../../../utils/klingV4ImageFal';
import {
    KLING_V4_LONG_IMAGE_FAL_MODEL_ID,
    KLING_V4_LONG_IMAGE_FAL_LENGTHS,
    KLING_V4_LONG_IMAGE_FAL_LENGTH_LABELS,
    KLING_V4_LONG_IMAGE_FAL_SKILLS,
    KLING_V4_LONG_IMAGE_FAL_SKILL_LABELS,
    KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDERS,
    KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDER_LABELS,
    formatKlingV4LongImageFalSummary,
    resolveKlingV4LongImageFalLength,
    resolveKlingV4LongImageFalSkill,
    resolveKlingV4LongImageFalWebpageRefOrder,
} from '../../../utils/klingV4LongImageFal';

import { getCompactGenViewportResizePatch, hasCompactGenDisplayedMedia } from './utils/compactPreviewUtils';
import { clearCanvasNodeSizeLive } from '../../../utils/canvasNodeSizeLive';
import {
    armCompactGenViewportSizeTransition,
    commitCompactGenViewportSizeTransitionStart,
} from '../../../utils/canvasNodeViewportSizeTransition';

import { getModelSettings, saveModelSettings, saveLastUsedModel, type ModelSettings } from '../../../utils/modelSettingsMemory';
import { resolveToolbarRatioLabelForModel } from '../../../utils/genImageRatioLabel';
import { PlatformGroupPicker } from '../../UI/PlatformGroupPicker';
import { CodexImageAccountBadge } from '../../UI/CodexImageAccountBadge';

import {
    isGrokImagineImage20UiModel,
    GROK_IMAGINE_IMAGE_20_MODEL_ID,
    GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID,
    GROK_IMAGINE_IMAGE_FAL_MODEL_ID,
    GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID,
} from '../../../config/api.constants';

import { GenNodePortalDropdownMenu } from '../../UI/GenNodePortalDropdownMenu';
import { GenRatioResolutionPopover } from '../../UI/GenRatioResolutionPopover';
import { GenVideoSettingsPopover } from '../../UI/GenVideoSettingsPopover';
import { MetasoH3Settings } from '../../UI/MetasoH3Settings';
import { MetasoHappyWanSettings } from '../../UI/MetasoHappyWanSettings';
import { isMiniMaxH3MetasoModel, METASO_HAPPYWAN_MODEL } from '../../../config/api.constants';
import { metasoH3Mode } from '../../../hooks/useGeneration/minimaxH3MetasoRequestAdapter';
import { METASO_IMAGE_MODEL_ID } from '../../../config/metasoImage';
import { LocalGenerationSettings, localGenerationSummary } from '../../UI/LocalGenerationSettings';
import { getCustomModelConfig, resolveModelUiTemplateId } from '../../../config/customModelTemplates';
import { formatCustomMediaSizePreview, getCustomMediaSizeBindings } from '../../../config/customMediaProtocol';
import { getRunwareModel } from '../../../config/runwareModels';
import { getRunningHubModel } from '../../../config/runningHubModels';

/** 自定义接口挂了 GPT Image 2.6 画布控件，且请求体映射了 $outputFormat 时，复用 2.6 的格式选择。 */
function isCustomGptImage26Ui(model: string): boolean {
    const custom = getCustomModelConfig(model);
    return !!custom?.customProtocol && JSON.stringify(custom.customProtocol.body).includes('"$outputFormat"')
        && isGptImage26Model(resolveModelUiTemplateId(custom, model));
}
import { resolveCustomVideoControls } from '../../../config/customVideoControls';
import {
    applyGrok15ToolbarVoiceToggle,
    resolveVideoToolbarParamOptions,
} from '../../../utils/genVideoSettingsParams';
import { isGrok15VideoUiModel } from '../../../utils/grokImagineVideo15Fal';
import { isGeminiOmniFlashCanvasModel } from '../../../utils/geminiOmniFlashSoon';
import { isFlux3VideoFalModel } from '../../../utils/flux3VideoFal';
import { isKlingO3FalFamily,
    klingNative4kFalWorkflowShowsKeepAudio,
    klingNative4kFalWorkflowShowsSound,
    KLING_NATIVE_4K_SETTINGS_KEEP_AUDIO_KEY,
    KLING_NATIVE_4K_SETTINGS_SOUND_KEY,
    resolveKlingNative4kFalWorkflowMode,
} from '../../../utils/klingNative4kFal';
import {
    isHappyHorseFalModel,
    happyHorseFalWorkflowShowsAudioSetting,
    HAPPY_HORSE_SETTINGS_AUDIO_KEY,
    resolveHappyHorseFalWorkflowMode,
} from '../../../utils/happyHorseFal';
import { isReplicateModel } from '../../../utils/replicate';
import { isKling45Model, kling45SupportsAdaptiveDuration, KLING_45_FAL, KLING_45_RUNWARE_ID, KLING_45_RUNNINGHUB_ID } from '../../../utils/kling45Fal';
import { isKlingV4FalModel } from '../../../utils/klingV4Fal';
import {
    isGptImage2ApiModel,
    isGptImage2OfficialFormatModel,
    isGptImage2OfficialSizeUiModel,
    isGptImage26Model,
    resolveGptImage2Background,
    resolveGptImage2OfficialApiSizeFromNodeSettings,
    resolveGptImage26OutputFormat,
    resolveGptImage26GifParams,
    GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS,
    GPT_IMAGE_26_OUTPUT_FORMAT_LABELS,
    GPT_IMAGE_26_GIF_FRAME_COUNT_OPTIONS,
    GPT_IMAGE_26_GIF_FRAME_DURATION_OPTIONS,
} from '../../../utils/gptImage2OfficialSize';
import { GptImage2SizeControls } from '../GptImage2SizeControls';
import {
    isGptImage26SoonModel,
    isGptImage26_1kSoonModel,
    resolveGptImage26SoonOutputFormat,
    resolveGptImage26_1kSoonOutputFormat,
    GPT_IMAGE_26_SOON_OUTPUT_FORMATS,
    GPT_IMAGE_26_1K_SOON_OUTPUT_FORMATS,
    GPT_IMAGE_26_SOON_OUTPUT_FORMAT_LABELS,
    GPT_IMAGE_26_SOON_BACKGROUNDS,
    GPT_IMAGE_26_SOON_BACKGROUND_LABELS,
} from '../../../utils/gptImage26Soon';

import {
    GPT_IMAGE_2_FAL_MODEL_ID,
    GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID,
    GPT_IMAGE_25_FLARE_FAL_MODEL_ID,
    GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID,
    GPT_IMAGE_2_FAL_FORMAT_LABELS,
} from '../../../utils/gptImage2Fal';
import { NANO_BANANA_2_FAL_MODEL_ID, NANO_BANANA_2_FAL_FORMAT_LABELS } from '../../../utils/nanoBanana2Fal';
import { GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID, NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS } from '../../../utils/nanoBanana2FlashFal';
import { GEMINI_NANO_BANANA_21_FAL_MODEL_ID, NANO_BANANA_21_FAL_FORMAT_LABELS } from '../../../utils/nanoBanana21Fal';
import {
    isNanoBanana3FalModel,
    NANO_BANANA_3_FAL_MODEL_ID,
    NANO_BANANA_3_FAL_THINKING_LABELS,
} from '../../../utils/nanoBanana3Fal';
import {
    isGeminiNanoBanana3SoonModel,
    GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMATS,
    GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMAT_LABELS,
    GEMINI_NANO_BANANA_3_SOON_THINKING_LEVELS,
    resolveNanoBanana3SoonOutputFormat,
    resolveNanoBanana3SoonThinkingLevel,
} from '../../../utils/nanoBanana3Soon';
import { GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID, NANO_BANANA_LITE_FAL_FORMAT_LABELS } from '../../../utils/nanoBananaLiteFal';
import { NANO_BANANA_FAL_MODEL_ID, NANO_BANANA_FAL_FORMAT_LABELS } from '../../../utils/nanoBananaFal';
import { MUSE_IMAGE_FAL_MODEL_ID, MUSE_IMAGE_FAL_FORMAT_LABELS } from '../../../utils/museImageFal';
import { MAI_IMAGE_25_PRO_FAL_MODEL_ID, MAI_IMAGE_25_PRO_FAL_FORMAT_LABELS } from '../../../utils/maiImage25ProFal';
import {
    FIBO_2_GENERATE_FAL_MODEL_ID,
    FIBO_2_GENERATE_FAL_STYLE_LABELS,
    FIBO_2_GENERATE_FAL_STYLES,
} from '../../../utils/fibo2GenerateFal';
import { QWEN_IMAGE_3_FAL_MODEL_ID, QWEN_IMAGE_3_FAL_FORMAT_LABELS } from '../../../utils/qwenImage3Fal';
import { MINIMAX_H3_IMAGE_FAL_MODEL_ID, MINIMAX_H3_IMAGE_FAL_FORMAT_LABELS } from '../../../utils/minimaxH3ImageFal';
import { SEEDREAM_50_LITE_FAL_MODEL_ID } from '../../../utils/seedream50LiteFal';
import { SEEDREAM_50_PRO_FAL_MODEL_ID, SEEDREAM_50_PRO_US_FAL_MODEL_ID } from '../../../utils/seedream50ProFal';
import { SEEDREAM_55_FAL_MODEL_ID } from '../../../utils/seedream55Fal';
import {
    FAL_SAFETY_TOLERANCE_LABELS,
    FAL_SAFETY_TOLERANCE_OPTIONS,
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
} from '../../../utils/falNanoBananaCommon';
import { SORA_2_PRO_FAL_MODEL_ID } from '../../../utils/sora2VideoFal';
import {
    MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS,
    MINIMAX_H3_MAX_FAL_REFRAME_RATIOS,
    isMiniMaxH3MaxFalCameraEnabled,
    isMiniMaxH3MaxFalDirectorEnabled,
    isMiniMaxH3MaxFalLiveDirectorEnabled,
    isMiniMaxH3MaxFalLipSyncEnabled,
    isMiniMaxH3MaxFalLipSyncTranscriptionEnabled,
    isMiniMaxH3MaxFalReframeEnabled,
    isMiniMaxH3MaxFalModel,
    resolveMiniMaxH3MaxFalGenUiMode,
    resolveMiniMaxH3MaxFalPromptExpansion,
} from '../../../utils/minimaxH3MaxFal';
import { H3MaxFalCameraTrajectoryEditor } from './H3MaxFalCameraTrajectoryEditor';
import { stopH3MaxDirectorSession } from '../../../utils/minimaxH3MaxDirectorFal';
import { useH3MaxDirectorSession } from '../../../hooks/useH3MaxDirectorSession';
import {
    isSoraProModel,
} from '../../../config/api.constants';

import { useGenToolbarLayoutState } from './hooks/useGenToolbarLayoutState';
import { GenGenOssToggle } from './GenGenOssToggle';
import { GenModelApiFooter } from './GenModelApiFooter';
import { GenInlineDirectorBar } from '../GenInlineDirectorBar';
import { GenToolbarParamsFold } from './GenToolbarParamsFold';
import { useModelRouteFooterMode } from '../../../utils/modelRouteFooterMode';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenFullBottomToolbarProps = {
    api: GenFullToolbarApi;
};

/** 完整/紧凑展开态底栏：独立 lazy chunk，由父组件注入 api */
export const GenFullBottomToolbar = memo(function GenFullBottomToolbar({ api }: GenFullBottomToolbarProps) {
    useUiLanguage();
    const modelRouteFooterMode = useModelRouteFooterMode();
    const collapseApiToModelFooter = modelRouteFooterMode === 'in-model';
    const {
        isDark,
        node,
        updateNode,
        activeDropdown,
        allModels,
        availableModels,
        currentModel,
        currentModelConfig,
        durationDropdownButtonRef,
        getConnectedImageForInput,
        handleStartGenerate,
        onRecoverFlow,
        isGeneratingUi,
        showPromptLibraryShortcut,
        onOpenPromptLibrary,
        isModelDropdownOpen,
        isModelOptionSelected,
        isModelHiddenInList,
        modelDropdownButtonRef,
        modelDropdownMenuWidth,
        modelDropdownOptionKeys,
        selectedChannel,
        onSelectChannel,
        pendingAudioFile,
        ratioDropdownButtonRef,
        setActiveDropdown,
        setPendingAudioFile,
        setShowAudioSegmentSelector,
        setShowKlingImageUploadPanel,
        setShowKlingSubjectSelector,
        setShowVideoSegmentSelector,
        setWan26AudioError,
        showAudioSegmentSelector,
        wan26AudioFileInputRef,
        genUseAliyunOss,
        onGenUseAliyunOssChange,
        getLatestNodeSettings,
        globalOssUploadEnabled,
        ossConfigured,
        mediaHostingProvider,
        onGenInlineDirectorUiChange,
        onInlineMovementPanelChange,
        shotAtMention,
    } = api;
    const handleToggleModelDropdown = useCallback(() => {
        setActiveDropdown(
            activeDropdown?.type === 'model' && activeDropdown?.nodeId === node.id
                ? null
                : { nodeId: node.id, type: 'model' },
        );
    }, [activeDropdown, node.id, setActiveDropdown]);

    const handleSelectModel = useCallback((modelId: string) => {
        const newSettings = prepareGenModelSelection(node.type, node.settings, modelId);
        updateNode(node.id, { settings: newSettings });
        // 记忆最近使用的模型，新建同类节点时自动恢复。
        saveLastUsedModel(node.type, modelId);
        setActiveDropdown(null);
    }, [node.id, node.type, node.settings, updateNode, setActiveDropdown]);

    const h3MaxDirectorSession = useH3MaxDirectorSession(node.id);
    const h3MaxDirectorLive =
        isMiniMaxH3MaxFalLiveDirectorEnabled((node.settings || {}) as Record<string, unknown>) &&
        (h3MaxDirectorSession?.status === 'live' || h3MaxDirectorSession?.status === 'connecting');

    /** MJ 版本下拉：portal 到 body，避免 absolute 被节点预览窗边框盖住 */
    const mjVersionDropdownButtonRef = useRef<HTMLButtonElement | null>(null);
    const isMjVersionDropdownOpen =
        activeDropdown?.nodeId === node.id && activeDropdown?.type === 'mjVersion';

    const handleGenInlineDirectorUiChange = useCallback(
        (nodeId: string, active: boolean) => {
            onGenInlineDirectorUiChange?.(nodeId, active);
            if (active) setActiveDropdown(null);
        },
        [onGenInlineDirectorUiChange, setActiveDropdown],
    );

    const {
        isMidjourney,
        isWan26,
        isKlingOmni,
        isKlingV25Fal,
        isKlingV26Fal,
        isKlingV3Fal,
        isKlingV3Omni,
        ratioOptions,
        resolutionOptions,
        nodePlatformGroup,
        uiResolution,
        showThirdPartyPlatformUi,
        isGenNodeToolbarCompact,
        genNodeToolbarReservedPx,
        paramsFoldSummary,
    } = useGenToolbarLayoutState({
        node,
        currentModel,
        currentModelConfig,
        isModelHiddenInList,
        globalOssUploadEnabled,
        ossConfigured,
        mediaHostingProvider,
    });

    const geminiMode = geminiMediaMode(currentModel);
    const subscribeEndpoint = useCallback((listener: () => void) => apiConfigManager.subscribe(listener), []);
    const getResolvedModelBaseUrl = useCallback(
        () => apiConfigManager.getResolvedModelBaseUrl(currentModel) || currentModelConfig?.url || apiConfigManager.getGlobalBaseUrl(),
        [currentModel, currentModelConfig?.url],
    );
    const resolvedModelBaseUrl = useSyncExternalStore(subscribeEndpoint, getResolvedModelBaseUrl, getResolvedModelBaseUrl);
    const isSoonMj = isMidjourney && node.type === 'gen-image' && isSoonStudioMjBaseUrl(resolvedModelBaseUrl);
    const isSoonMjV9 = isSoonMj && (node.settings?.mjVersion as string) === '--v 9';
    const soonMjV9Action = isSoonMjV9 ? resolveSoonMjV9Action((node.settings || {}) as Record<string, unknown>) : 'generate';
    const soonMjV9Quality = isSoonMjV9 ? resolveSoonMjV9Quality((node.settings || {}) as Record<string, unknown>) : '1K';
    const platformPricingModelName = isSoonMj
        ? (isSoonMjV9 ? SOON_MJ_V9_API_MODEL : SOON_MJ_LEGACY_API_MODEL)
        : (currentModelConfig?.modelName || currentModel);
    const webVideo = !!geminiVideoMode(currentModel);
    const geminiOptions = webVideo ? geminiVideoSettings(node.settings) : geminiMode ? geminiImageSettings(node.settings) : undefined;
    const flowOptions = flowImageOptions(currentModel, node.settings);
    const flowVideo = flowVideoOptions(currentModel, node.settings);
    const displayRatio = useMemo(
        () => geminiOptions?.ratio ?? flowOptions?.ratio ?? flowVideo?.ratio ?? resolveToolbarRatioLabelForModel(currentModel, (node.settings?.ratio as string) || 'Auto'),
        [currentModel, node.settings?.ratio, flowOptions?.ratio, flowVideo?.ratio, geminiOptions?.ratio],
    );
    const usesGptStyleSizeUi =
        node.type === 'gen-image' &&
        (isGptImage2OfficialSizeUiModel(currentModel) || currentModel === 'codex-image');

    // Veo：比例仅 16:9 / 9:16；纠正节点上残留的 Auto / 1:1 等非法值
    useEffect(() => {
        if (node.type !== 'gen-video' || !isVeoVideoUiModel(currentModel)) return;
        const ratio = String(node.settings?.ratio || '').trim();
        if (ratio && ratioOptions.includes(ratio)) return;
        const next = ratioOptions[0] || '16:9';
        if (ratio === next) return;
        updateNode(node.id, {
            settings: { ...(node.settings || {}), ratio: next },
        });
    }, [node.type, currentModel, node.id, node.settings, ratioOptions, updateNode]);

    useEffect(() => {
        if (node.type !== 'gen-video' || !isMiniMaxH3MaxFalLiveDirectorEnabled((node.settings || {}) as Record<string, unknown>)) {
            return;
        }
        const ratio = String(node.settings?.ratio || '').trim();
        if ((MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS as readonly string[]).includes(ratio)) return;
        updateNode(node.id, {
            settings: { ...(node.settings || {}), ratio: '16:9' },
        });
    }, [node.type, node.id, node.settings, updateNode]);

    useEffect(() => {
        if (node.type !== 'gen-video' || !isMiniMaxH3MaxFalReframeEnabled((node.settings || {}) as Record<string, unknown>)) {
            return;
        }
        const ratio = String(node.settings?.ratio || '').trim();
        if ((MINIMAX_H3_MAX_FAL_REFRAME_RATIOS as readonly string[]).includes(ratio)) return;
        updateNode(node.id, {
            settings: { ...(node.settings || {}), ratio: '16:9' },
        });
    }, [node.type, node.id, node.settings, updateNode]);

    // 首尾帧模式：Kling v2.5 Turbo / v2.6 强制 pro。
    // 从 render 期副作用移到 effect，避免「渲染期间 updateNode(setState)」违反 React 规则导致额外渲染/并发异常。
    useEffect(() => {
        if (node.type !== 'gen-video') return;
        const isV25 = isKlingV25TurboUiModel(currentModel) && !isKlingV25Fal;
        const isV26 = isKlingV26UiModel(currentModel);
        if (!isV25 && !isV26) return;
        const hasStartFrame = !!getConnectedImageForInput(node.id, 'veo_start');
        const hasEndFrame = !!getConnectedImageForInput(node.id, 'veo_end');
        const hasFrames = hasStartFrame || hasEndFrame;
        if (!(node.settings?.veoFramesMode && hasFrames)) return;
        const settings = (node.settings || {}) as Record<string, unknown>;
        const needPro =
            (isV25 && String(settings.klingV25Resolution || 'std') !== 'pro') ||
            (isV26 && String(settings.klingV26Resolution || 'std') !== 'pro');
        if (!needPro) return;
        updateNode(node.id, {
            settings: {
                ...settings,
                ...(isV25 ? { klingV25Resolution: 'pro' } : {}),
                ...(isV26 ? { klingV26Resolution: 'pro' } : {}),
            },
        });
    }, [
        node.type,
        node.id,
        currentModel,
        isKlingV25Fal,
        isKlingV26Fal,
        node.settings?.veoFramesMode,
        node.settings?.klingV25Resolution,
        node.settings?.klingV26Resolution,
        getConnectedImageForInput,
        updateNode,
    ]);

    // 第三方 MJ：节点未写 mjVersion 时，用该模型上次选择的版本回填（与比例等记忆一致）
    useEffect(() => {
        if (!isMidjourney || node.type !== 'gen-image') return;
        const current = String(node.settings?.mjVersion || '').trim();
        if (current && MJ_VERSIONS.some((v) => v.value === current)) return;
        const remembered = String(getModelSettings(currentModel)?.mjVersion || '').trim();
        if (!remembered || !MJ_VERSIONS.some((v) => v.value === remembered)) return;
        updateNode(node.id, {
            settings: { ...(node.settings || {}), mjVersion: remembered },
        });
    }, [isMidjourney, currentModel, node.id, node.type, node.settings?.mjVersion, updateNode]);

    useEffect(() => {
        // 绘画 + 视频：空态外框随上次/当前比例变尺（短边 250）；GPT Image 2 官方尺寸 UI 走独立控件
        // 已有图/视频时不立刻变框，等 API 回传后再随图包边
        if (
            (node.type !== 'gen-image' && node.type !== 'gen-video') ||
            usesGptStyleSizeUi
        ) {
            return;
        }
        const raw = String(node.settings?.ratio ?? '');
        const hasMedia = hasCompactGenDisplayedMedia(node);
        const viewportPatch = hasMedia
            ? null
            : getCompactGenViewportResizePatch(node, displayRatio);
        const geometryChanged =
            Boolean(viewportPatch) &&
            (Math.abs((viewportPatch?.width || 0) - node.width) > 0.5 ||
                Math.abs((viewportPatch?.height || 0) - node.height) > 0.5);
        if (displayRatio === raw && !geometryChanged) return;

        const nextSettings = {
            ...(node.settings || {}),
            ratio: displayRatio,
        } as Record<string, unknown>;
        if (geometryChanged) {
            nextSettings.hasCustomSize = undefined;
            nextSettings.savedNodeWidth = undefined;
            nextSettings.savedNodeHeight = undefined;
        }
        updateNode(node.id, {
            ...(geometryChanged ? viewportPatch || {} : {}),
            settings: nextSettings,
        });
    }, [
        node.id,
        node.type,
        node.x,
        node.y,
        node.width,
        node.height,
        node.content,
        node.settings,
        currentModel,
        displayRatio,
        updateNode,
    ]);

    const isFlowWeb = isFlowWebModel(currentModel);
    const directorBar = (node.type === 'gen-image' || node.type === 'gen-video') && (
        <GenInlineDirectorBar
            node={node}
            isDark={isDark}
            updateNode={updateNode}
            onGenInlineDirectorUiChange={handleGenInlineDirectorUiChange}
            onInlineMovementPanelChange={onInlineMovementPanelChange}
            showMovementControls={false}
        />
    );

    return (
        <>
{/* 底部控制栏：GPT Image 2 单行，模型与比例/自定义尺寸同一行 */}
<div
    data-qiaodoumayi-gen-toolbar="true"
    data-qiaodoumayi-gen-node-type={node.type}
    className={`qiaodoumayi-gen-toolbar flex items-center justify-start shrink-0 relative min-h-14 w-full min-w-0 p-2 ${
        isGenNodeToolbarCompact
            ? 'flex-nowrap gap-x-0.5 overflow-visible'
            : isGptImage2OfficialFormatModel(currentModel)
              ? 'flex-wrap gap-x-1 gap-y-1 sm:gap-x-2'
              : 'gap-2 flex-nowrap overflow-visible'
    }`}
>
    <GenModelPicker
        kind={node.type === 'gen-video' ? 'video' : 'image'}
        isDark={isDark}
        isGenNodeToolbarCompact={isGenNodeToolbarCompact}
        usesGptStyleSizeUi={usesGptStyleSizeUi}
        genNodeToolbarReservedPx={genNodeToolbarReservedPx}
        currentModel={currentModel}
        currentModelConfig={currentModelConfig}
        allModels={allModels}
        availableModels={availableModels}
        isModelHiddenInList={isModelHiddenInList}
        isModelOptionSelected={isModelOptionSelected}
        isModelDropdownOpen={isModelDropdownOpen}
        modelDropdownButtonRef={modelDropdownButtonRef}
        modelDropdownMenuWidth={modelDropdownMenuWidth}
        modelDropdownOptionKeys={modelDropdownOptionKeys}
        selectedChannel={selectedChannel}
        onSelectChannel={onSelectChannel}
        footer={
            collapseApiToModelFooter ? (
                <GenModelApiFooter
                    node={node}
                    isDark={isDark}
                    currentModel={currentModel}
                    modelName={platformPricingModelName}
                    uiResolution={isSoonMjV9 ? soonMjV9Quality : uiResolution}
                    nodePlatformGroup={nodePlatformGroup}
                    showThirdPartyPlatformUi={showThirdPartyPlatformUi}
                    isGenNodeToolbarCompact={isGenNodeToolbarCompact}
                    genUseAliyunOss={genUseAliyunOss}
                    globalOssUploadEnabled={globalOssUploadEnabled}
                    ossConfigured={ossConfigured}
                    mediaHostingProvider={mediaHostingProvider}
                    getLatestSettings={getLatestNodeSettings}
                    onGenUseAliyunOssChange={onGenUseAliyunOssChange}
                    updateNode={updateNode}
                />
            ) : undefined
        }
        onToggle={handleToggleModelDropdown}
        onSelect={handleSelectModel}
    />

    {/* 比例/画质紧挨模型名右侧（参考：GPT Image2 | 9:16 · 1K · 低） */}
    <div className="qiaodoumayi-gen-size-beside-model shrink-0 flex items-center gap-1 overflow-visible">
        <span className="qiaodoumayi-gen-model-size-divider" aria-hidden />
        {(() => {
            const customConfig = getCustomModelConfig(currentModel);
            const localConfig = customConfig?.localComfy;
            const customProtocol =
                customConfig?.customProtocol && !localConfig && !getRunwareModel(currentModel) && !getRunningHubModel(currentModel)
                    ? customConfig.customProtocol
                    : undefined;
            const customSizeBindings = customProtocol ? getCustomMediaSizeBindings(customProtocol) : null;
            const customSizeUnmapped = Boolean(customSizeBindings && !customSizeBindings.hasAnySize);
            const customRatioMapped = !customSizeBindings || customSizeBindings.hasRatio || customSizeBindings.hasSize;
            const customResMapped = !customSizeBindings || customSizeBindings.hasResolution || (customSizeBindings.hasSize && node.type === 'gen-image');
            const renderCustomSizeHint = (previewRatio: string, previewResolution: string, gptSize?: string) => {
                if (!customProtocol) return undefined;
                const preview = formatCustomMediaSizePreview(
                    customProtocol,
                    previewRatio,
                    previewResolution,
                    gptSize
                        ? {
                              ratioValue: String(node.settings?.gptImage2AspectRatio || previewRatio || '1:1'),
                              resolutionValue: String(node.settings?.gptImage2Resolution || previewResolution || ''),
                              sizeValue: gptSize,
                          }
                        : undefined,
                );
                return (
                    <div
                        className={`mt-2.5 pt-2 border-t text-[10px] leading-relaxed break-all ${
                            isDark ? 'border-white/10 text-zinc-400' : 'border-black/10 text-zinc-500'
                        }`}
                    >
                        {preview.mapped ? (
                            <span className="font-mono">{tUi('实际发送：{0}', preview.summary)}</span>
                        ) : (
                            <span>{tUi('未向此接口发送比例或尺寸，当前使用服务商默认输出；可在 API 接入 → 编辑模型中一键绑定。')}</span>
                        )}
                    </div>
                );
            };
            const localModel = localConfig ? localConfig.model || 'flux' : undefined;
            const hasLocalOptions = (node.type === 'gen-image' && localModel === 'flux') || (node.type === 'gen-video' && localModel === 'h3');
            const localSettingsSlot = isKlingOfficialModel(currentModel) && !isKling45Model(currentModel) ? <KlingOfficialSettings
                modelId={currentModel} settings={node.settings || {}} isDark={isDark}
                hasReferenceVideo={Boolean(getConnectedImageForInput(node.id, 'video') || getConnectedImageForInput(node.id, 'reference_video') || shotAtMention?.connectedNodes.some(item => item.mediaType === 'video'))}
                onChange={patch => updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } })} /> : hasLocalOptions ? <LocalGenerationSettings
                model={localModel as 'flux' | 'h3'} settings={node.settings || {}} isDark={isDark}
                onChange={(patch) => {
                    updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } });
                    saveModelSettings(currentModel, patch);
                }} /> : undefined;
            const localSummary = hasLocalOptions ? localGenerationSummary(localModel as 'flux' | 'h3', node.settings || {}) : undefined;
            const quality = resolveGenQualityControls(
                node.type, currentModel, {
                    grokImageQuality: node.settings?.grokImageQuality as string | undefined,
                    gptImageQuality: node.settings?.gptImageQuality as string | undefined,
                },
                usesGenQualityMemory(node.type, currentModel) ? getModelSettings(currentModel) : undefined,
            );
            const applyGptQuality = (q: string) => {
                const patch = { [quality.field]: q };
                updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } });
                saveModelSettings(currentModel, patch);
            };
            const commitSizeChange = ({ updates, geometryChanged }: ReturnType<typeof prepareGenRatioChange>) => {
                if (geometryChanged) {
                    clearCanvasNodeSizeLive(node.id);
                    flushSync(() => {
                        armCompactGenViewportSizeTransition(node.id);
                    });
                    commitCompactGenViewportSizeTransitionStart(node.id);
                }
                updateNode(node.id, updates);
            };
            const applyRatioChange = (r: string) => {
                commitSizeChange(prepareGenRatioChange(node, hasCompactGenDisplayedMedia(node), r));
                saveModelSettings(currentModel, { aspectRatio: r });
            };

            if (node.type === 'gen-image' && customSizeUnmapped) {
                return (
                    <GenRatioResolutionPopover
                        nodeId={node.id}
                        isDark={isDark}
                        dropdownType="ratio"
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        selectedRatio=""
                        ratioOptions={[]}
                        hideRatioSection
                        onSelectRatio={() => {}}
                        summaryExtra={tUi('默认尺寸')}
                        qualityOptions={quality.options}
                        selectedQuality={quality.selected}
                        onSelectQuality={applyGptQuality}
                        settingsSlot={renderCustomSizeHint(displayRatio || 'Auto', String(node.settings?.resolution || ''))}
                    />
                );
            }

            if (usesGptStyleSizeUi) {
                const gptRes = String(node.settings?.gptImage2Resolution || node.settings?.resolution || '');
                const gptSize = customProtocol
                    ? resolveGptImage2OfficialApiSizeFromNodeSettings(
                          (node.settings || {}) as Record<string, unknown>,
                          displayRatio,
                      )
                    : undefined;
                return (
                    <GptImage2SizeControls
                        variant="dropdown"
                        nodeId={node.id}
                        isDark={isDark}
                        currentModel={currentModel}
                        settings={(node.settings || {}) as Record<string, unknown>}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        qualityOptions={quality.options}
                        selectedQuality={quality.selected}
                        onSelectQuality={applyGptQuality}
                        onApply={(patch) => {
                            commitSizeChange(prepareGptImageSizeChange(node, hasCompactGenDisplayedMedia(node), patch));
                            // 关闭由合并弹层控制（选比例关闭；改画质/质量保持打开；自定义另开面板）
                        }}
                        onSaveModelMemory={(patch) => saveModelSettings(currentModel, patch)}
                        settingsSlot={renderCustomSizeHint(displayRatio || '1:1', gptRes, gptSize)}
                    />
                );
            }

            /** 绘画：比例 + 分辨率（画质）合并 */
            if (node.type === 'gen-image' || webVideo) {
                const fixedImageCount = getJimengCanvasFixedImageCount(currentModel);
                const background = supportsSeedream55Background(currentModel)
                    ? {
                          field: 'seedreamBackground' as const,
                          selected: mapSeedream55Background(node.settings?.seedreamBackground),
                          options: SEEDREAM_55_BACKGROUND_OPTIONS.map((v) => ({
                              value: v,
                              label: tUi(SEEDREAM_55_BACKGROUND_LABELS[v]),
                          })),
                      }
                    : isOpenAiImageOfficialModel(currentModel)
                      ? {
                            field: 'gptImageBackground' as const,
                            selected: resolveGptImage2Background(node.settings?.gptImageBackground as string | undefined),
                            options: (['auto', 'opaque', 'transparent'] as const).map((v) => ({
                                value: v,
                                label: tUi(GPT_IMAGE_26_SOON_BACKGROUND_LABELS[v] || v),
                            })),
                        }
                      : undefined;
                const moderation = isOpenAiImageOfficialModel(currentModel)
                    ? {
                          field: 'gptImageModeration' as const,
                          selected: node.settings?.gptImageModeration === 'low' ? 'low' : 'auto',
                          options: [
                              { value: 'auto', label: tUi('自动') },
                              { value: 'low', label: tUi('宽松') },
                          ],
                      }
                    : undefined;
                const imageResOptions = geminiOptions || !customResMapped ? [] :
                    isSoonMjV9
                        ? (soonMjV9Action === 'blend' ? [] : [...SOON_MJ_V9_QUALITIES])
                        : resolutionOptions.length > 0 && !isMidjourney && currentModel !== 'wan-2.6-image-official'
                        ? resolutionOptions
                        : [];
                const currentRes = isSoonMjV9
                    ? soonMjV9Quality
                    : flowOptions?.size || (node.settings?.resolution as string) || imageResOptions[0] || '';
                const selectedRes = imageResOptions.includes(currentRes)
                    ? currentRes
                    : imageResOptions[0];
                const effectiveImageRatios = geminiOptions
                    ? geminiOptions.ratios
                    : isSoonMjV9
                      ? (soonMjV9Action === 'blend' ? [...SOON_MJ_V9_BLEND_RATIOS] : [...SOON_MJ_V9_RATIOS])
                      : customRatioMapped
                        ? ratioOptions
                        : [];
                const isKlingV4Image = isKlingV4ImageFalModel(currentModel);
                const klingV4ResultType = isKlingV4Image
                    ? resolveKlingV4ImageFalResultType(node.settings?.klingV4ImageResultType)
                    : 'single';
                const klingV4SeriesAmount = isKlingV4Image
                    ? String(resolveKlingV4ImageFalSeriesAmount(node.settings?.klingV4ImageSeriesAmount))
                    : '4';
                const klingV4ImageSettingsSlot = isKlingV4Image ? (
                    <>
                        <div className="mt-3">
                            <div className="qiaodoumayi-gen-popover-label">{tUi('出图模式')}</div>
                            <GenSlidingSegmentedRow
                                isDark={isDark}
                                ariaLabel={tUi('出图模式')}
                                selected={klingV4ResultType}
                                options={KLING_V4_IMAGE_FAL_RESULT_TYPES.map((value) => ({
                                    value,
                                    label: tUi(KLING_V4_IMAGE_FAL_RESULT_TYPE_LABELS[value]),
                                }))}
                                onSelect={(nextType) => {
                                    updateNode(node.id, {
                                        settings: { ...(node.settings || {}), klingV4ImageResultType: nextType },
                                    });
                                    saveModelSettings(currentModel, { klingV4ImageResultType: nextType });
                                }}
                            />
                        </div>
                        {klingV4ResultType === 'series' && (
                            <div className="mt-3">
                                <div className="qiaodoumayi-gen-popover-label">{tUi('组图张数')}</div>
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    ariaLabel={tUi('组图张数')}
                                    selected={klingV4SeriesAmount}
                                    options={KLING_V4_IMAGE_FAL_SERIES_AMOUNTS.map((value) => ({
                                        value,
                                        label: value === 'auto' ? tUi('自动') : `${value}张`,
                                    }))}
                                    onSelect={(nextAmount) => {
                                        updateNode(node.id, {
                                            settings: { ...(node.settings || {}), klingV4ImageSeriesAmount: nextAmount },
                                        });
                                        saveModelSettings(currentModel, { klingV4ImageSeriesAmount: nextAmount });
                                    }}
                                />
                            </div>
                        )}
                    </>
                ) : undefined;
                const klingV4ImageSummary = isKlingV4Image && klingV4ResultType === 'series'
                    ? (klingV4SeriesAmount === 'auto' ? tUi('组图 · 自动') : tUi('组图 · {0}张', klingV4SeriesAmount))
                    : undefined;
                const isKlingV4LongImage = isKlingV4LongImageFalModel(currentModel);
                const klingLongSkill = isKlingV4LongImage
                    ? resolveKlingV4LongImageFalSkill(node.settings?.klingLongImageSkill)
                    : 'webpage';
                const klingLongLength = isKlingV4LongImage
                    ? resolveKlingV4LongImageFalLength(node.settings?.klingLongImageLength)
                    : 'medium';
                const klingLongRefOrder = isKlingV4LongImage
                    ? resolveKlingV4LongImageFalWebpageRefOrder(node.settings?.klingLongImageRefOrder)
                    : 'style-subject';
                const klingLongSettingsSlot = isKlingV4LongImage ? (
                    <>
                        <div className="mt-3">
                            <div className="qiaodoumayi-gen-popover-label">{tUi('场景')}</div>
                            <GenSlidingSegmentedRow
                                isDark={isDark}
                                ariaLabel={tUi('场景')}
                                selected={klingLongSkill}
                                options={KLING_V4_LONG_IMAGE_FAL_SKILLS.map((value) => ({
                                    value,
                                    label: tUi(KLING_V4_LONG_IMAGE_FAL_SKILL_LABELS[value]),
                                }))}
                                onSelect={(nextSkill) => {
                                    updateNode(node.id, {
                                        settings: { ...(node.settings || {}), klingLongImageSkill: nextSkill },
                                    });
                                    saveModelSettings(currentModel, { klingLongImageSkill: nextSkill });
                                }}
                            />
                        </div>
                        {klingLongSkill === 'ecommerce' ? (
                            <div className="mt-3">
                                <div className="qiaodoumayi-gen-popover-label">{tUi('页面长度')}</div>
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    ariaLabel={tUi('页面长度')}
                                    selected={klingLongLength}
                                    options={KLING_V4_LONG_IMAGE_FAL_LENGTHS.map((value) => ({
                                        value,
                                        label: tUi(KLING_V4_LONG_IMAGE_FAL_LENGTH_LABELS[value]),
                                    }))}
                                    onSelect={(nextLength) => {
                                        updateNode(node.id, {
                                            settings: { ...(node.settings || {}), klingLongImageLength: nextLength },
                                        });
                                        saveModelSettings(currentModel, { klingLongImageLength: nextLength });
                                    }}
                                />
                            </div>
                        ) : (
                            <div className="mt-3">
                                <div className="qiaodoumayi-gen-popover-label">{tUi('参考图映射')}</div>
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    ariaLabel={tUi('参考图映射')}
                                    selected={klingLongRefOrder}
                                    options={KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDERS.map((value) => ({
                                        value,
                                        label: tUi(KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDER_LABELS[value]),
                                    }))}
                                    onSelect={(nextOrder) => {
                                        updateNode(node.id, {
                                            settings: { ...(node.settings || {}), klingLongImageRefOrder: nextOrder },
                                        });
                                        saveModelSettings(currentModel, { klingLongImageRefOrder: nextOrder });
                                    }}
                                />
                            </div>
                        )}
                    </>
                ) : undefined;
                const flowThinkingSlot = flowOptions?.thinking ? (
                    <div className="mt-3">
                        <div className="qiaodoumayi-gen-popover-label">{tUi('思考等级')}</div>
                        <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('思考等级')} selected={flowOptions.thinking}
                            options={FLOW_THINKING_LEVELS.map(value => ({ value, label: tUi(GEMINI_WEB_EFFORTS.find(option => option.value === value)!.label) }))}
                            onSelect={reasoningEffort => {
                                updateNode(node.id, { settings: { ...(node.settings || {}), reasoningEffort } });
                                saveModelSettings(currentModel, { reasoningEffort });
                            }} />
                    </div>
                ) : undefined;
                const klingLongSummary = isKlingV4LongImage
                    ? tUi(formatKlingV4LongImageFalSummary((node.settings || {}) as Record<string, unknown>))
                    : undefined;
                const isNb3Fal = isNanoBanana3FalModel(currentModel);
                const isGoogleOfficialImage = isGoogleImageOfficialModel(currentModel);
                const nb3FalSettingsSlot = isNb3Fal ? (
                    <NanoBanana3FalSettings
                        settings={(node.settings || {}) as Record<string, unknown>}
                        isDark={isDark}
                        onUpdateSettings={(patch, memoryPatch) => {
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), ...patch },
                            });
                            if (memoryPatch) {
                                saveModelSettings(currentModel, memoryPatch);
                            }
                        }}
                    />
                ) : isGoogleOfficialImage ? (
                    <GoogleOfficialImageSettings
                        currentModel={currentModel}
                        settings={(node.settings || {}) as Record<string, unknown>}
                        isDark={isDark}
                        onUpdateSettings={(patch, memoryPatch) => {
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), ...patch },
                            });
                            if (memoryPatch) {
                                saveModelSettings(currentModel, memoryPatch);
                            }
                        }}
                    />
                ) : undefined;
                const nb3FalSummary = isNb3Fal
                    ? formatNanoBanana3FalSummary((node.settings || {}) as Record<string, unknown>)
                    : isGoogleOfficialImage
                      ? formatGoogleOfficialImageSummary(
                            currentModel,
                            (node.settings || {}) as Record<string, unknown>,
                        )
                      : undefined;
                const jimengBackgrounds = node.type === 'gen-image' ? getJimengCanvasModel(currentModel)?.backgrounds : undefined;
                const jimengBackgroundSlot = jimengBackgrounds?.length ? (
                    <div className="mt-3">
                        <div className="qiaodoumayi-gen-popover-label">{tUi('背景')}</div>
                        <GenSlidingSegmentedRow
                            isDark={isDark}
                            ariaLabel={tUi('背景')}
                            selected={jimengBackgrounds.includes(String(node.settings?.jimengBackground || '')) ? String(node.settings?.jimengBackground) : 'auto'}
                            options={jimengBackgrounds.map((value: string) => ({
                                value,
                                label: tUi(value === 'transparent' ? '透明' : value === 'opaque' ? '不透明' : '自动'),
                            }))}
                            onSelect={jimengBackground => {
                                updateNode(node.id, { settings: { ...(node.settings || {}), jimengBackground } });
                                saveModelSettings(currentModel, { jimengBackground } as ModelSettings);
                            }}
                        />
                    </div>
                ) : undefined;
                const baseSettingsSlot = geminiOptions ? <>
                            {!webVideo && <div className="mt-3">
                                <div className="qiaodoumayi-gen-popover-label">{tUi('格式')}</div>
                                <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('格式')} selected={geminiOptions.format}
                                    options={[{ value: 'image', label: tUi('图片') }, { value: 'gif', label: 'GIF' }]}
                                    onSelect={geminiImageFormat => updateNode(node.id, { settings: { ...node.settings, geminiImageFormat } })} />
                            </div>}
                            {geminiMode !== 'auto' && <div className="mt-3">
                                <div className="qiaodoumayi-gen-popover-label">{tUi('思考等级')}</div>
                                <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('思考等级')} selected={geminiOptions.effort}
                                    options={GEMINI_WEB_EFFORTS.map(({ value, label }) => ({ value, label: tUi(label) }))}
                                    onSelect={reasoningEffort => updateNode(node.id, { settings: { ...node.settings, reasoningEffort } })} />
                            </div>}
                        </> : (jimengBackgroundSlot ?? nb3FalSettingsSlot ?? klingLongSettingsSlot ?? klingV4ImageSettingsSlot ?? flowThinkingSlot ?? localSettingsSlot);
                const customSizeHint = customProtocol
                    ? renderCustomSizeHint(displayRatio || 'Auto', selectedRes || String(node.settings?.resolution || ''))
                    : undefined;
                return (
                    <GenRatioResolutionPopover
                        settingsSlot={baseSettingsSlot || customSizeHint ? <>{baseSettingsSlot}{customSizeHint}</> : undefined}
                        summaryExtra={
                            geminiOptions
                                ? (webVideo ? tUi('视频') : geminiOptions.format === 'gif' ? 'GIF' : tUi('图片'))
                                : isSoonMjV9 && soonMjV9Action === 'blend'
                                  ? tUi('融图')
                                  : fixedImageCount
                                    ? tUi('{0} 张', fixedImageCount)
                                    : (nb3FalSummary ?? klingLongSummary ?? klingV4ImageSummary ?? localSummary)
                        }
                        nodeId={node.id}
                        isDark={isDark}
                        dropdownType="ratio"
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        selectedRatio={
                            isKlingV4LongImage || !customRatioMapped
                                ? ''
                                : isSoonMjV9 && soonMjV9Action === 'blend' && !(SOON_MJ_V9_BLEND_RATIOS as readonly string[]).includes(displayRatio)
                                  ? '1:1'
                                  : (displayRatio || 'Auto')
                        }
                        ratioOptions={effectiveImageRatios}
                        hideRatioSection={isKlingV4LongImage || !customRatioMapped}
                        onSelectRatio={applyRatioChange}
                        resolutionOptions={imageResOptions}
                        selectedResolution={selectedRes}
                        onSelectResolution={(res) => {
                            if (isSoonMjV9) {
                                const nextQuality = res === '2K' || res === '4K' ? res : '1K';
                                updateNode(node.id, {
                                    settings: { ...(node.settings || {}), mjV9Quality: nextQuality },
                                });
                                saveModelSettings(currentModel, { mjV9Quality: nextQuality });
                                return;
                            }
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), resolution: res },
                            });
                            saveModelSettings(currentModel, { resolution: res });
                        }}
                        qualityOptions={quality.options}
                        selectedQuality={quality.selected}
                        onSelectQuality={applyGptQuality}
                        backgroundOptions={background?.options}
                        selectedBackground={background?.selected}
                        onSelectBackground={background ? value => {
                            const patch = { [background.field]: value };
                            updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } });
                            saveModelSettings(currentModel, patch);
                        } : undefined}
                        moderationOptions={moderation?.options}
                        selectedModeration={moderation?.selected}
                        onSelectModeration={moderation ? value => {
                            const patch = { [moderation.field]: value };
                            updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } });
                            saveModelSettings(currentModel, patch);
                        } : undefined}
                    />
                );
            }

            /** 视频：生成方式 + 比例 + 清晰度 + 时长 + 音频 合并弹层 */
            if (node.type === 'gen-video') {
                const commitVideoSettingsChange = (change: ReturnType<typeof prepareGenVideoModeChange>) => {
                    updateNode(node.id, { settings: change.settings });
                    for (const patch of change.memoryUpdates) saveModelSettings(currentModel, patch);
                };
                const isKling45 = isKling45Model(currentModel);
                const videoParams = resolveVideoToolbarParamOptions(
                    currentModel,
                    (node.settings || {}) as Record<string, unknown>,
                    {
                        hasReferenceImage: isKling45 && shotAtMention?.connectedNodes.some(item => item.mediaType === 'image'),
                        hasReferenceVideo: Boolean(getConnectedImageForInput(node.id, 'video') || getConnectedImageForInput(node.id, 'reference_video') || isKlingOfficialModel(currentModel) && !isKling45 && shotAtMention?.connectedNodes.some(item => item.mediaType === 'video')),
                    },
                );
                const isGrok15 = isGrok15VideoUiModel(currentModel);
                const isGeminiOmniFal = isGeminiOmniFlashCanvasModel(currentModel);
                const isKlingNative4k = isKlingO3FalFamily(currentModel);
                const isHappyHorse = isHappyHorseFalModel(currentModel);
                const isKlingV4Fal = isKlingV4FalModel(currentModel);
                const isFlux3 = isFlux3VideoFalModel(currentModel);
                const isVeoOfficialMultiMode = googleVeoOfficialSupportsReferenceAndExtend(currentModel);
                const isListWorkflow = isGrok15 || isGeminiOmniFal || isKlingNative4k || isHappyHorse || isKlingV4Fal || isFlux3 || isVeoOfficialMultiMode;
                const showFramesSubMode = (isGeminiOmniFal || isKlingNative4k || isFlux3 || isVeoOfficialMultiMode) &&
                    (videoParams.grok15WorkflowMode || 't2v') === 't2v';
                const museVip = isMuseVideoModel(currentModel) && museVideoChannelGroup(node.settings || {}) === 'vip';
                const modeOptions = listVideoGenModeOptions(currentModel, node.settings || {});
                return (
                    <GenVideoSettingsPopover
                        settingsSlot={isKling45 && videoParams.customMode === 'draft'
                            ? <label className="block mt-2" onPointerDown={event => event.stopPropagation()}>
                                <span className="qiaodoumayi-gen-popover-label">{tUi(currentModel === KLING_45_RUNNINGHUB_ID ? '480p 任务 ID（留空使用上游或本节点草稿）' : '草稿 ID（留空使用上游或本节点草稿）')}</span>
                                <input
                                    className={`w-full px-2 py-1.5 rounded-lg text-xs border ${isDark ? 'bg-white/5 border-white/10 text-zinc-100' : 'bg-black/5 border-black/10 text-zinc-800'}`}
                                    value={node.settings?.kling45FalDraftInput || ''}
                                    placeholder={((node.settings?.kling45FalDraft?.model || KLING_45_FAL.id) === currentModel && node.settings?.kling45FalDraft?.id)
                                        || (currentModel === KLING_45_RUNNINGHUB_ID ? 'taskId' : currentModel === KLING_45_RUNWARE_ID ? 'draftId' : 'draft_id')}
                                    onChange={event => updateNode(node.id, {
                                        settings: { ...node.settings, kling45FalDraftInput: event.target.value },
                                    })}
                                    onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation(); }}
                                />
                            </label>
                            : museVip
                              ? <MuseVideoSettings settings={node.settings || {}} onChange={settings => updateNode(node.id, { settings })} />
                            : currentModel === METASO_HAPPYWAN_MODEL.id
                              ? <MetasoHappyWanSettings settings={node.settings || {}} isDark={isDark} onChange={settings => updateNode(node.id, { settings })} />
                              : isMiniMaxH3MetasoModel(currentModel) && api.getMetasoInput
                                ? <MetasoH3Settings node={node} isDark={isDark} busy={isGeneratingUi} getInput={api.getMetasoInput} updateNode={updateNode} />
                                : customProtocol
                                  ? <>{localSettingsSlot}{renderCustomSizeHint(displayRatio || 'Auto', videoParams.selectedResolution || String(node.settings?.resolution || ''))}</>
                                  : localSettingsSlot}
                        summaryExtra={isMiniMaxH3MetasoModel(currentModel) && node.settings?.metasoFastMode && !node.settings?.metasoRegenerationMode ? '优先' : localSummary}
                        nodeId={node.id}
                        isDark={isDark}
                        dropdownType="video-settings"
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        selectedRatio={displayRatio || 'Auto'}
                        ratioOptions={
                            museVip ? [...MUSE_VIDEO_VIP_RATIOS] : isMiniMaxH3MaxFalLiveDirectorEnabled(
                                (node.settings || {}) as Record<string, unknown>,
                            )
                                ? [...MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS]
                                : isMiniMaxH3MaxFalReframeEnabled(
                                      (node.settings || {}) as Record<string, unknown>,
                                  )
                                  ? [...MINIMAX_H3_MAX_FAL_REFRAME_RATIOS]
                                  : ratioOptions
                        }
                        onSelectRatio={(r) => {
                            applyRatioChange(r);
                        }}
                        compactWorkflowPanel={isKling45 ? 'wide' : isSeedance25ApiWorkflowModel(currentModel) || isGeminiOmniFal || isKlingNative4k || isHappyHorse || isKlingV4Fal || isVeoOfficialMultiMode}
                        framesModeOptions={
                            showFramesSubMode
                                ? [
                                      { value: 'frames', label: '首尾帧' },
                                      { value: 'reference', label: '参考' },
                                  ]
                                : []
                        }
                        selectedFramesMode={videoParams.framesMode ? 'frames' : 'reference'}
                        onSelectFramesMode={showFramesSubMode ? (mode) => {
                            commitVideoSettingsChange(prepareGenVideoFramesChange(currentModel, node.settings || {}, mode));
                        } : undefined}
                        modeOptions={modeOptions}
                        modeLayout={videoParams.modeLayout}
                        selectedMode={
                            videoParams.customMode ?? (isMiniMaxH3MetasoModel(currentModel)
                                ? metasoH3Mode(node.settings || {})
                            : isListWorkflow
                                ? videoParams.grok15WorkflowMode || 't2v'
                                : isMiniMaxH3MaxFalModel(currentModel)
                                  ? resolveMiniMaxH3MaxFalGenUiMode(
                                        (node.settings || {}) as Record<string, unknown>,
                                    )
                                  : videoParams.framesMode
                                    ? 'frames'
                                    : 'reference')
                        }
                        onSelectMode={(mode) => {
                            commitVideoSettingsChange(prepareGenVideoModeChange(currentModel, node.settings || {}, mode));
                        }}
                        showRatioSection={videoParams.showRatioSection && customRatioMapped}
                        showResolutionSection={videoParams.showResolutionSection && customResMapped}
                        showDurationSection={videoParams.showDurationSection}
                        ratioHint={videoParams.ratioHint}
                        durationHint={videoParams.durationHint}
                        voiceOptions={videoParams.voiceOptions}
                        selectedVoices={videoParams.selectedVoices}
                        onToggleVoice={
                            isGrok15
                                ? (voiceId) => {
                                      const next = applyGrok15ToolbarVoiceToggle(
                                          (node.settings || {}) as Record<string, unknown>,
                                          voiceId,
                                      );
                                      updateNode(node.id, { settings: next });
                                  }
                                : undefined
                        }
                        resolutionOptions={videoParams.resolutionOptions}
                        selectedResolution={videoParams.selectedResolution}
                        onSelectResolution={(res) => {
                            commitVideoSettingsChange(prepareGenVideoResolutionChange(currentModel, node.settings || {}, res, videoParams.resolutionField));
                        }}
                        allowAdaptiveDuration={isKling45 && kling45SupportsAdaptiveDuration(currentModel)}
                        durationOptions={videoParams.durationOptions}
                        selectedDuration={videoParams.selectedDuration}
                        customDurationSeconds={videoParams.customDurationSeconds}
                        onSelectDuration={(d) => {
                            commitVideoSettingsChange(prepareGenVideoDurationChange(currentModel, node.settings || {}, d));
                        }}
                        showAudio={videoParams.showAudio}
                        audioEnabled={videoParams.audioEnabled}
                        onSelectAudio={(enabled) => {
                            if (!videoParams.audioField) return;
                            updateNode(node.id, {
                                settings: {
                                    ...(node.settings || {}),
                                    [videoParams.audioField]: enabled,
                                },
                            });
                            saveModelSettings(currentModel, {
                                [videoParams.audioField]: enabled,
                            } as ModelSettings);
                        }}
                        showPrimeVersion={videoParams.showPrimeVersion}
                        primeEnabled={videoParams.primeEnabled}
                        onSelectPrime={(enabled) => {
                            updateNode(node.id, {
                                settings: {
                                    ...(node.settings || {}),
                                    wan30Prime: enabled,
                                    // 旧节点若仍挂 wan-3.0-prime，切回标准时统一到 wan-3.0
                                    ...(enabled
                                        ? {}
                                        : currentModel === 'wan-3.0-prime'
                                          ? { model: 'wan-3.0' }
                                          : {}),
                                },
                            });
                            saveModelSettings(
                                currentModel === 'wan-3.0-prime' ? 'wan-3.0' : currentModel,
                                { wan30Prime: enabled } as ModelSettings,
                            );
                        }}
                    />
                );
            }

            return null;
        })()}
        <span className="qiaodoumayi-gen-model-size-divider" aria-hidden />
    </div>

    {showPromptLibraryShortcut ? (
        <button
            type="button"
            className={`flex shrink-0 items-center whitespace-nowrap rounded border px-2 py-1 text-[10px] transition-colors ${
                isDark
                    ? 'border-white/30 bg-transparent text-white hover:bg-white/5'
                    : 'border-gray-300 bg-transparent text-gray-900 hover:bg-black/5'
            }`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
                e.stopPropagation();
                onOpenPromptLibrary();
            }}
            title={tUi("打开词库")}
        >
            {tUi("词库")}</button>
    ) : null}

    {isFlowWeb || geminiMode ? <>{directorBar}
        {(isFlowWeb || (webVideo && node.settings?.geminiVideoReceipt)) && (node.errorMsg || (flowVideo?.resolution === '1080p' && (node.content || node.settings?.generatedImages?.length))) && !isGeneratingUi && <button type="button" className="node-dropdown-button shrink-0 px-2 py-1 text-xs"
            title={tUi(webVideo ? "从原 Gemini 对话取回视频" : "按当前提示词取回 Flow 项目里已完成的作品")} onClick={e => { e.stopPropagation(); onRecoverFlow(); }}>{tUi("取回成品")}</button>}
        <span className="flex-1" /></> : <>
    {node.type === 'gen-image' && isMidjourney ? (
        <div className="qiaodoumayi-gen-params qiaodoumayi-gen-size-beside-model shrink-0 overflow-visible" data-gen-mj-controls="true">
        {/* 第三方 Comfly MJ：高级设置（图片提示词/风格/主体 + 其他参数） */}
        {node.type === 'gen-image' && isMidjourney && (
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    updateNode(node.id, {
                        settings: {
                            ...(node.settings || {}),
                            mjAdvancedOpen: !node.settings?.mjAdvancedOpen,
                        },
                    });
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border whitespace-nowrap ${
                    node.settings?.mjAdvancedOpen
                        ? isDark
                            ? 'bg-transparent border-white/50 text-white'
                            : 'bg-blue-500/15 border-blue-400 text-blue-700'
                        : isDark
                          ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                          : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                }`}
                title={tUi("高级设置")}
                aria-label={tUi("高级设置")}
            >
                <SlidersHorizontal size={12} />
            </button>
        )}

        {/* Midjourney 版本：portal 到 body，避免被节点预览窗边框盖住 */}
        {isMidjourney && (
            <div className="relative shrink-0 overflow-visible" data-gen-dropdown-type="mjVersion">
                <button
                    ref={mjVersionDropdownButtonRef}
                    onClick={(e) => {
                        e.stopPropagation();
                        setActiveDropdown(
                            activeDropdown?.type === 'mjVersion' && activeDropdown?.nodeId === node.id
                                ? null
                                : { nodeId: node.id, type: 'mjVersion' },
                        );
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] transition-colors border whitespace-nowrap ${
                        isDark
                            ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                            : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                    }`}
                >
                    <span className="truncate">
                        {MJ_VERSIONS.find((v) => v.value === (node.settings?.mjVersion as string))?.label ||
                            'MJ V7'}
                    </span>
                </button>
                <GenNodePortalDropdownMenu
                    open={isMjVersionDropdownOpen}
                    anchorRef={mjVersionDropdownButtonRef}
                    isDark={isDark}
                    menuWidth={112}
                    maxHeight={256}
                    placement="above"
                    scrollToSelectedKey={String(node.settings?.mjVersion || '')}
                >
                    {MJ_VERSIONS.map((v) => {
                        const selected = (node.settings?.mjVersion as string) === v.value;
                        return (
                            <button
                                key={v.value}
                                {...(selected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                                {...{ [DROPDOWN_OPTION_KEY_ATTR]: v.value }}
                                onClick={() => {
                                    updateNode(node.id, {
                                        settings: { ...(node.settings || {}), mjVersion: v.value },
                                    });
                                    saveModelSettings(currentModel, { mjVersion: v.value });
                                    setActiveDropdown(null);
                                }}
                                className={`w-full flex items-center justify-between px-2 py-1.5 rounded text-left transition-colors ${
                                    isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
                                } ${selected ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                            >
                                <span className="text-xs font-medium">
                                    {tUi(v.label)}
                                    {v.value === '--v 9' && <span className="ml-1.5 text-[10px] opacity-70">{tUi('实验性')}</span>}
                                </span>
                                {selected && <Check size={12} className="text-green-500" />}
                            </button>
                        );
                    })}
                </GenNodePortalDropdownMenu>
            </div>
        )}
        </div>
    ) : null}

    <GenToolbarParamsFold summary={paramsFoldSummary}>
    <div
        className="qiaodoumayi-gen-params min-w-0 flex shrink-0 flex-nowrap items-center gap-x-0.5 overflow-visible"
    >
        {!collapseApiToModelFooter && showThirdPartyPlatformUi && node.type !== 'gen-video' ? (
            <PlatformGroupPicker
                nodeId={node.id}
                platformGroup={nodePlatformGroup}
                modelName={platformPricingModelName}
                modelId={currentModel}
                modelConfigId={currentModel}
                uiResolution={isSoonMjV9 ? soonMjV9Quality : uiResolution}
                isDark={isDark}
                nodeSettings={node.settings as Record<string, unknown> | undefined}
                updateNode={updateNode}
                compact={isGenNodeToolbarCompact}
                truncateHead3={isGenNodeToolbarCompact}
                buttonVariant="square"
                menuPlacement="above"
            />
        ) : null}
        {currentModel === 'codex-image' ? <CodexImageAccountBadge isDark={isDark} /> : null}
        {/* GPT Image 2.6：PNG / SVG / GIF（SVG 仅文生图；GIF 可调帧数与每帧时长）。Soon 线路：2.6 PNG/JPEG/WebP/GIF + 背景；2.6-1k PNG/WebP + 背景 */}
        {node.type === 'gen-image' && (isGptImage26Model(currentModel) || isGptImage26SoonModel(currentModel) || isGptImage26_1kSoonModel(currentModel) || isCustomGptImage26Ui(currentModel)) && (() => {
            const nodeSettings = (node.settings || {}) as Record<string, unknown>;
            const isSoon26_1k = isGptImage26_1kSoonModel(currentModel);
            const isSoon = isGptImage26SoonModel(currentModel) || isSoon26_1k;
            const isOpenAi26 = isOpenAiImageOfficialModel(currentModel);
            const fmt = isSoon26_1k
                ? resolveGptImage26_1kSoonOutputFormat(nodeSettings)
                : isSoon
                  ? resolveGptImage26SoonOutputFormat(nodeSettings)
                  : resolveGptImage26OutputFormat(nodeSettings);
            const fmtOptions: readonly string[] = isSoon26_1k
                ? GPT_IMAGE_26_1K_SOON_OUTPUT_FORMATS
                : isSoon
                  ? GPT_IMAGE_26_SOON_OUTPUT_FORMATS
                  : GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS;
            const fmtLabels: Record<string, string> = isSoon ? GPT_IMAGE_26_SOON_OUTPUT_FORMAT_LABELS : GPT_IMAGE_26_OUTPUT_FORMAT_LABELS;
            const soonBackground = resolveGptImage2Background(String(nodeSettings.gptImageBackground || 'auto'));
            const gif = resolveGptImage26GifParams(nodeSettings);
            if (isOpenAi26) gif.frameCount = Math.min(16, gif.frameCount);
            const frameCounts: readonly number[] = isOpenAi26 ? [2, 4, 6, 8, 12, 16] : GPT_IMAGE_26_GIF_FRAME_COUNT_OPTIONS;
            const frameDurations = GPT_IMAGE_26_GIF_FRAME_DURATION_OPTIONS;
            const complexityOptions = ['low', 'medium', 'high'] as const;
            const complexityLabels: Record<string, string> = { low: '低', medium: '中', high: '高' };
            const rawComplexity = String(nodeSettings.gptImage26Complexity || '').trim().toLowerCase();
            const complexity = complexityOptions.includes(rawComplexity as (typeof complexityOptions)[number]) ? rawComplexity : '';
            const btnCls = `node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`;
            const menuCls = `node-dropdown-menu absolute bottom-full right-0 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`;
            const itemCls = (active: boolean) => `w-full px-2 py-1.5 rounded text-left text-xs transition-colors ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'} ${active ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`;
            const toggle = (type: string) => (e: React.MouseEvent) => {
                e.stopPropagation();
                setActiveDropdown(activeDropdown?.type === type && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type });
            };
            const apply = (patch: Record<string, unknown>) => {
                updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } });
                saveModelSettings(currentModel, patch as Partial<ModelSettings>);
                setActiveDropdown(null);
            };
            const menu = (type: string, values: readonly (string | number)[], selected: string | number, label: (v: string | number) => string, key: string) =>
                activeDropdown?.nodeId === node.id && activeDropdown?.type === type && (
                    <div className={menuCls} onMouseDown={(e) => e.stopPropagation()}>
                        {values.map((v) => (
                            <button key={v} onClick={() => apply({ [key]: v })} className={itemCls(v === selected)}>{label(v)}</button>
                        ))}
                    </div>
                );
            return (
                <>
                    <div className="relative overflow-visible" data-gen-dropdown-type="gpt26_fmt">
                        <button onClick={toggle('gpt26_fmt')} onMouseDown={(e) => e.stopPropagation()} title={tUi(isSoon ? '输出格式。透明底请用 PNG' : '输出格式。SVG 仅支持文生图')} className={btnCls}>
                            {tUi(fmtLabels[fmt] || fmt.toUpperCase())}
                        </button>
                        {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'gpt26_fmt' && (
                            <div className={menuCls} onMouseDown={(e) => e.stopPropagation()}>
                                {fmtOptions.map((v) => (
                                    <button
                                        key={v}
                                        onClick={() => {
                                            // GIF 帧会拼成一张图，固定尺寸常超 3840 上限；选 GIF 自动切到自适应（size=auto）
                                            if (v === 'gif') {
                                                const autoRatio = isSoon ? 'Auto' : 'auto';
                                                updateNode(node.id, { settings: { ...(node.settings || {}), gptImage26OutputFormat: v,
                                                    gptImage2Resolution: 'auto', ratio: autoRatio, gptImage2CustomSize: undefined,
                                                    previewActualSize: undefined, previewSize: undefined, imageSize: undefined } });
                                                saveModelSettings(currentModel, { gptImage26OutputFormat: v, gptImage2Resolution: 'auto', aspectRatio: autoRatio });
                                                setActiveDropdown(null);
                                                return;
                                            }
                                            apply({ gptImage26OutputFormat: v });
                                        }}
                                        className={itemCls(v === fmt)}
                                    >
                                        {tUi(fmtLabels[v] || v.toUpperCase())}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    {isSoon && (
                        <div className="relative overflow-visible" data-gen-dropdown-type="gpt26_soon_bg">
                            <button onClick={toggle('gpt26_soon_bg')} onMouseDown={(e) => e.stopPropagation()} title={tUi('背景。透明底会按 PNG 输出')} className={btnCls}>
                                {tUi(GPT_IMAGE_26_SOON_BACKGROUND_LABELS[soonBackground] || soonBackground)}
                            </button>
                            {menu('gpt26_soon_bg', GPT_IMAGE_26_SOON_BACKGROUNDS, soonBackground, (v) => tUi(GPT_IMAGE_26_SOON_BACKGROUND_LABELS[String(v)] || String(v)), 'gptImageBackground')}
                        </div>
                    )}
                    {isOpenAi26 && (
                        <div className="relative overflow-visible" data-gen-dropdown-type="gpt26_complexity">
                            <button onClick={toggle('gpt26_complexity')} onMouseDown={(e) => e.stopPropagation()} title={tUi('复杂度。不选则由模型自己决定')} className={btnCls}>
                                {complexity ? tUi(complexityLabels[complexity]) : tUi('复杂度')}
                            </button>
                            {menu('gpt26_complexity', ['', ...complexityOptions], complexity, (v) => tUi(v ? complexityLabels[String(v)] || String(v) : '默认'), 'gptImage26Complexity')}
                        </div>
                    )}
                    {fmt === 'gif' && (
                        <>
                            <div className="relative overflow-visible" data-gen-dropdown-type="gpt26_frames">
                                <button onClick={toggle('gpt26_frames')} onMouseDown={(e) => e.stopPropagation()} title={tUi(isOpenAi26 ? 'GIF 帧数（2–16）' : 'GIF 帧数（2–64）')} className={btnCls}>
                                    {gif.frameCount}{tUi('帧')}
                                </button>
                                {menu('gpt26_frames', frameCounts, gif.frameCount, (v) => `${v}${tUi('帧')}`, 'gptImageFrameCount')}
                            </div>
                            <div className="relative overflow-visible" data-gen-dropdown-type="gpt26_frame_ms">
                                <button onClick={toggle('gpt26_frame_ms')} onMouseDown={(e) => e.stopPropagation()} title={tUi('每帧时长（20–2000ms）')} className={btnCls}>
                                    {gif.frameDurationMs}ms
                                </button>
                                {menu('gpt26_frame_ms', frameDurations, gif.frameDurationMs, (v) => `${v}ms`, 'gptImageFrameDurationMs')}
                            </div>
                        </>
                    )}
                </>
            );
        })()}
        {node.type === 'gen-image' && isGeminiNanoBanana3SoonModel(currentModel) && (() => {
            const nodeSettings = (node.settings || {}) as Record<string, unknown>;
            const fmt = resolveNanoBanana3SoonOutputFormat(nodeSettings);
            const thinking = resolveNanoBanana3SoonThinkingLevel(nodeSettings);
            const btnCls = `node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`;
            const menuCls = `node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-28 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`;
            const itemCls = (active: boolean) => `w-full px-2 py-1.5 rounded text-left text-xs transition-colors ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'} ${active ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`;
            const toggle = (type: string) => (e: React.MouseEvent) => {
                e.stopPropagation();
                setActiveDropdown(activeDropdown?.type === type && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type });
            };
            return (
                <>
                    <div className="relative overflow-visible shrink-0" data-gen-dropdown-type="nb3_soon_fmt">
                        <button
                            onClick={toggle('nb3_soon_fmt')}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi('输出格式：JPEG / PNG / WebP / SVG')}
                            className={btnCls}
                        >
                            {GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMAT_LABELS[fmt]}
                        </button>
                        {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'nb3_soon_fmt' && (
                            <div className={menuCls} onMouseDown={(e) => e.stopPropagation()}>
                                {GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMATS.map((v) => (
                                    <button
                                        key={v}
                                        onClick={() => {
                                            updateNode(node.id, { settings: { ...(node.settings || {}), nb3SoonOutputFormat: v } });
                                            setActiveDropdown(null);
                                        }}
                                        className={itemCls(fmt === v)}
                                    >
                                        {GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMAT_LABELS[v]}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    <div className="relative overflow-visible shrink-0" data-gen-dropdown-type="nb3_soon_thinking">
                        <button
                            onClick={toggle('nb3_soon_thinking')}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi('thinking_level：minimal 最快 / medium 默认 / high 复杂构图更稳')}
                            className={btnCls}
                        >
                            {tUi(NANO_BANANA_3_FAL_THINKING_LABELS[thinking])}
                        </button>
                        {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'nb3_soon_thinking' && (
                            <div className={menuCls} onMouseDown={(e) => e.stopPropagation()}>
                                {GEMINI_NANO_BANANA_3_SOON_THINKING_LEVELS.map((v) => (
                                    <button
                                        key={v}
                                        onClick={() => {
                                            updateNode(node.id, { settings: { ...(node.settings || {}), nb3ThinkingLevel: v } });
                                            setActiveDropdown(null);
                                        }}
                                        className={itemCls(thinking === v)}
                                    >
                                        {tUi(NANO_BANANA_3_FAL_THINKING_LABELS[v])}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </>
            );
        })()}
        {/* Nano Banana Fal / Muse-Image Fal / MAI Image Fal / Qwen Image 3 Fal 仍可选输出格式；Nano Banana 3 Fal 已整合入左侧比例/画质弹层；GPT Image 2 系已隐藏，固定 png */}
        {node.type === 'gen-image' && ((isAnyNanoBananaFalModel(currentModel) && !isNanoBanana3FalModel(currentModel)) || isMuseImageFalModel(currentModel) || isMaiImage25ProFalModel(currentModel) || isQwenImage3FalModel(currentModel) || isMiniMaxH3ImageFalModel(currentModel)) && (
            <div className="relative overflow-visible" data-gen-dropdown-type="gpt2_fmt">
                <button onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown?.type === 'gpt2_fmt' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'gpt2_fmt' }); }} onMouseDown={(e) => e.stopPropagation()} className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}>
                    {(isMiniMaxH3ImageFalModel(currentModel)
                        ? MINIMAX_H3_IMAGE_FAL_FORMAT_LABELS
                        : isQwenImage3FalModel(currentModel)
                        ? QWEN_IMAGE_3_FAL_FORMAT_LABELS
                        : isMaiImage25ProFalModel(currentModel)
                        ? MAI_IMAGE_25_PRO_FAL_FORMAT_LABELS
                        : isMuseImageFalModel(currentModel)
                        ? MUSE_IMAGE_FAL_FORMAT_LABELS
                        : isNanoBananaFalModel(currentModel)
                        ? NANO_BANANA_FAL_FORMAT_LABELS
                        : isGemini31FlashLiteImageFalModel(currentModel)
                          ? NANO_BANANA_LITE_FAL_FORMAT_LABELS
                        : isGeminiNanoBanana21FalModel(currentModel)
                          ? NANO_BANANA_21_FAL_FORMAT_LABELS
                        : isGemini31FlashImageFalModel(currentModel)
                          ? NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS
                          : isNanoBanana2FalModel(currentModel)
                            ? NANO_BANANA_2_FAL_FORMAT_LABELS
                            : GPT_IMAGE_2_FAL_FORMAT_LABELS)[String((node.settings?.gptImageOutputFormat as string) || 'png').toLowerCase()] || 'PNG'}
                </button>
                {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'gpt2_fmt' && (
                    <div className={`node-dropdown-menu absolute bottom-full right-0 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`} onMouseDown={(e) => e.stopPropagation()}>
                        {['png', 'jpeg', 'webp'].map((v) => (
                            <button key={v} onClick={() => { updateNode(node.id, { settings: { ...(node.settings || {}), gptImageOutputFormat: v } }); saveModelSettings(currentModel, { gptImageOutputFormat: v }); setActiveDropdown(null); }} className={`w-full px-2 py-1.5 rounded text-left text-xs transition-colors ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'} ${String((node.settings?.gptImageOutputFormat as string) || 'png') === v ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}>
                                {(isMiniMaxH3ImageFalModel(currentModel)
                                    ? MINIMAX_H3_IMAGE_FAL_FORMAT_LABELS
                                    : isQwenImage3FalModel(currentModel)
                                    ? QWEN_IMAGE_3_FAL_FORMAT_LABELS
                                    : isMaiImage25ProFalModel(currentModel)
                                    ? MAI_IMAGE_25_PRO_FAL_FORMAT_LABELS
                                    : isMuseImageFalModel(currentModel)
                                    ? MUSE_IMAGE_FAL_FORMAT_LABELS
                                    : isNanoBananaFalModel(currentModel)
                                    ? NANO_BANANA_FAL_FORMAT_LABELS
                                    : isGemini31FlashLiteImageFalModel(currentModel)
                                      ? NANO_BANANA_LITE_FAL_FORMAT_LABELS
                                    : isGeminiNanoBanana21FalModel(currentModel)
                                      ? NANO_BANANA_21_FAL_FORMAT_LABELS
                                    : isGemini31FlashImageFalModel(currentModel)
                                      ? NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS
                                      : isNanoBanana2FalModel(currentModel)
                                        ? NANO_BANANA_2_FAL_FORMAT_LABELS
                                        : GPT_IMAGE_2_FAL_FORMAT_LABELS)[v] || v.toUpperCase()}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        )}
        {node.type === 'gen-image' && isFibo2GenerateFalModel(currentModel) && (
            <div className="relative overflow-visible" data-gen-dropdown-type="fibo_style">
                <button
                    onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown?.type === 'fibo_style' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'fibo_style' }); }}
                    onMouseDown={(e) => e.stopPropagation()}
                    title={tUi("风格。有参考图时不发送")}
                    className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                >
                    {tUi(FIBO_2_GENERATE_FAL_STYLE_LABELS[String(node.settings?.fiboStyle || '')] || '默认')}
                </button>
                {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'fibo_style' && (
                    <div className={`node-dropdown-menu absolute bottom-full right-0 mb-1 w-28 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`} onMouseDown={(e) => e.stopPropagation()}>
                        {['', ...FIBO_2_GENERATE_FAL_STYLES].map((v) => (
                            <button
                                key={v || 'default'}
                                onClick={() => {
                                    updateNode(node.id, { settings: { ...(node.settings || {}), fiboStyle: v } });
                                    saveModelSettings(currentModel, { fiboStyle: v });
                                    setActiveDropdown(null);
                                }}
                                className={`w-full px-2 py-1.5 rounded text-left text-xs transition-colors ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'} ${String(node.settings?.fiboStyle || '') === v ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                            >
                                {tUi(FIBO_2_GENERATE_FAL_STYLE_LABELS[v] || v)}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        )}
        {node.type === 'gen-image' && isNanoBanana3OfficialModel(currentModel) && typeof node.settings?.nb3LastSvgUrl === 'string' && node.settings.nb3LastSvgUrl ? (
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    void downloadNb3SvgFile(String(node.settings?.nb3LastSvgUrl || ''));
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border shrink-0 ${
                    isDark
                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                        : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                }`}
                title={tUi("下载上一次生成的分层 SVG 文件")}
            >
                {tUi("下载 SVG")}
            </button>
        ) : null}
        {node.type === 'gen-image' && isAnyNanoBananaFalModel(currentModel) && (() => {
            if (isNanoBanana3FalModel(currentModel)) {
                // Nano Banana 3 Fal 参数已收拢至左侧 GenRatioResolutionPopover 弹层，底栏仅在存在分层 SVG 结果时按需显示快捷下载
                return typeof node.settings?.nb3LastSvgUrl === 'string' && node.settings.nb3LastSvgUrl ? (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            void downloadNb3SvgFile(String(node.settings?.nb3LastSvgUrl || ''));
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border shrink-0 ${
                            isDark
                                ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                        }`}
                        title={tUi("下载上一次生成的分层 SVG 文件")}
                    >
                        {tUi("下载 SVG")}
                    </button>
                ) : null;
            }
            const safetyTolerance = resolveFalSafetyTolerance(node.settings?.falSafetyTolerance);
            const webSearchEnabled = resolveFalEnableWebSearch(node.settings?.falEnableWebSearch);
            const showWebSearch = !isGemini31FlashLiteImageFalModel(currentModel);

            return (
                <>
                    <div className="relative overflow-visible shrink-0" data-gen-dropdown-type="fal_safety_tol">
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                setActiveDropdown(
                                    activeDropdown?.type === 'fal_safety_tol' && activeDropdown?.nodeId === node.id
                                        ? null
                                        : { nodeId: node.id, type: 'fal_safety_tol' },
                                );
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                                isDark
                                    ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                    : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                            }`}
                            title={tUi("safety_tolerance：1 最严 → 6 最松")}
                        >
                            {tUi("审")}{tUi(FAL_SAFETY_TOLERANCE_LABELS[safetyTolerance])}
                        </button>
                        {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'fal_safety_tol' && (
                            <div
                                className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-28 rounded-lg shadow-xl p-1 z-[100] border ${
                                    isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {FAL_SAFETY_TOLERANCE_OPTIONS.map((tol) => (
                                    <button
                                        key={tol}
                                        onClick={() => {
                                            updateNode(node.id, {
                                                settings: { ...(node.settings || {}), falSafetyTolerance: tol },
                                            });
                                            saveModelSettings(currentModel, { falSafetyTolerance: tol });
                                            setActiveDropdown(null);
                                        }}
                                        className={`w-full px-2 py-1.5 rounded text-left text-xs transition-colors ${
                                            isDark
                                                ? 'hover:bg-zinc-800 text-zinc-300'
                                                : 'hover:bg-zinc-100 text-zinc-700'
                                        } ${safetyTolerance === tol ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                    >
                                        {tol} · {tUi(FAL_SAFETY_TOLERANCE_LABELS[tol])}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {showWebSearch ? (
                    <label
                        className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                        title={tUi("enable_web_search：允许模型联网检索最新信息辅助生图")}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <input
                            type="checkbox"
                            checked={webSearchEnabled}
                            onChange={(e) => {
                                const next = e.target.checked;
                                updateNode(node.id, {
                                    settings: { ...(node.settings || {}), falEnableWebSearch: next },
                                });
                                saveModelSettings(currentModel, { falEnableWebSearch: next });
                            }}
                            className="h-3 w-3 cursor-pointer"
                        />
                        <span className="whitespace-nowrap">{tUi("联网")}</span>
                    </label>
                    ) : null}
                </>
            );
        })()}
        {/* GPT Image 2：输出格式 UI 已隐藏，固定 png（见 normalizeGptImage2NodeSettings） */}
        {/* 视频时长/清晰度/生成方式/有声已并入模型旁 GenVideoSettingsPopover */}

        {/* Seedance 2.0 / 2.5 / 2.6 Fal & Soon 2.6：bitrate_mode standard|high */}
        {node.type === 'gen-video' && (isSeedance20FalModel(currentModel) || isSeedance20FastFalModel(currentModel) || isSeedance25FlashFalModel(currentModel) || isSeedance25FalModel(currentModel) || isSeedance26FalModel(currentModel) || isSeedance26SoonModel(currentModel)) && (() => {
            const bitrate = String(node.settings?.seedanceBitrateMode || 'standard').toLowerCase() === 'high'
                ? 'high'
                : 'standard';
            return (
                <div className="relative overflow-visible" data-gen-dropdown-type="seedance25-fal-bitrate">
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setActiveDropdown(
                                activeDropdown?.type === 'seedance25-fal-bitrate' && activeDropdown?.nodeId === node.id
                                    ? null
                                    : { nodeId: node.id, type: 'seedance25-fal-bitrate' }
                            );
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                            isDark
                                ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                        }`}
                        title="bitrate_mode（standard / high）"
                    >
                        <span>{bitrate === 'high' ? tUi("高码率") : tUi("标准码率")}</span>
                        <ChevronDown size={10} className="opacity-60" />
                    </button>
                    {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'seedance25-fal-bitrate' && (
                        <div
                            className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${
                                isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {([
                                { value: 'standard', label: '标准码率' },
                                { value: 'high', label: '高码率' },
                            ] as const).map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    className={`w-full px-2 py-1.5 rounded text-left text-[10px] transition-colors ${
                                        bitrate === opt.value
                                            ? isDark
                                                ? 'bg-zinc-800 text-white'
                                                : 'bg-zinc-100 text-gray-900'
                                            : isDark
                                              ? 'text-zinc-300 hover:bg-zinc-800'
                                              : 'text-zinc-700 hover:bg-zinc-100'
                                    }`}
                                    onClick={() => {
                                        updateNode(node.id, {
                                            settings: { ...(node.settings || {}), seedanceBitrateMode: opt.value },
                                        });
                                        saveModelSettings(currentModel, { seedanceBitrateMode: opt.value } as ModelSettings);
                                        setActiveDropdown(null);
                                    }}
                                >
                                    {tUi(opt.label)}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            );
        })()}

        {/* Seedance 2.6 Soon：保留 webSearch 与 returnLastFrame（outputFormat 默认 mp4、watermark 默认 false） */}
        {node.type === 'gen-video' && isSeedance26SoonModel(currentModel) && (() => {
            const webSearchEnabled = Boolean(node.settings?.seedanceVolcMcpWebSearch);
            const returnLastFrameEnabled = Boolean(node.settings?.seedanceReturnLastFrame);
            const chipClass = `sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`;
            return (
                <>
                    <label
                        className={chipClass}
                        title={tUi("webSearch：允许模型联网检索")}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <input
                            type="checkbox"
                            checked={webSearchEnabled}
                            onChange={(e) => {
                                const next = e.target.checked;
                                updateNode(node.id, {
                                    settings: { ...(node.settings || {}), seedanceVolcMcpWebSearch: next },
                                });
                                saveModelSettings(currentModel, { seedanceVolcMcpWebSearch: next } as ModelSettings);
                            }}
                            className="h-3 w-3 cursor-pointer"
                        />
                        <span className="whitespace-nowrap">{tUi("联网")}</span>
                    </label>
                    <label
                        className={chipClass}
                        title={tUi("returnLastFrame：生成完成后同时返回尾帧图片并自动添加到画布，可连下游视频节点作为首帧续写")}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <input
                            type="checkbox"
                            checked={returnLastFrameEnabled}
                            onChange={(e) => {
                                const next = e.target.checked;
                                updateNode(node.id, {
                                    settings: { ...(node.settings || {}), seedanceReturnLastFrame: next },
                                });
                                saveModelSettings(currentModel, { seedanceReturnLastFrame: next } as ModelSettings);
                            }}
                            className="h-3 w-3 cursor-pointer"
                        />
                        <span className="whitespace-nowrap">{tUi("尾帧")}</span>
                    </label>
                </>
            );
        })()}

        {/* 万相3.0 / Qwen Image 3 Fal / MiniMax H3 Image Fal：智能扩写 promptExtend */}
        {((node.type === 'gen-video' && (isWan30VideoFamily(currentModel) || resolveCustomVideoControls(getCustomModelConfig(currentModel)?.customProtocol).promptExtendDefault !== undefined)) ||
            (node.type === 'gen-image' && (currentModel === METASO_IMAGE_MODEL_ID || isQwenImage3FalModel(currentModel) ||
                (isMiniMaxH3ImageFalModel(currentModel) && !shotAtMention?.connectedNodes.some(item => item.mediaType === 'image'))))) && (() => {
            const promptExtendEnabled = node.type === 'gen-image'
                ? node.settings?.promptExtend !== false
                  : resolveCustomVideoControls(getCustomModelConfig(currentModel)?.customProtocol, node.settings || {}).promptExtendEnabled ?? Boolean(node.settings?.promptExtend);
            const chipClass = `sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`;
            return (
                <label
                    className={chipClass}
                    title={
                        currentModel === METASO_IMAGE_MODEL_ID ? tUi("开启后由秘塔优化提示词")
                        : isQwenImage3FalModel(currentModel) || isMiniMaxH3ImageFalModel(currentModel) || isWan30PrimeFalModel(currentModel)
                            ? tUi("enable_prompt_expansion：关闭可节省时间，但可能降低质量")
                            : tUi("parameters.promptExtend：开启后由模型扩展提示词")
                    }
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <input
                        type="checkbox"
                        checked={promptExtendEnabled}
                        onChange={(e) => {
                            const next = e.target.checked;
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), promptExtend: next },
                            });
                            saveModelSettings(currentModel, { promptExtend: next } as ModelSettings);
                        }}
                        className="h-3 w-3 cursor-pointer"
                    />
                    <span className="whitespace-nowrap">{tUi("智能扩写")}</span>
                </label>
            );
        })()}

        {node.type === 'gen-image' && isMiniMaxH3ImageFalModel(currentModel) && (() => {
            const highspeedEnabled = Boolean(node.settings?.h3ImageFalHighspeed);
            const chipClass = `sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`;
            return (
                <label
                    className={chipClass}
                    title={tUi("Highspeed：更快更便宜，质量略低于标准档")}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <input
                        type="checkbox"
                        checked={highspeedEnabled}
                        onChange={(e) => {
                            const next = e.target.checked;
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), h3ImageFalHighspeed: next },
                            });
                            saveModelSettings(currentModel, { h3ImageFalHighspeed: next });
                        }}
                        className="h-3 w-3 cursor-pointer"
                    />
                    <span className="whitespace-nowrap">{tUi("极速")}</span>
                </label>
            );
        })()}

        {node.type === 'gen-video' && isWan30PrimeFalModel(currentModel) && (() => {
            const thinkingEnabled = Boolean(node.settings?.enableThinking);
            const chipClass = `sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`;
            return (
                <label
                    className={chipClass}
                    title={tUi("enable_thinking：生成前增强推理")}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <input
                        type="checkbox"
                        checked={thinkingEnabled}
                        onChange={(e) => {
                            const next = e.target.checked;
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), enableThinking: next },
                            });
                            saveModelSettings(currentModel, { enableThinking: next } as ModelSettings);
                        }}
                        className="h-3 w-3 cursor-pointer"
                    />
                    <span className="whitespace-nowrap">{tUi("思考")}</span>
                </label>
            );
        })()}

        {node.type === 'gen-video' &&
            isMiniMaxH3MaxFalModel(currentModel) &&
            isMiniMaxH3MaxFalCameraEnabled((node.settings || {}) as Record<string, unknown>) && (
                <H3MaxFalCameraTrajectoryEditor
                    nodeId={node.id}
                    isDark={isDark}
                    settings={(node.settings || {}) as Record<string, unknown>}
                    currentModel={currentModel}
                    sourceImage={
                        getConnectedImageForInput(node.id, 'default') ||
                        getConnectedImageForInput(node.id, 'veo_start') ||
                        getConnectedImageForInput(node.id, 'image')
                    }
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    updateNode={updateNode}
                />
            )}

        {/* MiniMax H3 Max - Fal：prompt_expansion_mode balanced | quality */}
        {node.type === 'gen-video' &&
            isMiniMaxH3MaxFalModel(currentModel) &&
            !isMiniMaxH3MaxFalLiveDirectorEnabled((node.settings || {}) as Record<string, unknown>) &&
            !isMiniMaxH3MaxFalLipSyncEnabled((node.settings || {}) as Record<string, unknown>) &&
            !isMiniMaxH3MaxFalReframeEnabled((node.settings || {}) as Record<string, unknown>) && (() => {
            const expansion = resolveMiniMaxH3MaxFalPromptExpansion(
                node.settings?.promptExpansionMode as string,
            );
            return (
                <div className="relative" data-gen-dropdown-type="h3-max-fal-expansion">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setActiveDropdown(
                                activeDropdown?.type === 'h3-max-fal-expansion' &&
                                    activeDropdown?.nodeId === node.id
                                    ? null
                                    : { nodeId: node.id, type: 'h3-max-fal-expansion' },
                            );
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                        title={tUi("prompt_expansion_mode：均衡约 1s 扩写，质量最多约 30s")}
                    >
                        {expansion === 'quality' ? tUi("扩写: 质量") : tUi("扩写: 均衡")}
                    </button>
                    {activeDropdown?.nodeId === node.id &&
                        activeDropdown?.type === 'h3-max-fal-expansion' && (
                            <div
                                className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {[
                                    { value: 'balanced', label: '均衡' },
                                    { value: 'quality', label: '质量' },
                                ].map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => {
                                            updateNode(node.id, {
                                                settings: {
                                                    ...(node.settings || {}),
                                                    promptExpansionMode: opt.value,
                                                },
                                            });
                                            saveModelSettings(currentModel, {
                                                promptExpansionMode: opt.value,
                                            } as ModelSettings);
                                            setActiveDropdown(null);
                                        }}
                                        className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${expansion === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                    >
                                        {tUi(opt.label)}
                                    </button>
                                ))}
                            </div>
                        )}
                </div>
            );
        })()}

        {node.type === 'gen-video' &&
            isMiniMaxH3MaxFalModel(currentModel) &&
            isMiniMaxH3MaxFalLipSyncEnabled((node.settings || {}) as Record<string, unknown>) && (
                <label
                    className={`flex items-center gap-1 px-1.5 py-1 rounded text-[10px] cursor-pointer select-none ${
                        isDark ? 'text-zinc-300' : 'text-zinc-700'
                    }`}
                    title={tUi("转写音频以引导口型同步；关闭则只跟音频波形对口型")}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <input
                        type="checkbox"
                        checked={isMiniMaxH3MaxFalLipSyncTranscriptionEnabled(
                            (node.settings || {}) as Record<string, unknown>,
                        )}
                        onChange={(e) => {
                            const next = e.target.checked;
                            updateNode(node.id, {
                                settings: {
                                    ...(node.settings || {}),
                                    h3MaxFalLipSyncTranscription: next,
                                },
                            });
                            saveModelSettings(currentModel, {
                                h3MaxFalLipSyncTranscription: next,
                            } as ModelSettings);
                        }}
                        className="h-3 w-3 cursor-pointer"
                    />
                    <span className="whitespace-nowrap">{tUi("转写引导")}</span>
                </label>
            )}

        {node.type === 'gen-video' && h3MaxDirectorLive && (
            <button
                type="button"
                className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                    isDark
                        ? 'bg-red-500/15 hover:bg-red-500/25 text-red-200 border-red-400/40'
                        : 'bg-red-50 hover:bg-red-100 text-red-700 border-red-300'
                }`}
                title={tUi("结束导演会话")}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                    e.stopPropagation();
                    void stopH3MaxDirectorSession(node.id).then(() => {
                        updateNode(node.id, {
                            isGenerating: false,
                            settings: {
                                ...(node.settings || {}),
                                isGenerating: false,
                                progress: 0,
                            },
                        });
                    });
                }}
            >
                {tUi("结束导演")}</button>
        )}

        {/* Sora 2 Pro HD复选框（仅Sora 2 Pro模型且时长为10s或15s时显示） */}
        {node.type === 'gen-video' && isSoraProModel(currentModel) && (() => {
            const currentDuration = (node.settings?.duration as string) || '10s';
            const hdSupported =
                currentModel === SORA_2_PRO_FAL_MODEL_ID ||
                currentDuration === '10s' ||
                currentDuration === '15s';
            return (
                <label 
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                        hdSupported ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
                    } ${
                        isDark
                            ? node.settings?.isHD && hdSupported ? 'bg-blue-600/30 border-blue-500 text-blue-300' : 'bg-transparent hover:bg-white/5 text-white border-white/30'
                            : node.settings?.isHD && hdSupported ? 'bg-blue-500/30 border-blue-400 text-blue-700' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                    }`} 
                    onClick={e => e.stopPropagation()}
                    title={hdSupported ? tUi("HD模式") : tUi("HD仅支持10s和15s时长")}
                >
                    <input
                        type="checkbox"
                        checked={!!node.settings?.isHD && hdSupported}
                        disabled={!hdSupported}
                        onChange={(e) => {
                            e.stopPropagation();
                            if (hdSupported) {
                                updateNode(node.id, { settings: { ...node.settings, isHD: e.target.checked } });
                            }
                        }}
                        className="w-3 h-3 cursor-pointer disabled:cursor-not-allowed"
                        onMouseDown={e => e.stopPropagation()}
                    />
                    <span>HD</span>
                </label>
            );
        })()}
        
        {/* 视频：OSS 放在分辨率等参数之后、首尾帧之前（本地缓存模式） */}
        {node.type === 'gen-video' ? (
            <div className="shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                <GenGenOssToggle
                    node={node}
                    isDark={isDark}
                    isGenNodeToolbarCompact={isGenNodeToolbarCompact}
                    genUseAliyunOss={genUseAliyunOss}
                    globalOssUploadEnabled={globalOssUploadEnabled}
                    ossConfigured={ossConfigured}
                    mediaHostingProvider={mediaHostingProvider}
                    getLatestSettings={getLatestNodeSettings}
                    onGenUseAliyunOssChange={onGenUseAliyunOssChange}
                    updateNode={updateNode}
                />
            </div>
        ) : null}

        {/* 首尾帧已并入 GenVideoSettingsPopover；Wan 分辨率已并入合并弹层 */}

        {/* Wan 2.6 音频配置 */}
        {node.type === 'gen-video' && isWan26 && ((): React.ReactNode => {
            const audioConfig = (node.settings?.wan26AudioConfig as 'none' | 'auto' | 'upload') || 'none';
            const audioFile = (node.settings?.wan26AudioFile as File | null) || null;
            
            const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                if (!file) return;
                
                console.log('[Wan 2.6] 音频文件选择:', file.name, file.size, file.type);
                
                try {
                    // 打开片段选择器
                    setPendingAudioFile(file);
                    setShowAudioSegmentSelector(true);
                    setWan26AudioError('');
                    
                    console.log('[Wan 2.6] 设置状态完成:', {
                        pendingAudioFile: file.name,
                        showAudioSegmentSelector: true
                    });
                } catch (error) {
                    console.error('[Wan 2.6] 音频文件处理错误:', error);
                    setWan26AudioError('无法读取音频文件');
                    setPendingAudioFile(null);
                    setShowAudioSegmentSelector(false);
                    if (wan26AudioFileInputRef.current) {
                        wan26AudioFileInputRef.current.value = '';
                    }
                }
            };
            
            return (
                <>
                    <div className="relative overflow-visible" data-gen-dropdown-type="wan26-audio">
                        <button
                            onClick={(e) => { 
                                e.stopPropagation(); 
                                setActiveDropdown(activeDropdown?.type === 'wan26-audio' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'wan26-audio' }); 
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                                isDark
                                    ? audioConfig !== 'none' ? 'bg-purple-600/30 border-purple-500 text-purple-300' : 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                    : audioConfig !== 'none' ? 'bg-purple-500/30 border-purple-400 text-purple-700' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                            }`}
                            title={audioConfig === 'none' ? tUi("无音频") : audioConfig === 'auto' ? tUi("自动配乐") : audioFile ? audioFile.name : tUi("上传音频")}
                        >
                            {audioConfig === 'none' ? tUi("无音频") : audioConfig === 'auto' ? tUi("自动配乐") : audioFile ? tUi("音频✓") : tUi("音频")}
                        </button>
                        {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'wan26-audio' && (
                            <div
                    className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-28 rounded-lg shadow-xl p-1 z-[100] border ${
                        isDark
                            ? 'bg-[#1f1f1f] border-zinc-700'
                            : 'bg-white border-zinc-200'
                    }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {[
                                    { value: 'none', label: '无音频' },
                                    { value: 'auto', label: '自动配乐' },
                                    { value: 'upload', label: '上传音频' }
                                ].map((option) => (
                                    <button
                                        key={option.value}
                                        onClick={() => {
                                            updateNode(node.id, { 
                                                settings: { 
                                                    ...node.settings, 
                                                    wan26AudioConfig: option.value,
                                                    ...(option.value !== 'upload' ? { wan26AudioFile: null, wan26AudioSegment: null } : {})
                                                } 
                                            });
                                            setActiveDropdown(null);
                                            // 如果选择上传音频，自动触发文件选择
                                            if (option.value === 'upload') {
                                                setTimeout(() => {
                                                    wan26AudioFileInputRef.current?.click();
                                                }, 100);
                                            }
                                        }}
                                        className={`w-full text-center py-1 text-[10px] rounded ${
                                            isDark
                                                ? 'text-zinc-300 hover:bg-zinc-800'
                                                : 'text-zinc-700 hover:bg-zinc-100'
                                        } ${audioConfig === option.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                    >
                                        {tUi(option.label)}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    {/* 隐藏的音频文件输入 */}
                    <input
                        ref={asElementRef(wan26AudioFileInputRef)}
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                        onChange={handleAudioFileChange}
                        className="hidden"
                    />
                </>
            );
        })()}
        
        {/* Wan 2.6 多镜头叙事复选框 */}
        {node.type === 'gen-video' && isWan26 && (
            <label 
                className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border cursor-pointer transition-colors ${
                    isDark
                        ? node.settings?.wan26MultiShot ? 'bg-purple-600/30 border-purple-500 text-purple-300' : 'bg-transparent hover:bg-white/5 text-white border-white/30'
                        : node.settings?.wan26MultiShot ? 'bg-purple-500/30 border-purple-400 text-purple-700' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                }`} 
                onClick={e => e.stopPropagation()}
                title={tUi("多镜头叙事：生成包含多个镜头的视频")}
            >
                <input
                    type="checkbox"
                    checked={!!node.settings?.wan26MultiShot}
                    onChange={(e) => {
                        e.stopPropagation();
                        updateNode(node.id, { settings: { ...node.settings, wan26MultiShot: e.target.checked } });
                    }}
                    className="w-3 h-3 cursor-pointer"
                    onMouseDown={e => e.stopPropagation()}
                />
                <span>{tUi("多镜头")}</span>
            </label>
        )}
        
        {/* Kling v2.5 Turbo 分辨率选择（std/pro） */}
        {node.type === 'gen-video' && isKlingV25TurboUiModel(currentModel) && !isKlingV25Fal && (() => {
            const hasStartFrame = !!getConnectedImageForInput(node.id, 'veo_start');
            const hasEndFrame = !!getConnectedImageForInput(node.id, 'veo_end');
            const hasFrames = hasStartFrame || hasEndFrame;
            const isFramesMode = node.settings?.veoFramesMode && hasFrames;
            
            // 如果有首尾帧，强制使用 pro 模式，禁用选择器（强制 pro 已由上方 effect 处理，render 期不再 setState）
            if (isFramesMode) {
                return (
                    <div className="relative">
                        <button
                            disabled
                            className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border cursor-not-allowed opacity-60 ${
                                isDark
                                    ? 'bg-zinc-800/50 text-zinc-400 border-zinc-700/50'
                                    : 'bg-zinc-100 text-zinc-600 border-zinc-300'
                            }`}
                            title={tUi("首尾帧模式下强制使用 pro (高表现) 模式")}
                        >
                            {tUi("pro (高表现)")}</button>
                    </div>
                );
            }
            
            // 没有首尾帧时，正常显示选择器
            return (
                <div className="relative overflow-visible" data-gen-dropdown-type="kling-v25-res">
                    <button
                        onClick={(e) => { 
                            e.stopPropagation(); 
                            setActiveDropdown(activeDropdown?.type === 'kling-v25-res' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'kling-v25-res' }); 
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                            isDark
                                ? 'bg-zinc-800/50 hover:bg-zinc-800 text-zinc-400 border-zinc-700/50'
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                        }`}
                        title={tUi("Kling v2.5 Turbo 分辨率")}
                    >
                        {(() => {
                            const res = (node.settings?.klingV25Resolution as string) || 'std';
                            return res === 'std' ? 'std (高性能)' : 'pro (高表现)';
                        })()}
                    </button>
                    {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'kling-v25-res' && (
                        <div
                    className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-32 rounded-lg shadow-xl p-1 z-[100] border ${
                        isDark
                            ? 'bg-[#1f1f1f] border-zinc-700'
                            : 'bg-white border-zinc-200'
                    }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {[
                                { value: 'std', label: 'std (高性能)' },
                                { value: 'pro', label: 'pro (高表现)' }
                            ].map((option) => (
                                <button
                                    key={option.value}
                                    onClick={() => {
                                        updateNode(node.id, { settings: { ...(node.settings || {}), klingV25Resolution: option.value as 'std' | 'pro' } });
                                        setActiveDropdown(null);
                                    }}
                                    className={`w-full text-center py-1 text-[10px] rounded ${
                                        isDark
                                            ? 'text-zinc-300 hover:bg-zinc-800'
                                            : 'text-zinc-700 hover:bg-zinc-100'
                                    } ${(node.settings?.klingV25Resolution as string) === option.value || (!node.settings?.klingV25Resolution && option.value === 'std') ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                >
                                    {tUi(option.label)}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            );
        })()}
        
        {/* Kling v2.6 分辨率（std/pro）与声音（on/off） */}
        {node.type === 'gen-video' && isKlingV26UiModel(currentModel) && (() => {
            if (isKlingV26Fal) {
                return (
                    <div className="relative" data-gen-dropdown-type="kling-v26-fal-sound">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setActiveDropdown(
                                    activeDropdown?.type === 'kling-v26-fal-sound' &&
                                        activeDropdown?.nodeId === node.id
                                        ? null
                                        : { nodeId: node.id, type: 'kling-v26-fal-sound' },
                                );
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                            title={tUi("原生音频（Fal generate_audio）")}
                        >
                            {((node.settings?.klingV26Sound as string) || 'off') === 'on'
                                ? tUi("声音 on")
                                : tUi("声音 off")}
                        </button>
                        {activeDropdown?.nodeId === node.id &&
                            activeDropdown?.type === 'kling-v26-fal-sound' && (
                                <div
                                    className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {[
                                        { value: 'on', label: 'on' },
                                        { value: 'off', label: 'off' },
                                    ].map((opt) => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => {
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...(node.settings || {}),
                                                        klingV26Sound: opt.value as 'on' | 'off',
                                                    },
                                                });
                                                setActiveDropdown(null);
                                            }}
                                            className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'}`}
                                        >
                                            {tUi(opt.label)}
                                        </button>
                                    ))}
                                </div>
                            )}
                    </div>
                );
            }
            const hasStartFrame = !!getConnectedImageForInput(node.id, 'veo_start');
            const hasEndFrame = !!getConnectedImageForInput(node.id, 'veo_end');
            const hasFrames = hasStartFrame || hasEndFrame;
            const isFramesMode = node.settings?.veoFramesMode && hasFrames;
            // 首尾帧强制 pro 已由上方 effect 处理，render 期不再 setState
            
            return (
                <>
                    {/* std/pro：首尾帧时强制 pro */}
                    <div className="relative" data-gen-dropdown-type="kling-v26-res">
                        {isFramesMode ? (
                            <button
                                disabled
                                className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border cursor-not-allowed opacity-60 ${isDark ? 'bg-transparent text-white/50 border-white/20' : 'bg-transparent text-gray-500 border-gray-200'}`}
                                title={tUi("首尾帧模式下强制使用 pro (高表现)")}
                            >
                                {tUi("pro (高表现)")}</button>
                        ) : (
                            <>
                                <button
                                    onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown?.type === 'kling-v26-res' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'kling-v26-res' }); }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                                    title={tUi("Kling v2.6 模式")}
                                >
                                    {((node.settings?.klingV26Resolution as string) || 'std') === 'std' ? tUi("std (高性能)") : tUi("pro (高表现)")}
                                </button>
                                {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'kling-v26-res' && (
                                    <div className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-32 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`} onMouseDown={e => e.stopPropagation()}>
                                        {[{ value: 'std', label: 'std (高性能)' }, { value: 'pro', label: 'pro (高表现)' }].map((opt) => (
                                            <button key={opt.value} onClick={() => { updateNode(node.id, { settings: { ...(node.settings || {}), klingV26Resolution: opt.value as 'std' | 'pro' } }); setActiveDropdown(null); }} className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${((node.settings?.klingV26Resolution as string) || 'std') === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}>
                                                {tUi(opt.label)}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                    {/* 声音 on/off */}
                    <div className="relative" data-gen-dropdown-type="kling-v26-sound">
                        <button
                            onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown?.type === 'kling-v26-sound' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'kling-v26-sound' }); }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                            title={tUi("是否生成声音")}
                        >
                            {((node.settings?.klingV26Sound as string) || 'off') === 'on' ? tUi("声音 on") : tUi("声音 off")}
                        </button>
                        {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'kling-v26-sound' && (
                            <div className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`} onMouseDown={e => e.stopPropagation()}>
                                {[{ value: 'on', label: 'on' }, { value: 'off', label: 'off' }].map((opt) => (
                                    <button key={opt.value} onClick={() => { updateNode(node.id, { settings: { ...(node.settings || {}), klingV26Sound: opt.value as 'on' | 'off' } }); setActiveDropdown(null); }} className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${((node.settings?.klingV26Sound as string) || 'off') === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}>
                                        {tUi(opt.label)}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </>
            );
        })()}
        
        {/* Kling v3：声音（分辨率已并入合并弹层） */}
        {node.type === 'gen-video' && isKlingV3UiModel(currentModel) && (() => {
            const soundDropdownType = isKlingV3Fal ? 'kling-v3-fal-sound' : 'kling-v3-sound';
            return (
                <>
                    {/* 声音 on/off，默认 on */}
                    <div className="relative" data-gen-dropdown-type={soundDropdownType}>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setActiveDropdown(
                                    activeDropdown?.type === soundDropdownType &&
                                        activeDropdown?.nodeId === node.id
                                        ? null
                                        : { nodeId: node.id, type: soundDropdownType },
                                );
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                            title={isKlingV3Fal ? tUi("原生音频（Fal generate_audio）") : tUi("音画同步（默认开声音）")}
                        >
                            {((node.settings?.klingV3Sound as string) ?? 'on') === 'on'
                                ? tUi("声音 on")
                                : tUi("声音 off")}
                        </button>
                        {activeDropdown?.nodeId === node.id &&
                            activeDropdown?.type === soundDropdownType && (
                                <div
                                    className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {[
                                        { value: 'on', label: 'on' },
                                        { value: 'off', label: 'off' },
                                    ].map((opt) => (
                                        <button
                                            key={opt.value}
                                            onClick={() => {
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...(node.settings || {}),
                                                        klingV3Sound: opt.value as 'on' | 'off',
                                                    },
                                                });
                                                setActiveDropdown(null);
                                            }}
                                            className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${((node.settings?.klingV3Sound as string) ?? 'on') === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                        >
                                            {tUi(opt.label)}
                                        </button>
                                    ))}
                                </div>
                            )}
                    </div>
                </>
            );
        })()}
        
        {/* Kling 3.0 Omni：声音（分辨率已并入合并弹层） */}
        {node.type === 'gen-video' && isKlingV3Omni && (() => {
            const hasOmniVideoInput = !!(
                (node.settings?.klingVideoUrl as string | undefined) ||
                (node.settings?.klingVideoFile as File | null)
            );
            const effectiveSound = hasOmniVideoInput
                ? 'off'
                : ((node.settings?.klingV3Sound as string) ?? 'on');
            return (
                <>
                    <div className="relative" data-gen-dropdown-type="kling-v3-omni-sound">
                        <button
                            type="button"
                            disabled={hasOmniVideoInput}
                            onClick={(e) => {
                                if (hasOmniVideoInput) return;
                                e.stopPropagation();
                                setActiveDropdown(
                                    activeDropdown?.type === 'kling-v3-omni-sound' &&
                                        activeDropdown?.nodeId === node.id
                                        ? null
                                        : { nodeId: node.id, type: 'kling-v3-omni-sound' },
                                );
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${hasOmniVideoInput ? 'cursor-not-allowed opacity-60 ' : ''}${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                            title={hasOmniVideoInput ? tUi("有参考视频时 sound 只能为 off") : tUi("是否生成声音")}
                        >
                            {effectiveSound === 'on' ? tUi("声音 on") : tUi("声音 off")}
                        </button>
                        {!hasOmniVideoInput &&
                            activeDropdown?.nodeId === node.id &&
                            activeDropdown?.type === 'kling-v3-omni-sound' && (
                                <div
                                    className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {[
                                        { value: 'on', label: 'on' },
                                        { value: 'off', label: 'off' },
                                    ].map((opt) => (
                                        <button
                                            key={opt.value}
                                            onClick={() => {
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...(node.settings || {}),
                                                        klingV3Sound: opt.value as 'on' | 'off',
                                                    },
                                                });
                                                setActiveDropdown(null);
                                            }}
                                            className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${((node.settings?.klingV3Sound as string) ?? 'on') === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                        >
                                            {tUi(opt.label)}
                                        </button>
                                    ))}
                                </div>
                            )}
                    </div>
                </>
            );
        })()}

        {/* Kling Native 4K：常规生产/视频参考 → 生成声音；视频转视频 → 保留原声 */}
        {node.type === 'gen-video' && isKlingO3FalFamily(currentModel) && (() => {
            const workflow = resolveKlingNative4kFalWorkflowMode(
                (node.settings || {}) as Record<string, unknown>,
            );
            const showKeepAudio = klingNative4kFalWorkflowShowsKeepAudio(workflow);
            const showSound = klingNative4kFalWorkflowShowsSound(workflow, currentModel);
            if (!showKeepAudio && !showSound) return null;
            const soundKey = showKeepAudio
                ? KLING_NATIVE_4K_SETTINGS_KEEP_AUDIO_KEY
                : KLING_NATIVE_4K_SETTINGS_SOUND_KEY;
            const defaultOn = showKeepAudio;
            const current =
                String((node.settings as Record<string, unknown> | undefined)?.[soundKey] || '') ||
                (defaultOn ? 'on' : 'off');
            const dropdownType = showKeepAudio
                ? 'kling-native-4k-keep-audio'
                : 'kling-native-4k-sound';
            return (
                <div className="relative" data-gen-dropdown-type={dropdownType}>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setActiveDropdown(
                                activeDropdown?.type === dropdownType &&
                                    activeDropdown?.nodeId === node.id
                                    ? null
                                    : { nodeId: node.id, type: dropdownType },
                            );
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                        title={showKeepAudio ? tUi("是否保留参考视频原声") : tUi("是否生成原生音频")}
                    >
                        {showKeepAudio
                            ? current === 'on'
                                ? tUi("保留原声")
                                : tUi("去掉原声")
                            : current === 'on'
                              ? tUi("声音 on")
                              : tUi("声音 off")}
                    </button>
                    {activeDropdown?.nodeId === node.id && activeDropdown?.type === dropdownType && (
                        <div
                            className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {[
                                { value: 'on', label: 'on' },
                                { value: 'off', label: 'off' },
                            ].map((opt) => (
                                <button
                                    key={opt.value}
                                    onClick={() => {
                                        updateNode(node.id, {
                                            settings: {
                                                ...(node.settings || {}),
                                                [soundKey]: opt.value as 'on' | 'off',
                                            },
                                        });
                                        setActiveDropdown(null);
                                    }}
                                    className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${current === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                >
                                    {tUi(opt.label)}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            );
        })()}

        {/* Happy Horse：视频剪辑 → 智能配音 / 保留原声 */}
        {node.type === 'gen-video' && isHappyHorseFalModel(currentModel) && (() => {
            const workflow = resolveHappyHorseFalWorkflowMode(
                (node.settings || {}) as Record<string, unknown>,
            );
            if (!happyHorseFalWorkflowShowsAudioSetting(workflow)) return null;
            const current =
                String((node.settings as Record<string, unknown> | undefined)?.[HAPPY_HORSE_SETTINGS_AUDIO_KEY] || '') ||
                'auto';
            const dropdownType = 'happy-horse-audio';
            return (
                <div className="relative" data-gen-dropdown-type={dropdownType}>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setActiveDropdown(
                                activeDropdown?.type === dropdownType &&
                                    activeDropdown?.nodeId === node.id
                                    ? null
                                    : { nodeId: node.id, type: dropdownType },
                            );
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'}`}
                        title={tUi("音频处理：智能配音由模型决定是否重配；保留原声沿用源视频音轨")}
                    >
                        {current === 'origin' ? tUi("保留原声") : tUi("智能配音")}
                    </button>
                    {activeDropdown?.nodeId === node.id && activeDropdown?.type === dropdownType && (
                        <div
                            className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-28 rounded-lg shadow-xl p-1 z-[100] border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'}`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {[
                                { value: 'auto', label: '智能配音' },
                                { value: 'origin', label: '保留原声' },
                            ].map((opt) => (
                                <button
                                    key={opt.value}
                                    onClick={() => {
                                        updateNode(node.id, {
                                            settings: {
                                                ...(node.settings || {}),
                                                [HAPPY_HORSE_SETTINGS_AUDIO_KEY]: opt.value,
                                            },
                                        });
                                        setActiveDropdown(null);
                                    }}
                                    className={`w-full text-center py-1 text-[10px] rounded ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'} ${current === opt.value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                >
                                    {tUi(opt.label)}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            );
        })()}
        
        {/* 可灵 V3：智能分镜（底栏胶囊开关，样式同「联网」；提示词框本身就是单镜头内容） */}
        {node.type === 'gen-video' && showsKlingMultiShotUiModel(currentModel) && (
            <label
                className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                title={
                    node.settings?.klingV3MultiShot
                        ? tUi("智能分镜已开启：AI 将按描述自动拆多镜头（再点关闭）")
                        : tUi("开启智能分镜：AI 将根据提示词自动生成多镜头")
                }
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
            >
                <input
                    type="checkbox"
                    checked={!!node.settings?.klingV3MultiShot}
                    onChange={(e) => {
                        const next = e.target.checked;
                        updateNode(node.id, {
                            settings: {
                                ...(node.settings || {}),
                                klingV3MultiShot: next,
                                klingV3ShotType:
                                    (node.settings?.klingV3ShotType as string) || 'intelligence',
                            },
                        });
                    }}
                    className="h-3 w-3 cursor-pointer"
                />
                <span className="whitespace-nowrap">{tUi("智能分镜")}</span>
            </label>
        )}

        {/* 可灵：主体选择（参考主体列表） */}
        {node.type === 'gen-video' && showsKlingSubjectUiModel(currentModel) && (
            <button
                onClick={(e) => { 
                    e.stopPropagation(); 
                    setShowKlingSubjectSelector(true);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                    (node.settings?.klingSubjects as string[] || []).length > 0
                        ? isDark
                            ? 'bg-transparent border-white/50 text-white'
                            : 'bg-cyan-500/30 border-cyan-400 text-cyan-700'
                        : isDark
                            ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                            : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                }`}
                title={(node.settings?.klingSubjects as string[] || []).length > 0 
                    ? tUi("已选择 {0} 个主体", (node.settings?.klingSubjects as string[] || []).length) 
                    : tUi("参考主体列表")}
            >
                <Camera size={12} />
                <span>{(node.settings?.klingSubjects as string[] || []).length > 0 
                    ? `${(node.settings?.klingSubjects as string[] || []).length}` 
                    : tUi("主体")}</span>
            </button>
        )}
        
        {/* Kling Omni 视频上传按钮 */}
        {node.type === 'gen-video' && isKlingOmni && ((): React.ReactNode => {
            const videoFile = (node.settings?.klingVideoFile as File | null) || null;
            
            return (
                <button
                    onClick={(e) => { 
                        e.stopPropagation(); 
                        // 直接打开上传面板
                        setShowVideoSegmentSelector(true);
                    }}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                        videoFile
                            ? isDark
                                ? 'bg-transparent border-white/50 text-white'
                                : 'bg-emerald-500/30 border-emerald-400 text-emerald-700'
                            : isDark
                                ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                    }`}
                    title={videoFile ? videoFile.name : tUi("上传视频")}
                >
                    <Video size={12} />
                    <span>{videoFile ? tUi("视频✓") : tUi("视频")}</span>
                </button>
            );
        })()}
        
        {/* Kling Omni 图片上传按钮 */}
        {node.type === 'gen-video' && isKlingOmni && (
            <button
                onClick={(e) => { 
                    e.stopPropagation(); 
                    setShowKlingImageUploadPanel(true);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                    (node.settings?.klingImages as Array<{ url: string; file: File }> || []).length > 0
                        ? isDark
                            ? 'bg-transparent border-white/50 text-white'
                            : 'bg-blue-500/30 border-blue-400 text-blue-700'
                        : isDark
                            ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                            : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                }`}
                title={(node.settings?.klingImages as Array<{ url: string; file: File }> || []).length > 0 
                    ? tUi("已上传 {0} 张图片", (node.settings?.klingImages as Array<{ url: string; file: File }> || []).length) 
                    : tUi("上传图片")}
            >
                <ImagePlus size={12} />
                <span>
                    {(node.settings?.klingImages as Array<{ url: string; file: File }> || []).length > 0 
                        ? tUi("图片({0})", (node.settings?.klingImages as Array<{ url: string; file: File }> || []).length) 
                        : tUi("图片")}
                </span>
            </button>
        )}
        
        {directorBar}

        {!collapseApiToModelFooter && showThirdPartyPlatformUi && node.type === 'gen-video' ? (
            <PlatformGroupPicker
                nodeId={node.id}
                platformGroup={nodePlatformGroup}
                modelName={platformPricingModelName}
                modelId={currentModel}
                modelConfigId={currentModel}
                uiResolution={isSoonMjV9 ? soonMjV9Quality : uiResolution}
                isDark={isDark}
                nodeSettings={node.settings as Record<string, unknown> | undefined}
                updateNode={updateNode}
                compact={isGenNodeToolbarCompact}
                truncateHead3={isGenNodeToolbarCompact}
                buttonVariant="square"
                menuPlacement="above"
            />
        ) : null}

        {/* 批量生成数量选择（仅图片生成节点且支持批量的模型） */}
        {node.type === 'gen-image' && (() => {
            const BATCH_SUPPORTED_MODELS = [
                'nano-banana',
                NANO_BANANA_FAL_MODEL_ID,
                'nano-banana-2',
                'gemini-3.1-flash-image-preview',
                'gemini-nano-banana-2.1',
                GEMINI_NANO_BANANA_21_FAL_MODEL_ID,
                'gemini-nano-banana-3',
                NANO_BANANA_3_FAL_MODEL_ID,
                'gemini-3.1-flash-lite-image',
                GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID,
                GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID,
                NANO_BANANA_2_FAL_MODEL_ID,
                MUSE_IMAGE_FAL_MODEL_ID,
                MAI_IMAGE_25_PRO_FAL_MODEL_ID,
                FIBO_2_GENERATE_FAL_MODEL_ID,
                QWEN_IMAGE_3_FAL_MODEL_ID,
                MINIMAX_H3_IMAGE_FAL_MODEL_ID,
                KLING_V4_IMAGE_FAL_MODEL_ID,
                KLING_V4_LONG_IMAGE_FAL_MODEL_ID,
                SEEDREAM_50_LITE_FAL_MODEL_ID,
                SEEDREAM_50_PRO_FAL_MODEL_ID,
                SEEDREAM_50_PRO_US_FAL_MODEL_ID,
                SEEDREAM_55_FAL_MODEL_ID,
                'gpt-image',
                'gpt-image-1.5',
                'gpt-image-2',
                'gpt-image-2.5-sunburst',
                'gpt-image-2.5-flare',
                'gpt-image-2.6-sunburst',
                'gpt-image-2.6-flare',
                'gpt-image-2.6-soon',
                'gpt-image-2.6-1k-soon',
                'gpt-image-2.5-1k-soon',
                'gpt-image-2-all',
                GPT_IMAGE_2_FAL_MODEL_ID,
                GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID,
                GPT_IMAGE_25_FLARE_FAL_MODEL_ID,
                GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID,
                'gpt-image-2.6-flare-fal',
                'flux-kontext',
                'z-image-official',
                'z-image-turbo-fal',
                'moss-image-fal',
                GROK_IMAGINE_IMAGE_20_MODEL_ID,
                GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID,
                GROK_IMAGINE_IMAGE_FAL_MODEL_ID,
                GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID,
            ];
            const selectedModel = (node.settings?.model as string) || '';
            const showBatchOption =
                BATCH_SUPPORTED_MODELS.includes(selectedModel) ||
                isGrokImagineImage20UiModel(selectedModel);
            const batchSizeOptions = selectedModel === GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID || selectedModel === GROK_IMAGINE_IMAGE_FAL_MODEL_ID || selectedModel === GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID || selectedModel === MAI_IMAGE_25_PRO_FAL_MODEL_ID || selectedModel === FIBO_2_GENERATE_FAL_MODEL_ID || selectedModel === QWEN_IMAGE_3_FAL_MODEL_ID || selectedModel === MINIMAX_H3_IMAGE_FAL_MODEL_ID || selectedModel === KLING_V4_LONG_IMAGE_FAL_MODEL_ID || selectedModel === SEEDREAM_50_LITE_FAL_MODEL_ID || selectedModel === SEEDREAM_50_PRO_FAL_MODEL_ID || selectedModel === SEEDREAM_50_PRO_US_FAL_MODEL_ID || selectedModel === SEEDREAM_55_FAL_MODEL_ID
                ? [
                    { value: 1, label: '1×' },
                    { value: 2, label: '2×' },
                    { value: 4, label: '4×' },
                ]
                : [
                    { value: 1, label: '1×' },
                    { value: 2, label: '2×' },
                    { value: 4, label: '4×' },
                    { value: 9, label: '9×' },
                ];
            const rawBatchSize = Number(node.settings?.batchSize || 1);
            const displayBatchSize = batchSizeOptions.some((opt) => opt.value === rawBatchSize) ? rawBatchSize : 1;

            if (!showBatchOption) return null;

            return (
                <div className="relative shrink-0 overflow-visible" data-gen-dropdown-type="batchSize">
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setActiveDropdown(activeDropdown?.type === 'batchSize' && activeDropdown?.nodeId === node.id ? null : { nodeId: node.id, type: 'batchSize' });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`node-dropdown-button flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                            activeDropdown?.type === 'batchSize' && activeDropdown?.nodeId === node.id
                                ? isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-gray-900'
                                : isDark
                                    ? 'bg-transparent hover:bg-white/10 text-white'
                                    : 'bg-transparent hover:bg-black/5 text-gray-900'
                        }`}
                        title={tUi("从当前节点发送的 AP 任务窗口数")}
                    >
                        {displayBatchSize}×
                    </button>
                    {activeDropdown?.nodeId === node.id && activeDropdown?.type === 'batchSize' && (
                        <div
                    // 对齐 TapNow TimesSelector：p-1.5 / rounded-xl 竖排，大数在上；配色用画布浮层色，不加阴影
                    className={`node-dropdown-menu absolute bottom-full left-1/2 -translate-x-1/2 mb-2 rounded-xl p-1.5 z-[100] border ${
                        isDark
                            ? 'bg-[#262626] border-white/10'
                            : 'bg-white border-zinc-200'
                    }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <div className="flex flex-col items-stretch gap-1">
                                {[...batchSizeOptions].reverse().map(({ value, label }) => (
                                    <button
                                        key={value}
                                        onClick={() => {
                                            updateNode(node.id, {
                                                settings: { ...(node.settings || {}), batchSize: value, batchCount: value },
                                            });
                                            saveModelSettings(selectedModel, { imageCount: value });
                                            setActiveDropdown(null);
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                                            displayBatchSize === value
                                                ? isDark ? 'bg-white/10 text-white' : 'bg-zinc-100 text-zinc-900'
                                                : isDark
                                                    ? 'text-white/50 hover:bg-white/5 hover:text-white'
                                                    : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            );
        })()}

        {!collapseApiToModelFooter && (node.type === 'gen-image' || node.type === 'gen-video') ? (
            <label
                className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                onMouseDown={(e) => e.stopPropagation()}
                title={tUi("图片改用 Base64 发送到 API，视频仍走链接")}
            >
                <input
                    type="checkbox"
                    checked={Boolean(node.settings?.ossImageBase64)}
                    onChange={(e) => {
                        const next = e.target.checked;
                        updateNode(node.id, {
                            settings: { ...(node.settings || {}), ossImageBase64: next },
                        });
                    }}
                    className="h-3 w-3 cursor-pointer"
                    onMouseDown={(e) => e.stopPropagation()}
                />
                <span className="whitespace-nowrap">B64</span>
            </label>
        ) : null}

        {/* 绘画：OSS 放在张数 / 摄像机之后（本地缓存模式） */}
        {!collapseApiToModelFooter && node.type === 'gen-image' ? (
            <div className="shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                <GenGenOssToggle
                    node={node}
                    isDark={isDark}
                    isGenNodeToolbarCompact={isGenNodeToolbarCompact}
                    genUseAliyunOss={genUseAliyunOss}
                    globalOssUploadEnabled={globalOssUploadEnabled}
                    ossConfigured={ossConfigured}
                    mediaHostingProvider={mediaHostingProvider}
                    getLatestSettings={getLatestNodeSettings}
                    onGenUseAliyunOssChange={onGenUseAliyunOssChange}
                    updateNode={updateNode}
                />
            </div>
        ) : null}
        
        {/* 异步/同步模式开关（支持的模型） */}
        {false && node.type === 'gen-image' && (() => {
            const ASYNC_SUPPORTED_MODELS = [
                'nano-banana',      // Nano Banana
                NANO_BANANA_FAL_MODEL_ID,
                'nano-banana-2',    // Nano Banana Pro
                'gemini-3.1-flash-image-preview', // Nano Banana 2
                'gemini-nano-banana-2.1', // Nano Banana 2.1
                'gemini-nano-banana-3', // Nano Banana 3
                'gemini-3.1-flash-lite-image', // Nano Banana 2 Lite
                'gpt-image',        // GPT-4o Image
                'gpt-image-1.5',    // GPT Image 1.5
                'gpt-image-2',      // GPT Image 2
                'gpt-image-2.5-sunburst',
                'gpt-image-2.5-flare',
                'gpt-image-2.6-sunburst',
                'gpt-image-2.6-flare',
                'gpt-image-2-all',  // GPT Image 2 -All
                'qwen-image-edit',  // Qwen Image Edit（/v1/images/edits）
                'flux-kontext',     // Flux Kontext（默认 images?async=true）
                'grok-4.1-image',   // Grok 4.1 Image（默认 images?async=true）
                'grok-4.2-image',   // Grok 4.2 Image（默认 images?async=true）
                'grok-imagine-image', // Grok-Imagine（官方 model，第三方网关）
                'grok-imagine-image-quality', // Grok-Quality
                'grok-imagine-image-2.0', // Grok-Imagine 2.0（官方 quality low|medium）
            ];
            const selectedModel = (node.settings?.model as string) || '';
            const showAsyncToggle = ASYNC_SUPPORTED_MODELS.includes(selectedModel);
            
            if (!showAsyncToggle) return null;
            
            const currentMode = (node.settings?.useAsyncMode as boolean) ?? true; // 默认异步
            
            return (
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        const next = !currentMode;
                        updateNode(node.id, { settings: { ...(node.settings || {}), useAsyncMode: next } });
                        saveModelSettings(selectedModel, { imageAsyncMode: next });
                    }}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border whitespace-nowrap shrink-0 ${
                        isDark
                            ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                            : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                    }`}
                    title={currentMode ? tUi("异步模式（轮询）- 更稳定") : tUi("同步模式（直接返回）- 更快但可能超时")}
                >
                    {currentMode ? tUi("异步") : tUi("同步")}
                </button>
            );
        })()}
    </div>
    </GenToolbarParamsFold>
    </>}

    <PromptEnhanceControl
        kind={node.type === 'gen-video' ? 'video' : 'image'}
        value={node.prompt || ''}
        onChange={(prompt) => {
            if (prompt !== (node.prompt || '')) updateNode(node.id, { prompt });
        }}
        isDark={isDark}
        scopeId={node.id}
        mediaCount={
            ['default', 'start', 'end', 'image', 'first_frame', 'last_frame']
                .filter((inputType) => getConnectedImageForInput(node.id, inputType))
                .length
        }
        disabled={isGeneratingUi}
    />
    <VoiceInputControl
        nodeId={node.id}
        value={node.prompt || ''}
        onChange={(prompt) => {
            if (prompt !== (node.prompt || '')) updateNode(node.id, { prompt });
        }}
        isDark={isDark}
        disabled={isGeneratingUi}
    />
    <GenSubmitButton
        nodeId={node.id}
        isDark={isDark}
        isGeneratingUi={isGeneratingUi}
        directorActive={h3MaxDirectorLive}
        directorConnecting={h3MaxDirectorSession?.status === 'connecting'}
        onGenerate={handleStartGenerate}
    />
</div>
        </>
    );
});
