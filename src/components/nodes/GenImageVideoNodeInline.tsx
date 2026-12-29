import { collectSeedanceConnectedMaterials } from './genImageVideo/collectSeedanceConnectedMaterials';
import { useGenPromptPreview } from './genImageVideo/useGenPromptPreview';
import { useGenSpatialTools } from './genImageVideo/useGenSpatialTools';
import { createCanvasNodeIndex } from '../../app/nodeServices/canvasNodeIndex';
import { getCanvasIncomingConnections } from '../../app/nodeServices/canvasConnectionIndex';
import { notifyPreviewEventForLease } from '../../app/generation/generationCanvasEffects';
import { useGenUpstreamTools } from './genImageVideo/useGenUpstreamTools';
import { useGenSourceToolRemoval } from "./genImageVideo/useGenSourceToolRemoval";
import { seedanceMaterialRemovalPlan } from './genImageVideo/seedanceMaterialRemovalPlan';
import { useSeedanceMaterialImport } from './genImageVideo/useSeedanceMaterialImport';
import { useGenModelSettingsSync } from "./genImageVideo/useGenModelSettingsSync";
import { useGenConnectedReferences } from "./genImageVideo/useGenConnectedReferences";
import { useFloatingToolbarPresence } from '../../app/canvasNodes/useFloatingToolbarPresence';
import { FaceRetouchDialog } from '../../features/faceRetouch/FaceRetouchDialog';
import { placeRetouchedImage } from '../../features/faceRetouch/placeResult';
import { useGenModelMenu } from "./genImageVideo/useGenModelMenu";
import { geminiMediaMode } from "../../config/geminiWebModels";
import { isFlowWebModel } from "../../config/flowWebModels";
import { createReferenceVideoFrameThumb } from "./genImageVideo/createReferenceVideoFrameThumb";
import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  startTransition,
  memo,
} from "react";
import {
  getCanvasPanning,
  markCanvasGenerationBurst,
  subscribeCanvasPanning,
} from "../../utils/canvasDragState";
import { registerCanvasNodeLabel } from "../../utils/canvasNodeLabelScale";
import { useGenPromptLiveCanvasView } from "../../hooks/useGenPromptLiveCanvasView";
import { useFloatingPromptPanelBoundary } from "../../hooks/useFloatingPromptPanelBoundary";
import { useApplyCanvasLockedUiScale } from "../../hooks/useApplyCanvasLockedUiScale";
import { PromptComposerPopup } from "./PromptComposerPopup";
import { usePromptExpandMode } from "../../utils/promptExpandMode";
import { setNodeGeneratingVisual } from "../../utils/canvasNodeGeneratingVisual";
import { noteCanvasGenerationStarted } from "../../utils/projectOpenGenerationReconcile";
import { yieldToMain } from "../../utils/yieldToMain";
import {
  hasChatAgentInternalReferenceBlock,
  stripChatAgentInternalReferenceInstructions,
} from "../../utils/chatAgentReferenceSemantics";
import {
  collectDirectUpstreamTextAndAgentNodes,
  resolveGenNodeTextFromUpstream,
  isGenNodePlaceholderPrompt,
  isSyncedUpstreamCopy,
} from "../../utils/genNodeUpstreamText";
import {
  buildCompactGenResultApplyNode,
  buildGenNodeRegenerateClearPatch,
  genNodeHasDisplayContent,
  markCompactLightboxHandled,
  type CompactGenResultEntry,
} from "../../utils/compactGenVersions";
import {
  scrollDropdownMenuToSelected,
  DROPDOWN_OPTION_SELECTED_ATTR,
  DROPDOWN_OPTION_KEY_ATTR,
  GPT_IMAGE_2_MODEL_FAMILY_IDS,
} from "../../utils/dropdownScrollToSelected";
import { normalizeJimengCliVideoModelId } from "../../utils/jimengCliUrl";
import {
  GEN_PREVIEW_HOVER_CHROME_ENTER,
  GEN_PREVIEW_HOVER_CHROME_LEAVE,
} from "../../utils/canvasNodeHoverChrome";
import { createPortal, flushSync, unstable_batchedUpdates } from "react-dom";
import { X, Music } from "lucide-react";
import {
  type LightingSettings,
} from "../UI/lightControl/types";
import { relightPreviewRevision } from "../UI/lightControl/relightLiveParams";
import {
  Video,
  ImagePlus,
  ChevronRight,
  Check,
  Camera,
  FileText,
  Edit3,
  ImageUp,
  MousePointerClick,
  Folder,
  ChevronLeft,
  Move,
} from "lucide-react";
import {
  getRatiosForModel,
  isVeoModel,
  isVeoVideoUiModel,
  isGrokVideoModel,
  isGrokVideoUiModel,
  isHailuoModel,
    isMiniMaxH3Model,
    isMiniMaxH3MaxFalModel,
    isMiniMaxH3MaxFalLiveDirectorEnabled,
  showsKlingSubjectUiModel,
  isWan26Model,
  isKlingO1Model,
  isKlingOmniVideoModel,
  isKlingV3OmniModel,
  isKlingV25TurboModel,
  isKlingV26Model,
  isKlingV3Model,
  isKlingV25TurboUiModel,
  isKlingV26UiModel,
  isKlingV3UiModel,
  isViduModel,
  supportsViduStartEndFrames,
  isSeedanceModel,
  isSeedance15ProModel,
  isJimengSeedanceModel,
  isSeedanceSdolsUnifiedModel,
  isSeedance25SdolsModel,
  isSeedance20FalModel,
  isSeedance20MiniFalModel,
  isSeedance20FastFalModel,
  isSeedance25FlashFalModel,
  isSeedance25FalModel,
  isSeedance26FalModel,
  isSeedance26SoonModel,
  normalizeSeedanceSdolsUiResolution,
  normalizeSeedanceUiResolution,
  normalizeSeedanceVideoDuration,
  isMjVideoModel,
  isMidjourneyImageModel,
  supportsStartEndFrames,
  MJ_VERSIONS,
  isGptImage2FalModel,
  isNanoBanana2FalModel,
  isGemini31FlashImageFalModel,
  isNanoBananaFalModel,
  isAnyNanoBananaFalModel,
  isBasicNanoBananaComflyModel,
  normalizeNanoBananaComflyNodeSettings,
} from "../../config/api.constants";
import type {
  CanvasNode,
  Connection,
  HistoryItem,
  MultiAngleConfig,
  ImageMarker,
  CanvasData,
  MarkerLevel,
} from "../../types";
import { isHistoryItemActivelyGenerating } from "../../utils/historyTaskLifecycle";
import { localCacheManager } from "../../hooks/useCacheDirectory";
import { thumbnailStore } from "../../utils/thumbnailStore";
import { assetStore } from "../../utils/assetStore";
import { contentStore } from "../../utils/contentStore";
// 镜头工坊挂在绘画和视频节点底栏，由 GenFullBottomToolbar 渲染
import { createNode } from "../../utils/nodeFactory";
import {
  buildPortraitTexturePrompt,
  isPortraitTextureActive,
  PORTRAIT_TEXTURE_NODE_NAME,
  type PortraitTextureSettings,
} from "../../utils/portraitTexture";
import {
  addMoodFaceFromBox,
  buildMoodAdjustPrompt,
  isMoodAdjustActive,
  MOOD_ADJUST_NODE_NAME,
  normalizeMoodAdjustSettings,
  selectMoodFaceId,
  type MoodAdjustSettings,
} from "../../utils/moodAdjust";
import { MoodFaceBoxOverlay } from "../UI/MoodFaceBoxOverlay";
import { createLinkedImageInfoJsonNode } from "../../utils/imageInfoJson";
import {
  buildApTaskWindowFanout,
  resolveApTaskWindowCount,
} from "../../utils/genApTaskWindows";
import { addGenerationConnectionExtras } from "../../utils/generationConnectionsLive";
import { saveAnnotationAsDownstreamGenImage } from "../../utils/imageAnnotationSave";
import type { ImageAnnotationDocument } from "../../utils/imageAnnotationTypes";
import { withIsolatedToolDispatchSettings } from "../../utils/mediaToolDispatch";
import { isVideoUrl } from "../../utils/image";
import { calcInputImageNodeDisplaySize } from "../../utils/imageOptimizer";
import { withWireFingerWorldOffset } from "../../utils/connectingWireFingerOffset";
import {
  canvasNodePrefersOssDomDisplay,
  getGenNodeOssDisplayUrl,
  getGenNodeOssOriginalUrl,
  getGenNodeOssVideoPlaybackUrl,
  isGenNodeCanvasThumbDisplayUrl,
  isLikelyImageDisplayUrl,
  isLikelyVideoDisplayUrl,
  isLikelyOssThumbnailPixelSize,
  isOssPublicHttpUrl,
  isHostedMediaOriginalImageUrl,
  probeGenNodeOriginalImageDimensions,
  probeHttpImageDimensionsForLayout,
  getInputImageDisplayUrl,
  resolveGlobalOssThumbnailToOriginalUrl,
  resolveInputImageUrlForDownstream,
} from "../../utils/globalOssMaterial";
import { isCanvasLocalCacheMode } from "../../utils/canvasStorageMode";
import { getCanvasImageLoadingProps } from "../../utils/canvasImageDecodePriority";
import {
  MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
  isGlobalOssUploadEnabled,
  isMediaHostingOssConfigured,
  getMediaHostingProvider,
  getMediaHostingNodeToggleLabel,
  repairQiniuPublicUrl,
  type MediaHostingProvider,
} from "../../utils/mediaHostingOss";
import {
  getGenImageVideoOutputUrlAndAssetId,
  getGenImageVideoOutputUrlsForConnection,
  resolveAssetIdForGenNodeDisplay,
} from "../../utils/genNodeOutputUrl";
import { areGenImageVideoNodeInlinePropsEqual } from "./genImageVideoNodeInlineMemo";
import {
  resolveGenImageVideoRenderVariant,
  type GenImageVideoRenderVariant,
} from "./genImageVideo/isCompactGenNode";
import { GenVideoModelOverlayPanels } from "./genImageVideo/GenVideoModelOverlayPanels";
import { GenKlingOmniModelConnectionEffect } from "./genImageVideo/GenKlingOmniModelConnectionEffect";
import type {
  GenFullOverlayBundle,
  GenFullOverlayLatestVideoInfo,
} from "./genImageVideo/genFullOverlayTypes";
import { createGenFullOverlayStub } from "./genImageVideo/genFullOverlayTypes";
import type { GenCompactUiBundle } from "./genImageVideo/genCompactUiTypes";
import { useGenCompactPreviewRuntime } from "./genImageVideo/hooks/useGenCompactPreviewRuntime";
import { createGenCompactUiStub } from "./genImageVideo/genCompactUiTypes";
import { GenCompactPreviewSection } from "./genImageVideo/GenCompactPreviewSection";
import { GenNodeFailureOverlay } from "./genImageVideo/GenNodeFailureOverlay";
import type {
  AtMentionImageAssetItem,
  ConnectedInputItem,
  GenImageVideoNodeInlineProps,
  SeedanceMaterialItem,
} from "./genImageVideo/types/genImageVideoNodeTypes";
import {
  applyCompactGenMediaFitToNodesList,
  formatCompactHeaderSizeLabel,
  isViduStyleVideoUrl,
  parsePreviewSizeLabel,
} from "./genImageVideo/utils/compactPreviewUtils";
import { mergeSeedanceMaterialsWithConnections, parseSeedanceConnMaterialId, resolveCanvasSourceAssetIdForSeedance, resolveSeedanceConnSourceNode, resolveSeedanceMaterialStripDisplayUrl } from "./genImageVideo/utils/seedanceMaterialUtils";
import {
  PROMPT_EXPANDED_ABSOLUTE_MAX_PX,
  PROMPT_EXPANDED_MIN_PX,
  PROMPT_LIBRARY_EXPANDED_PX,
  PROMPT_LIBRARY_LIST_MAX_PX,
  computeGenPromptExpandedMaxHeightPx,
} from "./genImageVideo/constants/genPromptLayoutConstants";
import type {
  MaterialLibraryAsset,
  MaterialLibraryFolder,
} from "../../config/materialLibrary";
import { useLazyContent, useLazyContents } from "../../hooks/useLazyContent";
import {
  getModelSettings,
  saveModelSettings,
  saveLastUsedModel,
  applyImageModelMemoryToNodeSettings,
  applyPlatformGroupMemoryToSettings,
  normalizeGptImage2AllNodeSettings,
  normalizeGptImage2NodeSettings,
  type ModelSettings,
} from "../../utils/modelSettingsMemory";
import { PlatformGroupPicker } from "../UI/PlatformGroupPicker";
import {
    formatPlatformGroupDisplayLabel,
    shouldShowGatewayKeyPicker,
} from "../../utils/platformGroupTokens";
import { apiConfigManager } from "../../config";
import type { ApiConfig } from "../../config/api.types";
import {
  truncateLabelHead3,
} from "../../config/api.constants";
import { VideoSegmentSelector } from "../UI/VideoSegmentSelector";
import { RatioLegendBar } from "../UI/RatioLegendBar";
import { GenNodePortalDropdownMenu } from "../UI/GenNodePortalDropdownMenu";
import {
  isGptImage2ApiModel,
  isGptImage2OfficialFormatModel,
  isGptImage2OfficialSizeUiModel,
  GPT_IMAGE_2_API_QUALITY_LABELS,
  GPT_IMAGE_2_API_QUALITY_OPTIONS,
  resolveGptImage2ApiQuality,
} from "../../utils/gptImage2OfficialSize";
import {
  GptImage2SizeControls,
  getGptImage2SizeToolbarButtonLabels,
} from "./GptImage2SizeControls";
import { estimateGenImageToolbarReservedPx } from "../../utils/genImageToolbarLayout";
import { estimateGenVideoToolbarReservedPx } from "../../utils/genVideoToolbarLayout";
import { PromptExpandButton } from "./PromptExpandButton";
import {
  GPT_IMAGE_2_FAL_MODEL_ID,
  normalizeGptImage2FalNodeSettings,
  GPT_IMAGE_2_FAL_QUALITY_LABELS,
  GPT_IMAGE_2_FAL_FORMAT_LABELS,
} from "../../utils/gptImage2Fal";
import {
  NANO_BANANA_2_FAL_MODEL_ID,
  normalizeNanoBanana2FalNodeSettings,
  NANO_BANANA_2_FAL_FORMAT_LABELS,
} from "../../utils/nanoBanana2Fal";
import {
  GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID,
  normalizeGemini31FlashImageFalNodeSettings,
  NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS,
} from "../../utils/nanoBanana2FlashFal";
import {
  NANO_BANANA_FAL_MODEL_ID,
  normalizeNanoBananaFalNodeSettings,
  NANO_BANANA_FAL_FORMAT_LABELS,
} from "../../utils/nanoBananaFal";
import {
  FAL_SAFETY_TOLERANCE_LABELS,
  FAL_SAFETY_TOLERANCE_OPTIONS,
  resolveFalEnableWebSearch,
  resolveFalSafetyTolerance,
} from "../../utils/falNanoBananaCommon";
import {
  GROK_3_VIDEO_FAL_MODEL_ID,
  normalizeGrok3VideoFalNodeSettings,
} from "../../utils/grok3VideoFal";
import {
  GOOGLE_VEO3_FAL_MODEL_ID,
  GOOGLE_VEO31_PRO_FAL_MODEL_ID,
  GOOGLE_VEO31_FAST_FAL_MODEL_ID,
  GOOGLE_VEO31_LITE_FAL_MODEL_ID,
  normalizeVeo31FalNodeSettings,
} from "../../utils/veo31VideoFal";
import {
  SORA_2_FAL_MODEL_ID,
  SORA_2_PRO_FAL_MODEL_ID,
  normalizeSora2FalNodeSettings,
} from "../../utils/sora2VideoFal";
import {
  KLING_V25_TURBO_FAL_MODEL_ID,
  KLING_V26_FAL_MODEL_ID,
  KLING_V3_FAL_MODEL_ID,
  normalizeKlingFalNodeSettings,
} from "../../utils/klingVideoFal";

import {
  collectMaterialAtMentionEntries,
  getMaterialAtMentionCategoryNames,
} from "../../utils/materialAtMention";
import { createThumbnailForAi, getAssetIdForDisplayBlobUrl, getFullBlobForDisplayUrl, getFullBlobUrlForDisplayUrl, getImageDimensionsFromBlob, getOriginalDimensionsForDisplayUrl, getVideoDisplayUrl, PREVIEW_CALLBACK_MAX_DIM } from "../../utils/helpers";
import {
  getCursorOffsetInGenPromptEditable,
  normalizeGenNodePromptEditableDom,
  saveGenPromptCursorPos,
  setCursorToOffsetInEditable,
} from "../../utils/promptEditableCursor";
import {
  extractGenNodePromptFromContentEditable,
  flushGenNodePromptEditor,
  genNodePromptTextsEquivalent,
  getGenNodePromptEditorElement,
} from "../../utils/genNodePromptContentEditable";
import { useOssThumbZone } from "../../contexts/OssThumbViewportContext";
import { shouldShowOssViewportPlaceholder } from "../../utils/ossThumbViewport";
import { getViewportMediaShellClass } from "../../utils/viewportMediaShell";
import { useMediaNodeLabelDeferEffect } from "../../utils/mediaNodeLabelDefer";
import { isAssetAtMentionFloatingTarget } from "../UI/PromptTextareaWithAssetAtMention";
import { removeActiveAtMentionFromText } from "../../utils/atMentionText";
import { canDisplayConnectedRefImmediately, isConnectedRefOssDirectDisplayUrl, resolveConnectedRefOssDirectDisplayUrl, resolveConnectedReferenceLocalUrl, resolveConnectedRefAssetId, shouldPreferLocalConnectedAsset, buildReferenceImageSourceMap, resolveReferenceImageSourceNodeId, inferReferenceStripMediaType, resolveReferenceStripSyncDisplayUrl, pickConnectedReferenceThumbDisplayUrl, resolveReferenceStripVideoPlayUrl, resolveReferenceStripVideoPosterUrl, resolveConnectedReferenceDeclaredType, isReferenceStripPosterImage, swapReferenceStripOrder, mergeConnectedReferenceUrls } from "../../utils/connectedReferenceStripUtils";
import { getH3MaxDirectorSession } from "../../utils/minimaxH3MaxDirectorFal";
import {
  getGenVideoFramesConnectionSignature,
  isGenVideoFramesMode,
  isGenVideoFirstFrameOnly,
  migrateDefaultConnectionsToFrames,
  migrateFramesConnectionsToDefault,
  swapStartEndFrameConnections,
} from "../../utils/genVideoFramesConnection";
import {
  pruneReferenceKeySet,
  pruneReferenceObjectUrlMap,
  pruneReferenceThumbRecord,
  releaseStaleReferenceObjectUrl,
} from "../../utils/referenceStripMemory";
import {
  getCanvasGenNodeThumbSyncUrl,
  getCanvasNodeThumbSyncUrl,
  resolveCanvasNodeThumbAssetId,
} from "../../utils/canvasNodeThumbUrl";
import { ConnectedReferenceStripMediaThumb } from "./ConnectedReferenceStripMediaThumb";
import {
  referenceStripSlotTag,
  referenceStripTypeLabel,
  type PromptReferenceDisplayItem,
} from "../../utils/referenceStripAtTag";
import {
  PROMPT_INNER_SCROLL_CLASS,
  PROMPT_WRAPPER_COLLAPSED_CLASS,
  PROMPT_WRAPPER_EXPANDED_CLASS,
} from "../../utils/promptScrollShellClasses";
import {
  GEN_FLOATING_PROMPT_CARD_SURFACE_DARK,
  GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT,
  GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS,
  GEN_FLOATING_PROMPT_PANEL_HOST_STYLE,
  getCanvasLockedUiScale,
} from "../../constants/genPromptComposerLayout";
import { formatPromptLibraryDisplayName } from "../../config/prompts";

export type {
  AtMentionImageAssetItem,
  ConnectedInputItem,
  GenImageVideoNodeInlineProps,
  SeedanceMaterialItem,
} from "./genImageVideo/types/genImageVideoNodeTypes";

import { LazyImage } from "./genImageVideo/LazyGenImage";
import { PromptLibraryEditor } from "./genImageVideo/PromptLibraryEditor";
import { PromptInputWithTags } from "./genImageVideo/PromptInputWithTags";
import { GenConnectedImagesStrip } from "./genImageVideo/GenConnectedImagesStrip";
import { GenUpstreamConnectionsSection } from "./genImageVideo/GenUpstreamConnectionsSection";
import { GenStartEndFramesPanel } from "./genImageVideo/GenStartEndFramesPanel";
import { GenPreviewImageModal } from "./genImageVideo/GenPreviewImageModal";
import { GenFullBottomToolbarLazy, prefetchGenFullBottomToolbar } from "./genImageVideo/GenFullBottomToolbarLazy";
import { GenMediaTopToolbarLazy } from "./genImageVideo/GenMediaTopToolbarLazy";
import { GenMediaAnnotationEditorLazy } from "./genImageVideo/GenMediaAnnotationEditorLazy";
import { CropSelectFullscreenEditorLazy } from "./genImageVideo/CropSelectFullscreenEditorLazy";
import { buildGenFullToolbarApi } from "./genImageVideo/buildGenFullToolbarApi";
import { buildGenRefMetaByRawUrl } from "../../hooks/useGeneration/generationRequestSupport";
import { GenMjInstructionsPanel } from "./genImageVideo/GenMjInstructionsPanel";
import { GenSoraCharacterStrip } from "./genImageVideo/GenSoraCharacterStrip";
import { GenSeedanceReplaceMenu } from "./genImageVideo/GenSeedanceReplaceMenu";
import type { CropSelection } from "./CropSelectOverlay";
import {
  ColorAdjustPanelLazy,
  LightControlPanelLazy,
  PortraitTexturePanelLazy,
  MoodAdjustPanelLazy,
  LutColorPanelLazy,
  MarkerEditPanelLazy,
  MarkerLayerLazy,
  MultiAngleControllerLazy,
  PanoramaPanelLazy,
} from "./genImageVideo/GenMediaToolOverlaysLazy";
import { GenMediaEraserToolPanelLazy } from "./genImageVideo/GenMediaEraserOverlaysLazy";
import { useGenMediaEraserTool } from "./genImageVideo/useGenMediaEraserTool";
import { useGenMediaGradeTools } from "./genImageVideo/useGenMediaGradeTools";
import { useGenMediaSplitTools } from "./genImageVideo/useGenMediaSplitTools";
import {
  FreeSplitModalLazy,
  GridSplitModalLazy,
} from "./genImageVideo/GenMediaSplitModalsLazy";
import { ExpandModalLazy } from "./genImageVideo/GenMediaExpandModalLazy";
import { useGenMediaExpandTools } from "./genImageVideo/useGenMediaExpandTools";
import { useGenMediaNb3DenseTool } from "./genImageVideo/useGenMediaNb3DenseTool";
import {
  TextEditPanelLazy,
  MoveObjectPanelLazy,
} from "./genImageVideo/GenMediaTextMovePanelsLazy";
import { useGenMediaTextMoveTools } from "./genImageVideo/useGenMediaTextMoveTools";
import { useGenMediaVideoFrameExtract } from "./genImageVideo/useGenMediaVideoFrameExtract";
import { VideoFrameCapturePanel } from "./VideoFrameCapturePanel";
import { VideoDepthDialogLazy } from "../../features/videoDepth/VideoDepthDialogLazy";
import { ImageDepthProgressLazy } from "../../features/videoDepth/ImageDepthProgressLazy";
import { ImageCutoutLazy } from "../../features/imageCutout/ImageCutoutLazy";
import { JimengCutoutLazy } from "../../features/jimengCutout/JimengCutoutLazy";
import { JimengInterpolationLazy } from "../../features/jimengInterpolation/JimengInterpolationLazy";
import { JimengRecreateLazy } from "../../features/jimengRecreate/JimengRecreateLazy";
import { JimengPromotionLazy } from "../../features/jimengWorkbench/JimengPromotionLazy";
import { samplePromotionTask } from "../../features/jimengWorkbench/jimengPromotion";
import { VideoAspectCropLazy } from "../../features/videoAspectCrop/VideoAspectCropLazy";
import { VideoTrimLazy } from "../../features/videoTrim/VideoTrimLazy";
import { VideoReverseLazy } from "../../features/videoReverse/VideoReverseLazy";
import { VideoExtractAudioLazy } from "../../features/videoExtractAudio/VideoExtractAudioLazy";
import { VideoCompressLazy } from "../../features/videoCompress/VideoCompressLazy";
import { VideoToGifLazy } from "../../features/videoToGif/VideoToGifLazy";
import { resolveGenMediaToolOriginalUrl } from "./genImageVideo/resolveGenMediaToolOriginalUrl";
import type { GenMediaToolId } from "./genImageVideo/genMediaToolTypes";
import { openSmartEditFromNode } from "../../features/smartEdit";
import { useLayerSplit } from "./layerSplit/useLayerSplit";
import { LayerSplitPanel, LayerSplitMarqueeOverlay } from "./layerSplit/LayerSplitPanel";
import { requestCompactGenPromptAutoOpen } from "../../utils/compactGenPromptAutoOpen";
import { DEFAULT_ERASER_SAVE_META } from "./inputImage/inputImageEraserConstants";
import { getCanvasZoomBandOpacity } from "../../utils/canvasZoomBandOpacity";
import { showAppToast } from "../../utils/appToastBridge";
import { TableBatchGenPanel, TableBatchPreview, buildTableBatchSnapshot } from "./genImageVideo/TableBatchGenPanel";import {
  buildTableBatchRows,
  findUpstreamGenerateListTable,
  isTableBatchRowRunnable,
  listTableImageChannels,
  planTableBatchCards,
  selectedTableBatchRows,
  tableChannelPreviewUrl,
} from "../../utils/tableGenerateList";
import { setActiveDropdown as setStoreActiveDropdown } from "../../utils/nodeDropdownStore";
import {
  getIsHistoryOpen,
  subscribeIsHistoryOpen,
} from "../../utils/historyPanelOpenStore";
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export const GenImageVideoNodeInline = memo(
  function GenImageVideoNodeInline({
    node,
    documentSession,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    nodes,
    isDark,
    updateNode,
    deleteNode,
    apiConfigs,
    expandImageConfigs: catalogExpandImageConfigs,
    isModelHiddenInList,
    apiStatus,
    globalApiKey,
    generationTimers,
    getConnectedInputImages,
    getConnectedInputItems,
    getConnectedImageForInput,
    connectingSource,
    connectingTarget,
    connectingInputType,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setConnections,
    connections,
    canvasRef,
    view,
    setMousePos,
    characterLibrary,
    setCharactersOpen,
    klingSubjectLibrary,
    setKlingSubjectsOpen,
    promptLibrary,
    setPromptLibrary,
    promptLibraryCollapsed,
    setPromptLibraryCollapsed,
    promptLibraryEditorOpen,
    setPromptLibraryEditorOpen,
    promptLibraryForm,
    setPromptLibraryForm,
    activeDropdown = null,
    setActiveDropdown = setStoreActiveDropdown,
    generate,
    generateId,
    setNodes, // 【新增】用于创建预览节点
    nodeDirtyVersion = 0,
    setLightboxItem, // 【新增】接收灯箱设置函数
    setLightboxOpen, // 【新增】接收灯箱打开函数
    setPreviewContextMenu, // 【新增】接收预览右键菜单函数
    isCompactUiMode = false,
    onStartCompactRefCanvasPick,
    compactCanvasPickResumeSnap,
    compactRefCanvasPickTargetId = null,
    storyboardCanvasPickTarget = null,
    generationHistory = [],
    isGenerationTimerActive = false,
    materialLibraryTree = null,
    getMaterialLibraryPreviewUrl,
    getMaterialLibraryPreviewForCanvas,
    renderQuality = "high",
    enableGenerationNodeAnimation = true,
    onGenInlineDirectorUiChange,
    onGenPromptPanelUiChange,
    renderVariant,
    fullOverlay: fullOverlayProp,
    latestVideoInfoRef: latestVideoInfoRefProp,
    compactUi: compactUiProp,
    compactWidgetPromptOpen: compactWidgetPromptOpenProp,
    genOverlayUiOpen: genOverlayUiOpenProp = false,
    focusEditActive = false,
    onToggleFocusEdit,
    runExpandImage,
    runEditImage,
    setHistory,
    setCroppingNodeId,
    canvasPortalRef,
    onDownloadSelected,
  }) {
    useUiLanguage();
    const ossThumbZone = useOssThumbZone(node.id);
    const ossThumbFastMode =
      isGlobalOssUploadEnabled() && ossThumbZone !== "off";
    /** 全局 OSS：七牛等优先 DOM <img>（可点击展开提示词）；仅视口外占位时才走画布瓦片层 */
    const mountOssThumbOnCanvas =
      canvasNodePrefersOssDomDisplay(node) ||
      !ossThumbFastMode ||
      !shouldShowOssViewportPlaceholder(ossThumbZone);

    /** 勾选后：连线/参考图先上传用户阿里云 OSS，以公网 URL 调用生成 API（与 Agent 节点 OSS 一致） */
    const [genUseAliyunOss, setGenUseAliyunOss] = useState(() =>
      Boolean(
        (node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss,
      ),
    );
    const [globalOssUploadEnabled, setGlobalOssUploadEnabled] = useState(() =>
      isGlobalOssUploadEnabled(),
    );
    const [ossConfigured, setOssConfigured] = useState(() =>
      isMediaHostingOssConfigured(),
    );
    /** 底栏「运镜」弹层打开：提示词区显示光标，便于插入【运镜】标签 */
    const [inlineMovementPanelOpen, setInlineMovementPanelOpen] =
      useState(false);
    const [mediaHostingProvider, setMediaHostingProvider] =
      useState<MediaHostingProvider>(() => getMediaHostingProvider());
    const nodeSettingsRef = useRef(node.settings);
    useEffect(() => {
      nodeSettingsRef.current = node.settings;
    }, [node.settings]);
    const nodesRef = useRef(nodes);
    const connectionsRef = useRef(connections);
    const tableBatchDispatchingRef = useRef(false);
    const pendingBatchCardsRef = useRef<CanvasNode[]>([]);
    nodesRef.current = nodes;
    connectionsRef.current = connections;
    useEffect(() => {
      setGenUseAliyunOss(
        Boolean(
          (node.settings as Record<string, unknown> | undefined)
            ?.genUseAliyunOss,
        ),
      );
    }, [node.id, node.settings?.genUseAliyunOss]);
    useEffect(() => {
      const sync = () => {
        setGlobalOssUploadEnabled(isGlobalOssUploadEnabled());
        setOssConfigured(isMediaHostingOssConfigured());
        setMediaHostingProvider(getMediaHostingProvider());
      };
      sync();
      window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
      return () =>
        window.removeEventListener(
          MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
          sync,
        );
    }, []);
    useEffect(() => {
      if (ossConfigured || globalOssUploadEnabled) return;
      if (!genUseAliyunOss) return;
      setGenUseAliyunOss(false);
      const latest = {
        ...(nodeSettingsRef.current as Record<string, unknown>),
      };
      if (latest.genUseAliyunOss) {
        updateNode(node.id, {
          settings: { ...latest, genUseAliyunOss: false },
        });
      }
    }, [
      ossConfigured,
      globalOssUploadEnabled,
      genUseAliyunOss,
      node.id,
      updateNode,
    ]);

    // 修复：使用本地状态管理提示词库折叠，避免全局状态导致所有节点同时展开/折叠
    const [localPromptLibraryCollapsed, setLocalPromptLibraryCollapsed] =
      useState(true);
    // 点击生成后立即置位，供 store 更新前使用（计时器已移至 CanvasNodeWrapper 红框位置）

    // 【新增】编辑状态管理
    const [editingPromptId, setEditingPromptId] = useState<string | null>(null);
    /** 本地镜像：CanvasNodeWrapper memo 会拦截 children 更新，增删后先刷本地列表再同步 App */
    const [livePromptLibrary, setLivePromptLibrary] = useState(promptLibrary);
    useEffect(() => {
      setLivePromptLibrary(promptLibrary);
    }, [promptLibrary]);
    const commitPromptLibrary = useCallback(
      (
        action: React.SetStateAction<
          Array<{ id: string; name: string; prompt: string }>
        >,
      ) => {
        setLivePromptLibrary(action);
        setPromptLibrary(action);
      },
      [setPromptLibrary],
    );
    // 【已完全移除】视图模式状态 - 不再需要提示词/预览切换

    // 【新增】大图预览状态
    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
    // 【新增】图片宽高比状态，用于预览模式自适应高度
    const [imageAspectRatio, setImageAspectRatio] = useState<
      number | undefined
    >(undefined);

    // 【已完全移除】生成成功后自动切换到预览视图的逻辑
    // React.useEffect(() => {
    //     if (node.type === 'gen-image') {
    //         const generatedImages = (node.settings?.generatedImages || []) as Array<{id: string; thumbUrl: string; fullUrl: string; createdAt: number}>;
    //         if (generatedImages.length > 0 && !node.isGenerating) {
    //             setViewMode('preview');
    //         }
    //     }
    // }, [node.settings?.generatedImages, node.isGenerating, node.type]);

    // 【已禁用】预览模式下自适应节点高度 - 会导致边框跳动遮挡UI
    // React.useEffect(() => {
    //     if (viewMode === 'preview' && imageAspectRatio && node.type === 'gen-image' && !node.isGenerating) {
    //         const timer = setTimeout(() => {
    //             const idealHeight = node.width / (1 / imageAspectRatio) + 12;
    //             if (Math.abs(node.height - idealHeight) > 50) {
    //                 updateNode(node.id, { height: idealHeight });
    //             }
    //         }, 300);
    //         return () => clearTimeout(timer);
    //     }
    // }, [viewMode, imageAspectRatio, node.width, node.height, node.id, node.type, node.isGenerating, updateNode]);

    // 【已禁用】切换回提示词模式时恢复默认高度 - 不再需要
    // React.useEffect(() => {
    //     if (viewMode === 'prompt' && node.type === 'gen-image') {
    //         const minPromptHeight = 400;
    //         if (node.height < minPromptHeight) {
    //             updateNode(node.id, { height: minPromptHeight });
    //         }
    //     }
    // }, [viewMode, node.height, node.id, node.type, updateNode]);

    // 监听角度配置更新事件，强制重新渲染
    const [angleUpdateTrigger, setAngleUpdateTrigger] = useState(0);
    /** 上游重打光应用/关闭时刷新缩略条灯光芯片 */
    const [lightingUpdateTrigger, setLightingUpdateTrigger] = useState(0);

    useEffect(() => {
      const handleAngleUpdate = (e: CustomEvent<{ nodeId: string }>) => {
        // 添加保护性检查，确保 connections 存在
        if (!connections) return;

        // 检查是否连接到当前节点
        const incomingConnections = connections.filter(
          (c) => c.to === node.id && c.from === e.detail.nodeId,
        );
        if (incomingConnections.length > 0) {
          // 触发重新渲染
          setAngleUpdateTrigger((prev) => prev + 1);
        }
      };

      window.addEventListener(
        "multiAngleUpdated",
        handleAngleUpdate as EventListener,
      );
      return () => {
        window.removeEventListener(
          "multiAngleUpdated",
          handleAngleUpdate as EventListener,
        );
      };
    }, [connections, node.id]);

    useEffect(() => {
      const handleLightingUpdate = (
        e: CustomEvent<{ nodeId?: string; dismissed?: boolean }>,
      ) => {
        if (!connections) return;
        const sourceId = String(e.detail?.nodeId || "").trim();
        if (!sourceId) return;
        const linked = connections.some(
          (c) =>
            c.to === node.id &&
            c.from === sourceId &&
            (!c.inputType || c.inputType === "default"),
        );
        if (!linked && sourceId !== node.id) return;
        setLightingUpdateTrigger((prev) => prev + 1);
        if (e.detail?.dismissed) setShowLightingPreview(false);
      };
      window.addEventListener(
        "inputImageLightingUpdated",
        handleLightingUpdate as EventListener,
      );
      return () => {
        window.removeEventListener(
          "inputImageLightingUpdated",
          handleLightingUpdate as EventListener,
        );
      };
    }, [connections, node.id]);

    // 本节点自身 multiAngle 变更时也刷新缩略条 / 提示词摘要
    useEffect(() => {
      const handleSelfAngleUpdate = (e: CustomEvent<{ nodeId: string }>) => {
        if (e.detail?.nodeId === node.id) {
          setAngleUpdateTrigger((prev) => prev + 1);
        }
      };
      window.addEventListener(
        "multiAngleUpdated",
        handleSelfAngleUpdate as EventListener,
      );
      return () => {
        window.removeEventListener(
          "multiAngleUpdated",
          handleSelfAngleUpdate as EventListener,
        );
      };
    }, [node.id]);

    // 【新增】自动连接预览节点函数 - 返回预览节点ID（如果创建了）
    // 支持 gen-image 和 gen-video 节点类型
    const autoConnectPreviewNode = useCallback((): string | null => {
      // 只对 gen-image 和 gen-video 类型节点生效
      if (node.type !== "gen-image" && node.type !== "gen-video") return null;

      // 【修复】该函数在 queueMicrotask + 多次 yieldToMain 之后才被调用，
      // 闭包捕获的 connections/nodes 可能已过期。这里从 ref 现取最新快照，
      // 避免重复创建预览节点或漏判已有预览连接。
      const latestNodes = nodesRef.current;
      const latestConnections = connectionsRef.current;

      // 【关键修复】检查当前节点是否已经连接到预览节点
      // 必须确保找到的预览节点确实是连接到当前节点的，而不是其他节点的
      const outgoingConnections = latestConnections.filter((c) => c.from === node.id);

      const previewIds = outgoingConnections
        .map((c) => {
          const targetNode = latestNodes.find((n) => n.id === c.to);
          return targetNode?.type === "preview" ? targetNode.id : null;
        })
        .filter((id): id is string => id !== null);

      // 如果已经有预览连接：优先使用 settings 里仍有效的 selectedPreviewId（与预览节点进度动画、目标窗口一致），否则用最后一条连线
      if (previewIds.length > 0) {
        const fromSettings = (
          node.settings as Record<string, unknown> | undefined
        )?.selectedPreviewId as string | undefined;
        const selectedPreviewId =
          fromSettings && previewIds.includes(fromSettings)
            ? fromSettings
            : previewIds[previewIds.length - 1];
        return selectedPreviewId;
      }

      // 创建新的预览节点 - 使用 createNode 函数支持自动编号
      const previewNodeId = generateId();

      // 【关键修复】先创建节点，再创建连接，确保连接在 generate 中可用
      // 【新增】预览节点名称与源节点名称同步
      const sourceNodeName =
        node.nodeName || (node.type === "gen-video" ? "生成视频" : "生成图片");
      const newPreviewNode = createNode(
        previewNodeId,
        "preview",
        node.x + node.width + 80, // 在当前节点右侧 80px
        node.y, // 垂直对齐
        sourceNodeName, // 【新增】使用源节点的名称
        undefined, // 默认设置
        latestNodes, // 传递最新节点用于自动编号
      );

      // 设置预览节点的尺寸
      newPreviewNode.width = 400;
      newPreviewNode.height = 400;

      console.log(
        "[autoConnectPreviewNode] 创建新预览节点:",
        previewNodeId,
        "位置:",
        newPreviewNode.x,
        newPreviewNode.y,
      );

      const newConnection = {
        id: generateId(),
        from: node.id,
        to: previewNodeId,
        fromPort: "output",
        toPort: "input",
      };
      console.log("[autoConnectPreviewNode] 创建连接:", newConnection);

      // 单次批量提交，避免文生图首送时连续 3 次 setState 卡住拖画布
      unstable_batchedUpdates(() => {
        setNodes((prev) => [...prev, newPreviewNode]);
        setConnections((prev) => [...prev, newConnection]);
        updateNode(node.id, {
          settings: {
            ...(node.settings || {}),
            selectedPreviewId: previewNodeId,
          },
        });
      });

      // 返回新创建的预览节点ID
      return previewNodeId;
    }, [
      node,
      generateId,
      setNodes,
      setConnections,
      updateNode,
    ]);

    const currentModel = normalizeJimengCliVideoModelId(
      (node.settings?.model as string) ||
        (node.type === "gen-image" ? "qwen-image-edit" : "sora-2"),
    );
    // 【MJ Video】区分 MJ 图片模型和 MJ 视频模型
    const isMjVideo = isMjVideoModel(currentModel);
    // MJ 图片模型（排除 MJ 视频模型）
    const isMidjourney = !isMjVideo && isMidjourneyImageModel(currentModel);
    const isWan26 = isWan26Model(currentModel);
    const isKlingO1 = isKlingO1Model(currentModel);
    const isKlingOmni = isKlingOmniVideoModel(currentModel);
    const isKlingV3Omni = isKlingV3OmniModel(currentModel);
    const isKlingV25Fal = currentModel === KLING_V25_TURBO_FAL_MODEL_ID;
    const isKlingV26Fal = currentModel === KLING_V26_FAL_MODEL_ID;
    const isKlingV3Fal = currentModel === KLING_V3_FAL_MODEL_ID;

    /** 内嵌预览模式：Router 分 chunk 时由 renderVariant 锁定；否则读 node.settings */
    const resolvedRenderVariant = resolveGenImageVideoRenderVariant(
      node,
      renderVariant,
    );
    const isCompactImageWidget = resolvedRenderVariant === "compact";

    const compactUi = compactUiProp ?? createGenCompactUiStub();
    const {
      compactWidgetPromptOpen: compactWidgetPromptOpenFromUi,
      compactWidgetPromptOpenRef,
      compactPromptAutoFocusSeq,
      isCompactFloatingPromptPanel,
      suppressCompactPromptOnPreviewClick,
      compactWidgetRootRef,
      compactGenPreviewRef,
      compactGenPreviewAnchorRef,
      compactGenStackRef,
      computeCompactStackAlignRef,
      compactGenAlignSettleUntilRef,
      openCompactWidgetPromptPanel,
      closeCompactWidgetPromptPanel,
      restoreGenNodeCanvasSelection,
      handleCompactPreviewPointerDown,
    } = compactUi;
    const compactWidgetPromptOpen =
      compactWidgetPromptOpenProp ?? compactWidgetPromptOpenFromUi;
    /**
     * 紧凑提示词正文错帧门控：
     * 仅在挂有较多上游参考素材（> 2 项，例如视频节点连了十几张图）时让出一帧，避免同帧解码打顿；
     * 空节点或少量参考图同步就绪，消除多余一帧空等与整棵 7700+ 行组件二次重渲染。
     */
    const shouldDeferCompactPromptBody =
      isCompactImageWidget &&
      (() => {
        let incomingCount = 0;
        for (let i = 0; i < connections.length; i += 1) {
          if (connections[i].to === node.id) {
            incomingCount += 1;
            if (incomingCount > 2) return true;
          }
        }
        const settingsRefCount = Array.isArray(node.settings?.referenceImages)
          ? node.settings.referenceImages.length
          : 0;
        return incomingCount + settingsRefCount > 2;
      })();
    const [compactPromptBodyReady, setCompactPromptBodyReady] = useState(
      () => !shouldDeferCompactPromptBody,
    );
    useEffect(() => {
      if (!isCompactImageWidget || !compactWidgetPromptOpen) {
        setCompactPromptBodyReady(!shouldDeferCompactPromptBody);
        return;
      }
      if (!shouldDeferCompactPromptBody) {
        setCompactPromptBodyReady(true);
        return;
      }
      let cancelled = false;
      void yieldToMain().then(() => {
        if (!cancelled) setCompactPromptBodyReady(true);
      });
      return () => {
        cancelled = true;
      };
    }, [isCompactImageWidget, compactWidgetPromptOpen, shouldDeferCompactPromptBody]);

    const handleToggleFocusEdit = useCallback(() => {
      if (!focusEditActive) closeCompactWidgetPromptPanel();
      onToggleFocusEdit?.();
    }, [focusEditActive, onToggleFocusEdit, closeCompactWidgetPromptPanel]);

    const fullOverlay = fullOverlayProp ?? createGenFullOverlayStub();
    const {
      wan26AudioError,
      setWan26AudioError,
      wan26AudioFileInputRef,
      showAudioSegmentSelector,
      pendingAudioFile,
      showVideoSegmentSelector,
      pendingVideoFile,
      wan26AudioSegment,
      klingVideoSegment,
      showKlingSubjectSelector,
      setShowKlingSubjectSelector,
      showKlingImageUploadPanel,
      setShowKlingImageUploadPanel,
      klingVideoFileInputRef,
      setShowAudioSegmentSelector,
      setPendingAudioFile,
      setWan26AudioSegment,
      setShowVideoSegmentSelector,
      setPendingVideoFile,
      setKlingVideoSegment,
      handleAudioSegmentConfirm,
      handleVideoSegmentConfirm,
    } = fullOverlay;

    // Jimeng Seedance 2.0/2.0-fast 多素材（图片/视频/音频），用于 @1 @2 引用
    const seedanceMaterialInputRef = useRef<HTMLInputElement>(null);
    const seedanceReplaceIndexRef = useRef<number | null>(null);
    const [seedanceReplaceMenu, setSeedanceReplaceMenu] = useState<{
      x: number;
      y: number;
      index: number;
    } | null>(null);

    // Kling Omni 模型切换断连：仅完整模式挂载（紧凑 chunk 不加载此 effect）
    const isFullRenderVariant = resolvedRenderVariant === "full";

    const internalLatestVideoInfoRef = useRef<GenFullOverlayLatestVideoInfo>(
      {},
    );
    const latestVideoInfoRef =
      latestVideoInfoRefProp ?? internalLatestVideoInfoRef;

    // 当选择 Kling 3.0 时，若节点宽度过窄则自动加宽（仅非内嵌紧凑：紧凑模式保持正方形预览不变）
    const KLING_V3_MIN_WIDTH = 440;
    useEffect(() => {
      if (isCompactImageWidget) return;
      if (node.type !== "gen-video") return;
      if (!isKlingV3Model(currentModel)) return;
      const w = node.width ?? 320;
      if (w >= KLING_V3_MIN_WIDTH) return;
      updateNode(node.id, { width: KLING_V3_MIN_WIDTH });
    }, [
      isCompactImageWidget,
      node.type,
      node.id,
      node.width,
      currentModel,
      updateNode,
    ]);

    const {
      allModels, availableModels, modelDropdownOptionKeys, modelDropdownMenuWidth, currentModelConfig,
      isModelOptionSelected, isModelDropdownOpen, modelDropdownButtonRef,
      durationDropdownButtonRef, ratioDropdownButtonRef, getModelStatusColor,
      selectedChannel, onSelectChannel,
    } = useGenModelMenu({
      node, apiConfigs, apiStatus, globalApiKey, currentModel, activeDropdown, setActiveDropdown,
    });

    // 参考图条：连线 + settings.referenceImages（本地桥接 connect_nodes syncReference 只写 settings 时也要显示）
    const { connectedImages, connectedImageItems } = useGenConnectedReferences({
      node, currentModel, getConnectedInputImages, getConnectedInputItems, connections, nodeDirtyVersion,
    });

    const getAssetIdForConnectedImage = useCallback(
      (_index: number, rawUrl: string) => {
        const key = String(rawUrl || "").trim();
        return connectedImageItems.find(
          (i) => String(i.url || "").trim() === key,
        )?.assetId;
      },
      [connectedImageItems],
    );

    /**
     * 【性能门控】参考条仅在「完整节点」或「紧凑节点提示词面板打开」时可见。
     * 隐藏时跳过连线引用图解析 / 远程→本地缩略图 / 视频抽帧，避免未选中节点也跑完整媒体链路。
     * 生成流程不依赖这些解析结果（generate 时从 connections 现取），门控只影响参考条显示，可安全切换。
     */
    const shouldResolveReferenceStripMedia =
      !isCompactImageWidget ||
      (compactWidgetPromptOpen && compactPromptBodyReady);

    /** 有 assetId 的连线引用图：优先 assetStore，解析完成前不把远程 URL 塞给 img（避免 VPN 下 ERR_CONNECTION_CLOSED） */
    const [localConnectedImageUrls, setLocalConnectedImageUrls] = useState<
      Map<string, string>
    >(() => new Map());
    const [resolvingConnectedLocalKeys, setResolvingConnectedLocalKeys] =
      useState<Set<string>>(() => new Set());
    const localConnectedImageUrlsRef = useRef<Map<string, string>>(new Map());

    useEffect(() => {
      localConnectedImageUrlsRef.current = localConnectedImageUrls;
    }, [localConnectedImageUrls]);

    useEffect(() => {
      if (!shouldResolveReferenceStripMedia) return;
      let cancelled = false;
      const activeUrls = new Set(connectedImages);

      const pruneResolvingKeys = (keys: string[]) => {
        if (keys.length === 0) return;
        setResolvingConnectedLocalKeys((prev) => {
          const n = new Set(prev);
          keys.forEach((k) => n.delete(k));
          return n.size === prev.size ? prev : n;
        });
      };

      const syncCachesToActiveUrls = () => {
        setLocalConnectedImageUrls((prev) => {
          const n = new Map<string, string>();
          for (const [k, v] of prev) {
            if (activeUrls.has(k)) n.set(k, v);
          }
          return n.size === prev.size ? prev : n;
        });
        setResolvingConnectedLocalKeys((prev) => {
          const n = new Set<string>();
          for (const k of prev) {
            if (activeUrls.has(k)) n.add(k);
          }
          return n.size === prev.size ? prev : n;
        });
      };

      const run = async () => {
        const tasks: { rawUrl: string; assetId: string }[] = [];
        connectedImages.forEach((rawUrl, idx) => {
          if (canDisplayConnectedRefImmediately(rawUrl)) return;
          const aid = resolveConnectedRefAssetId(
            rawUrl,
            getAssetIdForConnectedImage(idx, rawUrl),
          );
          if (!shouldPreferLocalConnectedAsset(rawUrl, aid)) return;
          if (!aid && !contentStore.isContentRef(rawUrl)) return;
          if (localConnectedImageUrlsRef.current.has(rawUrl)) return;
          tasks.push({ rawUrl, assetId: aid || "" });
        });

        if (!cancelled) {
          syncCachesToActiveUrls();
          if (tasks.length > 0) {
            setResolvingConnectedLocalKeys((prev) => {
              const n = new Set(prev);
              for (const t of tasks) n.add(t.rawUrl);
              return n;
            });
          }
        }

        if (tasks.length === 0) return;

        const CONCURRENCY = 4;
        for (let i = 0; i < tasks.length; i += CONCURRENCY) {
          if (cancelled) break;
          const batch = tasks.slice(i, i + CONCURRENCY);
          await Promise.all(
            batch.map(async ({ rawUrl, assetId }) => {
              if (cancelled) return;
              try {
                const u = await resolveConnectedReferenceLocalUrl(
                  rawUrl,
                  assetId || undefined,
                );
                if (cancelled || !u) return;
                setLocalConnectedImageUrls((prev) => {
                  const n = new Map(prev);
                  n.set(rawUrl, u);
                  return n;
                });
              } catch {
                /* ignore */
              } finally {
                if (!cancelled) {
                  pruneResolvingKeys([rawUrl]);
                }
              }
            }),
          );
        }
      };
      void run();
      return () => {
        cancelled = true;
      };
    }, [connectedImages, getAssetIdForConnectedImage, shouldResolveReferenceStripMedia]);

    // 【缩略图加速】远程 URL -> 本地缓存（blob/local）URL 映射，缩略图优先秒显本地资源
    const [resolvedThumbUrls, setResolvedThumbUrls] = useState<
      Map<string, string>
    >(() => new Map());
    const resolvedThumbUrlsRef = useRef<Map<string, string>>(new Map());
    const resolvingThumbUrlsRef = useRef<Set<string>>(new Set());
    const thumbBlobUrlsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
      resolvedThumbUrlsRef.current = resolvedThumbUrls;
    }, [resolvedThumbUrls]);

    useEffect(() => {
      if (!shouldResolveReferenceStripMedia) return;
      let cancelled = false;
      const activeRemoteUrls = new Set(connectedImages);

      // 上游节点每次 API 回图都会换 URL。旧实现只在本组件卸载时统一 revoke，
      // 长时间不重开画布会把历次结果对应的 Blob 和映射全部留在内存里。
      setResolvedThumbUrls((prev) =>
        pruneReferenceObjectUrlMap(
          prev,
          activeRemoteUrls,
          thumbBlobUrlsRef.current,
        ),
      );

      const resolveConnectedThumbUrls = async () => {
        const nextEntries: Array<[string, string]> = [];

        for (let idx = 0; idx < connectedImages.length; idx++) {
          const remoteUrl = connectedImages[idx];
          if (!/^https?:\/\//i.test(remoteUrl)) continue;
          const aid = resolveConnectedRefAssetId(
            remoteUrl,
            getAssetIdForConnectedImage(idx, remoteUrl),
          );
          if (shouldPreferLocalConnectedAsset(remoteUrl, aid)) continue;

          if (cancelled) break;
          if (resolvedThumbUrlsRef.current.has(remoteUrl)) continue;
          if (resolvingThumbUrlsRef.current.has(remoteUrl)) continue;

          resolvingThumbUrlsRef.current.add(remoteUrl);
          try {
            await assetStore.init();
            const blob = await assetStore.getAssetBlobByRemoteUrl(remoteUrl);
            if (!blob || cancelled || !activeRemoteUrls.has(remoteUrl))
              continue;
            const localUrl = URL.createObjectURL(blob);
            thumbBlobUrlsRef.current.add(localUrl);
            if (cancelled || !activeRemoteUrls.has(remoteUrl)) {
              releaseStaleReferenceObjectUrl(
                localUrl,
                thumbBlobUrlsRef.current,
              );
              continue;
            }
            nextEntries.push([remoteUrl, localUrl]);
          } catch {
            // ignore
          } finally {
            resolvingThumbUrlsRef.current.delete(remoteUrl);
          }
        }

        if (cancelled) {
          for (const [, localUrl] of nextEntries) {
            releaseStaleReferenceObjectUrl(localUrl, thumbBlobUrlsRef.current);
          }
          return;
        }
        if (nextEntries.length === 0) return;
        setResolvedThumbUrls((prev) => {
          const next = new Map(prev);
          nextEntries.forEach(([remoteUrl, localUrl]) => {
            if (activeRemoteUrls.has(remoteUrl)) {
              next.set(remoteUrl, localUrl);
            } else
              releaseStaleReferenceObjectUrl(
                localUrl,
                thumbBlobUrlsRef.current,
              );
          });
          return next;
        });
      };

      void resolveConnectedThumbUrls();

      return () => {
        cancelled = true;
      };
      // 注意：不要把 resolvedThumbUrls 放进依赖，避免 state 更新导致 effect 反复触发
    }, [connectedImages, getAssetIdForConnectedImage, shouldResolveReferenceStripMedia]);

    useEffect(() => {
      return () => {
        thumbBlobUrlsRef.current.forEach((url) => {
          try {
            URL.revokeObjectURL(url);
          } catch {
            /* ignore */
          }
        });
        thumbBlobUrlsRef.current.clear();
        resolvingThumbUrlsRef.current.clear();
      };
    }, []);

    /** 顶部参考条：每条解析后的实际 src（本地缓存 / 远程 blob / 原 URL），供 JSX 与超大图二次缩图共用 */
    const connectedReferenceStripSources = useMemo(() => {
      const srcMap = buildReferenceImageSourceMap(
        connections || [],
        nodes || [],
        node.id,
      );
      return connectedImages.map((imgSrc, idx) => {
        // Agent/MCP 直送参考（无画布连线）：按 referenceImages 下标回查绑定的源节点，缩略图才能走源节点主图
        const agentBindings = node.settings?._agentReferenceBindings as Array<{ nodeId?: string }> | undefined;
        const agentRefIndex = Array.isArray(agentBindings)
          ? ((node.settings?.referenceImages as string[] | undefined) || []).indexOf(imgSrc)
          : -1;
        const sourceNodeId = resolveReferenceImageSourceNodeId(imgSrc, {
          scopeNodeId: node.id,
          connections: connections || [],
          nodes: nodes || [],
          imageSourceMap: srcMap,
        }) || (agentRefIndex >= 0 ? agentBindings?.[agentRefIndex]?.nodeId || null : null);
        const sourceNode = sourceNodeId
          ? nodes.find((n) => n.id === sourceNodeId)
          : undefined;
        const refAssetId = resolveConnectedRefAssetId(
          imgSrc,
          getAssetIdForConnectedImage(idx, imgSrc) ||
            (sourceNode
              ? resolveCanvasNodeThumbAssetId(sourceNode) || undefined
              : undefined),
        );
        const preferLocalRef = shouldPreferLocalConnectedAsset(
          imgSrc,
          refAssetId,
        );
        const localPreferredUrl = localConnectedImageUrls.get(imgSrc);
        const bakedThumbnails = node.settings?.referenceImageThumbnails as Record<string, string> | undefined;
        const bakedReferences = node.settings?.referenceImages as string[] | undefined;
        // 批量任务没有素材连线，展示使用发送时保存的封面；旧单图任务沿用已有封面字段。
        const bakedThumb = bakedThumbnails?.[imgSrc] || (
          node.settings?._tableBatchSourceId && bakedReferences?.length === 1 && bakedReferences[0] === imgSrc
            ? String(node.settings?._batchReferenceThumb || '')
            : ''
        );
        const syncDisplay = bakedThumb || resolveReferenceStripSyncDisplayUrl(
          imgSrc,
          sourceNode,
        );
        const canShowImmediately = canDisplayConnectedRefImmediately(imgSrc);
        const isResolvingLocalRef =
          preferLocalRef &&
          !canShowImmediately &&
          !localPreferredUrl &&
          !syncDisplay &&
          resolvingConnectedLocalKeys.has(imgSrc);
        const referenceThumbSrc = pickConnectedReferenceThumbDisplayUrl({
              syncDisplay,
              localPreferredUrl,
              resolvedThumbUrl: resolvedThumbUrls.get(imgSrc),
              rawUrl: imgSrc,
              preferLocalRef,
            });
        const declaredType = resolveConnectedReferenceDeclaredType(
          imgSrc,
          idx,
          connectedImageItems,
        );
        const mediaType =
          declaredType ??
          inferReferenceStripMediaType(imgSrc, declaredType, sourceNode);
        return {
          imgSrc,
          refAssetId,
          referenceThumbSrc,
          isResolvingLocalRef,
          mediaType,
          sourceNode,
        };
      });
    }, [
      connectedImages,
      getAssetIdForConnectedImage,
      localConnectedImageUrls,
      resolvingConnectedLocalKeys,
      resolvedThumbUrls,
      node.id,
      connections,
      nodes,
      getConnectedInputImages,
      connectedImageItems,
      node.settings?.referenceImageThumbnails,
      node.settings?.referenceImages,
      node.settings?._batchReferenceThumb,
      node.settings?._tableBatchSourceId,
    ]);

    /** 本地 blob / 超长 data:image：再压一层小图给条上显示，避免 8K+ 整图解码（与文本节点视觉反推条一致） */
    const [genReferenceStripThumbs, setGenReferenceStripThumbs] = useState<
      Record<string, string>
    >({});
    const genStripThumbInflightRef = useRef<Set<string>>(new Set());
    const genStripThumbReadyRef = useRef<Set<string>>(new Set());
    const genStripActiveKeysRef = useRef<Set<string>>(new Set());
    useEffect(() => {
      if (!shouldResolveReferenceStripMedia) return;
      const activeKeys = new Set<string>();
      for (const row of connectedReferenceStripSources) {
        if (row.referenceThumbSrc) activeKeys.add(row.referenceThumbSrc);
        if (row.imgSrc) activeKeys.add(row.imgSrc);
      }
      genStripActiveKeysRef.current = activeKeys;

      // 只保留当前连线仍会使用的小图。API 回传会持续产生新 URL，
      // 若不裁剪，Data URL、ready/inflight Set 会一直活到刷新画布。
      setGenReferenceStripThumbs((prev) =>
        pruneReferenceThumbRecord(prev, activeKeys),
      );
      pruneReferenceKeySet(genStripThumbReadyRef.current, activeKeys);
      pruneReferenceKeySet(genStripThumbInflightRef.current, activeKeys);

      for (const row of connectedReferenceStripSources) {
        const u = row.referenceThumbSrc;
        if (!u || row.isResolvingLocalRef || row.mediaType === "audio")
          continue;
        if (genStripThumbReadyRef.current.has(u)) continue;
        if (genStripThumbInflightRef.current.has(u)) continue;

        if (row.mediaType === "video") {
          const poster =
            resolveReferenceStripVideoPosterUrl(
              row.imgSrc,
              u,
              row.sourceNode,
            ) ||
            (row.sourceNode &&
            isReferenceStripPosterImage(
              getCanvasNodeThumbSyncUrl(row.sourceNode),
              "video",
            )
              ? getCanvasNodeThumbSyncUrl(row.sourceNode)
              : "");
          if (poster) {
            genStripThumbReadyRef.current.add(u);
            setGenReferenceStripThumbs((prev) => {
              if (prev[u] && prev[row.imgSrc]) return prev;
              return {
                ...prev,
                [u]: prev[u] || poster,
                [row.imgSrc]: prev[row.imgSrc] || poster,
              };
            });
            continue;
          }

          const playUrl = resolveReferenceStripVideoPlayUrl(
            row.imgSrc,
            u,
            row.sourceNode,
          );
          if (!playUrl) continue;
          genStripThumbInflightRef.current.add(u);
          const src = u;
          createReferenceVideoFrameThumb(playUrl)
            .then((small) => {
              genStripThumbInflightRef.current.delete(src);
              if (!genStripActiveKeysRef.current.has(src)) return;
              genStripThumbReadyRef.current.add(src);
              setGenReferenceStripThumbs((prev) => {
                const keepAlias = genStripActiveKeysRef.current.has(row.imgSrc);
                if (prev[src] && (!keepAlias || prev[row.imgSrc])) return prev;
                return {
                  ...prev,
                  [src]: prev[src] || small,
                  ...(keepAlias
                    ? { [row.imgSrc]: prev[row.imgSrc] || small }
                    : {}),
                };
              });
            })
            .catch(() => {
              genStripThumbInflightRef.current.delete(src);
            });
          continue;
        }

        const isLikelyBlobOrHugeData =
          u.startsWith("blob:") ||
          (u.startsWith("data:image") && u.length > 100_000);
        if (!isLikelyBlobOrHugeData) continue;
        genStripThumbInflightRef.current.add(u);
        const src = u;
        createThumbnailForAi(src, 256)
          .then(({ url: small }) => {
            genStripThumbInflightRef.current.delete(src);
            if (!genStripActiveKeysRef.current.has(src)) return;
            genStripThumbReadyRef.current.add(src);
            setGenReferenceStripThumbs((prev) =>
              prev[src] ? prev : { ...prev, [src]: small },
            );
          })
          .catch(() => {
            genStripThumbInflightRef.current.delete(src);
          });
      }
      return () => {
        genStripActiveKeysRef.current = new Set();
      };
    }, [connectedReferenceStripSources, shouldResolveReferenceStripMedia]);

    const isSeedanceLikeMaterialsModel = useMemo(() => {
      return (
        isJimengSeedanceModel(currentModel) ||
        isSeedance20FalModel(currentModel) ||
        isSeedance20MiniFalModel(currentModel) ||
        isSeedance20FastFalModel(currentModel) ||
        isSeedance25FlashFalModel(currentModel) ||
        isSeedance25FalModel(currentModel) ||
        isSeedance26FalModel(currentModel) ||
        isSeedance26SoonModel(currentModel)
      );
    }, [currentModel]);

    // Jimeng Seedance 2.0/2.0 Fast：从连线得到的素材列表（用于同步到添加素材）
    const connectedItemsForSeedance = useMemo((): SeedanceMaterialItem[] => {
      if (node.type !== "gen-video" || !isSeedanceLikeMaterialsModel || !connections || !nodes) return [];
      return collectSeedanceConnectedMaterials(node.id, nodes, connections);
    }, [
      node.id,
      node.type,
      currentModel,
      connections,
      nodes,
      nodeDirtyVersion,
    ]);

    // Jimeng Seedance 2.0/2.0 Fast：将连线素材同步到添加素材列表
    useEffect(() => {
      if (node.type !== "gen-video" || !isSeedanceLikeMaterialsModel) return;
      const dismissedList = (
        (node.settings?.seedanceDismissedMaterialIds as string[] | undefined) ||
        []
      ).filter(Boolean);
      const existing =
        (node.settings?.seedanceMaterials as
          SeedanceMaterialItem[] | undefined) || [];
      // 保留拖拽序；删除连线后 idx 漂移时按 fromId 回匹配，避免剩余项被整段 append 到末尾
      const next = mergeSeedanceMaterialsWithConnections(
        existing,
        connectedItemsForSeedance,
        dismissedList,
      );
      const connectedIds = new Set(connectedItemsForSeedance.map((m) => m.id));
      // 亦按 fromId 认领仍有效的 dismissed（idx 漂移后旧 id 对不上）
      const connectedFromIds = new Set(
        connectedItemsForSeedance
          .map((m) => parseSeedanceConnMaterialId(m.id)?.fromId)
          .filter(Boolean) as string[],
      );
      if (
        JSON.stringify(next.map((m) => m.id)) !==
          JSON.stringify(existing.map((m) => m.id)) ||
        JSON.stringify(next.map((m) => m.type)) !==
          JSON.stringify(existing.map((m) => m.type)) ||
        JSON.stringify(next.map((m) => m.url)) !==
          JSON.stringify(existing.map((m) => m.url)) ||
        JSON.stringify(next.map((m) => m.assetUrl || "")) !==
          JSON.stringify(existing.map((m) => m.assetUrl || "")) ||
        JSON.stringify(next.map((m) => m._cacheAssetId || "")) !==
          JSON.stringify(existing.map((m) => m._cacheAssetId || ""))
      ) {
        updateNode(node.id, {
          settings: { ...node.settings, seedanceMaterials: next },
        });
      }
      // 连线已断开时清理 dismissed；fromId 仍在线则保留（防止漂移后误复活）
      if (dismissedList.length > 0) {
        const validDismissed = dismissedList.filter((id) => {
          if (connectedIds.has(id)) return true;
          const fromId = parseSeedanceConnMaterialId(id)?.fromId;
          return Boolean(fromId && connectedFromIds.has(fromId));
        });
        if (validDismissed.length !== dismissedList.length) {
          updateNode(node.id, {
            settings: {
              ...node.settings,
              seedanceDismissedMaterialIds: validDismissed,
            },
          });
        }
      }
    }, [
      node.type,
      node.id,
      node.settings,
      currentModel,
      connectedItemsForSeedance,
      updateNode,
      isSeedanceLikeMaterialsModel,
    ]);

    // 【修复打包后 Jimeng Seedance 素材缩略图裂开】小图/大图都可能为 content_ref，需解析后用于 img src；useOriginal 直读 contentStore 更稳
    const seedanceMaterialUrls = useMemo(() => {
      if (node.type !== "gen-video" || !isSeedanceLikeMaterialsModel) return [];
      const mats =
        (node.settings?.seedanceMaterials as
          SeedanceMaterialItem[] | undefined) || [];
      return mats.map((m) =>
        resolveSeedanceMaterialStripDisplayUrl(m, node.id, connections, nodes),
      );
    }, [
      node.type,
      node.id,
      node.settings?.seedanceMaterials,
      currentModel,
      isSeedanceLikeMaterialsModel,
      connections,
      nodes,
    ]);
    const resolvedSeedanceUrls = useLazyContents(seedanceMaterialUrls, {
      useOriginal: true,
      allowDirectOssUrl: true,
      preferConstantDisplay: true,
    });
    const resolvedSeedanceByMaterialId = useMemo(() => {
      if (node.type !== "gen-video" || !isSeedanceLikeMaterialsModel)
        return new Map<string, (typeof resolvedSeedanceUrls)[number]>();
      const mats =
        (node.settings?.seedanceMaterials as
          SeedanceMaterialItem[] | undefined) || [];
      const map = new Map<string, (typeof resolvedSeedanceUrls)[number]>();
      mats.forEach((m, idx) => {
        map.set(m.id, resolvedSeedanceUrls[idx]);
      });
      return map;
    }, [
      node.type,
      isSeedanceLikeMaterialsModel,
      node.settings?.seedanceMaterials,
      resolvedSeedanceUrls,
    ]);

    // 通用 @ 引用素材列表：
    // - Jimeng Seedance 视频：使用 seedanceMaterials（图片/视频/音频）
    // 【注意】绘画节点已不再使用 @ 弹窗，这里只为 Seedance 视频返回数据
    const atReferenceMaterials: SeedanceMaterialItem[] | undefined =
      useMemo(() => {
        if (node.type === "gen-video" && isSeedanceLikeMaterialsModel) {
          return (
            (node.settings?.seedanceMaterials as
              SeedanceMaterialItem[] | undefined) || []
          );
        }
        return undefined;
      }, [
        node.type,
        currentModel,
        node.settings?.seedanceMaterials,
        isSeedanceLikeMaterialsModel,
      ]);

    const tableBatchRefRows = useMemo(() => {
      if (node.type !== "gen-image") return [];
      const table = findUpstreamGenerateListTable(node.id, nodes, connections || []);
      if (!table) return [];
      const seen = new Set<string>();
      const rows: Array<{
        imgSrc: string;
        referenceThumbSrc: string;
        refAssetId?: string;
        isResolvingLocalRef: boolean;
        mediaType: "image";
        sourceNode: CanvasNode | undefined;
        seedanceMaterial?: undefined;
      }> = [];
      for (const channel of listTableImageChannels(table.id, nodes, connections || [])) {
        for (const id of channel.nodeIds) {
          if (seen.has(id)) continue;
          seen.add(id);
          const sourceNode = nodes.find((item) => item.id === id);
          const thumb = tableChannelPreviewUrl(sourceNode);
          if (!thumb) continue;
          rows.push({
            imgSrc: thumb,
            referenceThumbSrc: thumb,
            isResolvingLocalRef: false,
            mediaType: "image",
            sourceNode,
            seedanceMaterial: undefined,
          });
        }
      }
      return rows;
    }, [node.type, node.id, nodes, connections]);

    /** 顶部参考条数据源：Seedance 用 seedanceMaterials，其余用连线参考图；有效首尾帧模式不另显缩略条 */
    const activeReferenceStripRows = useMemo(() => {
      if (isGenVideoFramesMode(node) && !node.settings?.metasoMixedReferences) {
        return [];
      }
      if (node.type === "gen-video" && isSeedanceLikeMaterialsModel) {
        const mats =
          (node.settings?.seedanceMaterials as
            SeedanceMaterialItem[] | undefined) || [];
        return mats.map((m) => {
          const resolvedEntry = resolvedSeedanceByMaterialId.get(m.id);
          const resolved = resolvedEntry?.content;
          const sourceNode =
            resolveSeedanceConnSourceNode(m.id, node.id, connections, nodes) ??
            undefined;
          const syncDisplay =
            resolveSeedanceMaterialStripDisplayUrl(
              m,
              node.id,
              connections,
              nodes,
            ) ||
            (sourceNode
              ? resolveReferenceStripSyncDisplayUrl(m.url, sourceNode)
              : "");
          const displayUrl = resolved || syncDisplay || m.url;
          const refAssetId = resolveConnectedRefAssetId(
            m.url,
            m._cacheAssetId ||
              (sourceNode
                ? resolveCanvasSourceAssetIdForSeedance(sourceNode)
                : undefined),
          );
          return {
            imgSrc: m.url,
            refAssetId,
            referenceThumbSrc:
              resolvedEntry?.isLoading && !syncDisplay ? "" : displayUrl,
            isResolvingLocalRef: Boolean(
              resolvedEntry?.isLoading && !syncDisplay,
            ),
             mediaType:
               sourceNode?.type === "gen-image"
                 ? "image"
                 : inferReferenceStripMediaType(m.url, m.type, sourceNode),
            sourceNode,
            seedanceMaterial: m,
          };
        });
      }
      const connectedRows = connectedReferenceStripSources.map((row) => ({
        ...row,
        seedanceMaterial: undefined,
      }));
      const seen = new Set(connectedRows.map((row) => row.sourceNode?.id).filter(Boolean));
      const tableRows = tableBatchRefRows.filter((row) => !row.sourceNode?.id || !seen.has(row.sourceNode.id));
      const rows = [...tableRows, ...connectedRows];
      if (node.settings?.metasoMixedReferences) {
        const frameUrls = [getConnectedImageForInput(node.id, "veo_start"), getConnectedImageForInput(node.id, "veo_end")].filter(Boolean);
        const frameRows = frameUrls.flatMap((url) => rows.filter((row) => row.imgSrc === url));
        return [...frameRows, ...rows.filter((row) => !frameUrls.includes(row.imgSrc))];
      }
      return rows;
    }, [
      node.type,
      node.id,
      node.settings?.seedanceMaterials,
      node.settings?.veoFramesMode,
      node.settings?.customVideoMode,
      node.settings?.metasoMixedReferences,
      node.settings?.model,
      isSeedanceLikeMaterialsModel,
      resolvedSeedanceByMaterialId,
      connections,
      nodes,
      connectedReferenceStripSources,
      tableBatchRefRows,
      getConnectedImageForInput,
    ]);

    useGenModelSettingsSync({ node, currentModel, updateNode });

    // 进入/退出/停留首尾帧：同步连线 inputType（default ↔ veo_start/veo_end）
    // 停留时也迁移：避免新连线落到 default 后槽位不显示，须关面板才看见
    const prevVeoFramesModeRef = useRef<boolean | null>(null);
    const incomingConnMigrateSig = useMemo(() => {
      if (node.type !== "gen-video") return "";
      return connections
        .filter((c) => c.to === node.id)
        .map((c) => `${c.id}:${c.inputType || "default"}:${c.from}`)
        .join("|");
    }, [node.type, node.id, connections]);
    useEffect(() => {
      if (node.type !== "gen-video") return;
      const next = isGenVideoFramesMode(node);
      const prev = prevVeoFramesModeRef.current;
      prevVeoFramesModeRef.current = next;
      if (next) {
        setConnections((conns) =>
          migrateDefaultConnectionsToFrames(conns, node.id, nodes),
        );
      } else if (prev === true) {
        setConnections((conns) =>
          migrateFramesConnectionsToDefault(conns, node.id),
        );
      }
    }, [
      node.type,
      node.id,
      node.settings?.veoFramesMode,
      node.settings?.model,
      currentModel,
      nodes,
      incomingConnMigrateSig,
      setConnections,
      node,
    ]);

    const startFrameUrl = useMemo(
      () =>
        node.type === "gen-video"
          ? getConnectedImageForInput(node.id, "veo_start")
          : null,
      [
        node.type,
        node.id,
        getConnectedImageForInput,
        connections,
        nodeDirtyVersion,
      ],
    );
    const endFrameUrl = useMemo(
      () =>
        node.type === "gen-video"
          ? getConnectedImageForInput(node.id, "veo_end")
          : null,
      [
        node.type,
        node.id,
        getConnectedImageForInput,
        connections,
        nodeDirtyVersion,
      ],
    );
    const startEndFramesSignature = useMemo(
      () => getGenVideoFramesConnectionSignature(connections, node.id),
      [connections, node.id],
    );
    const handleRemoveFrame = useCallback(
      (inputType: "veo_start" | "veo_end", e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setConnections((prev) =>
          prev.filter((c) => !(c.to === node.id && c.inputType === inputType)),
        );
      },
      [node.id, setConnections],
    );

    const promptReferenceItems = useMemo((): PromptReferenceDisplayItem[] => {
      // 首尾帧：提示词 @1/@2 pill 与槽位角标对齐（条上不另显参考缩略）
      if (isGenVideoFramesMode(node) && !node.settings?.metasoMixedReferences) {
        const items: PromptReferenceDisplayItem[] = [];
        const pushFrame = (
          position1Based: number,
          url: string | null,
          nodeName: string,
        ) => {
          if (!url) return;
          const thumbSrc = isReferenceStripPosterImage(url, "image")
            ? url
            : undefined;
          items.push({
            position1Based,
            mediaType: "image",
            nodeName,
            thumbSrc,
          });
        };
        pushFrame(1, startFrameUrl, "首帧");
        if (!isGenVideoFirstFrameOnly(node)) pushFrame(2, endFrameUrl, "尾帧");
        return items;
      }
      return activeReferenceStripRows.map((row, idx) => {
        const position1Based = idx + 1;
        const thumbKey = row.referenceThumbSrc || row.imgSrc;
        let thumbSrc: string | undefined;
        if (row.mediaType === "audio") {
          thumbSrc = undefined;
        } else if (row.mediaType === "video") {
          thumbSrc =
            (thumbKey && genReferenceStripThumbs[thumbKey]) ||
            genReferenceStripThumbs[row.imgSrc] ||
            resolveReferenceStripVideoPosterUrl(
              row.imgSrc,
              thumbKey,
              row.sourceNode,
            ) ||
            (row.sourceNode &&
            isReferenceStripPosterImage(
              getCanvasNodeThumbSyncUrl(row.sourceNode),
              "video",
            )
              ? getCanvasNodeThumbSyncUrl(row.sourceNode)
              : undefined) ||
            undefined;
        } else {
          const candidate =
            (thumbKey && genReferenceStripThumbs[thumbKey]) ||
            row.referenceThumbSrc ||
            row.imgSrc ||
            undefined;
          thumbSrc =
            candidate && isReferenceStripPosterImage(candidate, row.mediaType)
              ? candidate
              : undefined;
        }
        const sourceName = row.sourceNode?.nodeName?.trim();
        const materialName = row.seedanceMaterial?.name?.trim();
        const fallbackName =
          row.mediaType === "video"
            ? "视频"
            : row.mediaType === "audio"
              ? "音频"
              : "参考图";
        return {
          position1Based,
          mediaType: row.mediaType,
          nodeName: sourceName || materialName || fallbackName,
          thumbSrc,
        };
      });
    }, [
      node,
      node.type,
      node.settings?.veoFramesMode,
      node.settings?.model,
      startFrameUrl,
      endFrameUrl,
      activeReferenceStripRows,
      genReferenceStripThumbs,
    ]);

    const seedanceMaterialsCount = useMemo(() => {
      if (node.type !== "gen-video" || !isSeedanceLikeMaterialsModel) return 0;
      return (
        (node.settings?.seedanceMaterials as
          SeedanceMaterialItem[] | undefined) || []
      ).length;
    }, [
      node.type,
      isSeedanceLikeMaterialsModel,
      node.settings?.seedanceMaterials,
    ]);

    const handleSeedanceMaterialFileChange = useSeedanceMaterialImport({
      node, updateNode, documentSession, currentModel,
      enabled: isSeedanceLikeMaterialsModel, replaceIndexRef: seedanceReplaceIndexRef,
    });

    const removeSeedanceMaterial = useCallback((material: SeedanceMaterialItem) => {
      const plan = seedanceMaterialRemovalPlan(node, connections, material);
      if (plan.connectionId) setConnections(prev => prev.filter(c => c.id !== plan.connectionId));
      updateNode(node.id, { settings: plan.settings });
    }, [node, connections, setConnections, updateNode]);

    /** Seedance 素材条双击：按本条素材解析原图，勿冒泡到节点壳（否则会误用 gen-video 自身 _contentAssetId） */
    const openSeedanceMaterialLightbox = useCallback(
      async (material: SeedanceMaterialItem, materialIndex: number) => {
        if (!setLightboxItem || !setLightboxOpen) return;
        const resolved =
          resolvedSeedanceUrls[materialIndex]?.content ??
          (material.url.startsWith("content_ref:") ? undefined : material.url);
        if (!resolved || resolved.startsWith("content_ref:")) return;

        let assetHint =
          (typeof material._cacheAssetId === "string" &&
            material._cacheAssetId.trim()) ||
          getAssetIdForDisplayBlobUrl(resolved) ||
          null;

        if (!assetHint && material.id.startsWith("seedance-conn-")) {
          const prefix = "seedance-conn-";
          const rest = material.id.slice(prefix.length);
          const lastDash = rest.lastIndexOf("-");
          if (lastDash > 0) {
            const fromId = rest.slice(0, lastDash);
            const connIdx = parseInt(rest.slice(lastDash + 1), 10);
            const source = nodes?.find((n) => n.id === fromId);
            if (source) {
              assetHint = resolveCanvasSourceAssetIdForSeedance(source) ?? null;
            } else if (!Number.isNaN(connIdx) && connections) {
              const incoming = connections.filter(
                (c) =>
                  c.to === node.id &&
                  (!c.inputType || c.inputType === "default"),
              );
              const src = nodes?.find((n) => n.id === incoming[connIdx]?.from);
              if (src)
                assetHint = resolveCanvasSourceAssetIdForSeedance(src) ?? null;
            }
          }
        }

        let urlForLightbox = resolved;
        if (material.type === "image" && urlForLightbox.startsWith("blob:")) {
          const mapped = await getFullBlobUrlForDisplayUrl(
            urlForLightbox,
            assetHint,
            null,
          );
          if (mapped) urlForLightbox = mapped;
        }

        const mediaType =
          material.type === "video"
            ? "video"
            : material.type === "audio"
              ? "audio"
              : "image";
        setLightboxItem({
          url: urlForLightbox,
          type: mediaType,
          id: material.id,
          prompt: node.prompt || "",
          modelName: currentModel,
        });
        setLightboxOpen(true);
      },
      [
        setLightboxItem,
        setLightboxOpen,
        resolvedSeedanceUrls,
        nodes,
        connections,
        node.id,
        node.prompt,
        currentModel,
      ],
    );

    // AI 绘画 / 视频 @ 资产引用：分类与条目来自素材库目录树（不再从生成历史拉取）
    const assetAtMentionCategories = useMemo(
      () => getMaterialAtMentionCategoryNames(materialLibraryTree ?? null),
      [materialLibraryTree],
    );
    const materialAtMentionKinds = useMemo(
      () =>
        node.type === "gen-video"
          ? (["image", "video"] as const)
          : (["image"] as const),
      [node.type],
    );
    const materialAtMentionBase = useMemo(
      () =>
        node.type === "gen-image" || node.type === "gen-video"
          ? collectMaterialAtMentionEntries(materialLibraryTree ?? null, {
              kinds: [...materialAtMentionKinds],
            })
          : [],
      [node.type, materialLibraryTree, materialAtMentionKinds],
    );
    const [materialAtMentionThumbByPath, setMaterialAtMentionThumbByPath] =
      useState<Record<string, string>>({});
    useEffect(() => {
      if (!getMaterialLibraryPreviewUrl || materialAtMentionBase.length === 0) {
        setMaterialAtMentionThumbByPath(prev => Object.keys(prev).length === 0 ? prev : {});
        return;
      }
      let cancelled = false;
      (async () => {
        const next: Record<string, string> = {};
        const batch = materialAtMentionBase.slice(0, 160);
        await Promise.all(
          batch.map(async (entry) => {
            try {
              const url = await getMaterialLibraryPreviewUrl(
                entry.materialAsset,
              );
              if (url) next[entry.id] = url;
            } catch {
              /* ignore */
            }
          }),
        );
        if (!cancelled) setMaterialAtMentionThumbByPath(next);
      })();
      return () => {
        cancelled = true;
      };
    }, [getMaterialLibraryPreviewUrl, materialAtMentionBase]);
    const assetAtMentionItems = useMemo<AtMentionImageAssetItem[]>(() => {
      if (node.type !== "gen-image" && node.type !== "gen-video") return [];
      return materialAtMentionBase.map((entry) => ({
        id: entry.id,
        name: entry.name,
        category: entry.category,
        thumbnailUrl: materialAtMentionThumbByPath[entry.id] || "",
        materialAsset: entry.materialAsset,
        canvasMediaKind: entry.canvasMediaKind,
      }));
    }, [node.type, materialAtMentionBase, materialAtMentionThumbByPath]);
    const canvasAtMentionItems = useMemo<AtMentionImageAssetItem[]>(() => {
      if (node.type !== "gen-image" && node.type !== "gen-video") return [];
      const items: AtMentionImageAssetItem[] = [];
      for (const n of nodes) {
        if (n.id === node.id) continue;
        if (n.type === "input-image") {
          const fromContent =
            typeof n.content === "string" ? n.content.trim() : "";
          const fromSettings = (
            n.settings as Record<string, unknown> | undefined
          )?.imageUrl;
          const imageUrl =
            fromContent ||
            (typeof fromSettings === "string" ? fromSettings.trim() : "");
          if (!imageUrl) continue;
          items.push({
            id: `canvas-${n.id}`,
            name: n.nodeName || "画布图片",
            category: "从画布上选择",
            thumbnailUrl: imageUrl,
            fromCanvas: true,
            sourceCanvasNodeId: n.id,
            canvasAssetId:
              (n as unknown as { _contentAssetId?: string })._contentAssetId ||
              ((n.settings as Record<string, unknown> | undefined)?._assetId as
                string | undefined),
            canvasImageUrl: imageUrl,
            canvasSourceNodeType: "input-image",
            canvasMediaKind: "image",
          });
          continue;
        }
        if (n.type === "gen-image" || n.type === "gen-video") {
          const resolved = getGenImageVideoOutputUrlAndAssetId(n);
          if (!resolved?.url) continue;
          const asVideo = n.type === "gen-video" || isVideoUrl(resolved.url);
          items.push({
            id: `canvas-${n.id}`,
            name:
              n.nodeName ||
              (n.type === "gen-video" ? "画布 AI 视频" : "画布 AI 绘画"),
            category: "从画布上选择",
            thumbnailUrl: resolved.url,
            fromCanvas: true,
            sourceCanvasNodeId: n.id,
            canvasAssetId:
              resolved.assetId ||
              ((n.settings as Record<string, unknown> | undefined)?._assetId as
                string | undefined),
            canvasImageUrl: resolved.url,
            canvasSourceNodeType:
              n.type === "gen-image" ? "gen-image" : "gen-video",
            canvasMediaKind: asVideo ? "video" : "image",
          });
        }
      }
      return items;
    }, [node.type, node.id, nodes]);
    const mergedAtMentionItems = useMemo<AtMentionImageAssetItem[]>(
      () => [...canvasAtMentionItems, ...assetAtMentionItems],
      [canvasAtMentionItems, assetAtMentionItems],
    );
    const handleSelectAssetAtMention = useCallback(
      async (item: AtMentionImageAssetItem) => {
        // 从画布上选择：直连已有图片 / AI 绘画 / AI 视频节点（与 getConnectedInputImages 一致），不新建节点
        if (item.fromCanvas && item.sourceCanvasNodeId) {
          const sourceId = item.sourceCanvasNodeId;
          if (sourceId === node.id) return;
          const sourceNode = nodes.find((n) => n.id === sourceId);
          if (!sourceNode) return;
          if (sourceNode.type === "input-image") {
            const c =
              typeof sourceNode.content === "string"
                ? sourceNode.content.trim()
                : "";
            const iu = (
              sourceNode.settings as Record<string, unknown> | undefined
            )?.imageUrl;
            const url = c || (typeof iu === "string" ? iu.trim() : "");
            if (!url) return;
          } else if (
            sourceNode.type === "gen-image" ||
            sourceNode.type === "gen-video"
          ) {
            const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
            if (!out?.url) return;
          } else {
            return;
          }
          setConnections((prev) => {
            const exists = prev.some(
              (c) =>
                c.from === sourceId &&
                c.to === node.id &&
                (!c.inputType || c.inputType === "default"),
            );
            if (exists) return prev;
            return [
              ...prev,
              {
                id: generateId(),
                from: sourceId,
                to: node.id,
                inputType: "default",
              },
            ];
          });
          return;
        }

        const materialAsset = item.materialAsset;
        if (!materialAsset) return;

        const { resolveMaterialLibraryAssetForCanvas } =
          await import("../../utils/materialLibraryCanvasResolve");
        const resolved =
          await resolveMaterialLibraryAssetForCanvas(materialAsset);
        let finalImageUrl = resolved?.content || item.thumbnailUrl || "";
        if (!finalImageUrl && getMaterialLibraryPreviewUrl) {
          finalImageUrl =
            (await getMaterialLibraryPreviewUrl(materialAsset)) || "";
        }
        if (!finalImageUrl) return;

        const genNode = nodes.find((n) => n.id === node.id);
        const baseX = genNode?.x ?? node.x;
        const baseY = genNode?.y ?? node.y;
        const existingLeftInputCount = connections.filter((c) => {
          if (c.to !== node.id || (c.inputType && c.inputType !== "default"))
            return false;
          const src = nodes.find((n) => n.id === c.from);
          return src?.type === "input-image";
        }).length;
        const newNodeId = generateId();
        const isVideoMaterial = materialAsset.kind === "video";
        const baseTitle = materialAsset.name.replace(/\.[^/.]+$/, "");
        setNodes((prev) => {
          const targetX = baseX - 690;
          const targetY = baseY - 32 + existingLeftInputCount * 102;
          const base = createNode(
            newNodeId,
            "input-image",
            targetX,
            targetY,
            undefined,
            undefined,
            prev,
          );
          const nextNode: CanvasNode = {
            ...base,
            width: isVideoMaterial ? 95 : 95,
            height: isVideoMaterial ? 68 : 68,
            content: finalImageUrl,
            prompt: isVideoMaterial ? materialAsset.name : base.prompt,
            settings: {
              ...(base.settings || {}),
              ...(isVideoMaterial ? { mediaType: "video" as const } : {}),
              ...(resolved?.settingsExtras || {}),
              _materialLibraryPath: materialAsset.path,
              ...(finalImageUrl.startsWith("blob:")
                ? { _blobUrl: finalImageUrl }
                : {}),
              ...(isVideoMaterial ? { musicTitle: baseTitle } : {}),
            },
          };
          return [...prev, nextNode];
        });
        setConnections((prev) => [
          ...prev,
          {
            id: generateId(),
            from: newNodeId,
            to: node.id,
            inputType: "default",
          },
        ]);
      },
      [
        node.id,
        node.x,
        node.y,
        nodes,
        connections,
        generateId,
        setNodes,
        setConnections,
        getMaterialLibraryPreviewForCanvas,
        getMaterialLibraryPreviewUrl,
      ],
    );

    const { hasTextEditData, connectedTextEditNodes, textEditPromptSummary, connectedMoveObjectNodes, hasMoveObjectData, moveObjectPromptSummary, lightingNodes, connectedLightingNodes, connectedPortraitTextureNodes, connectedMoodAdjustNodes, connectedStoryboardNode } = useGenUpstreamTools({
      node, nodeIndex: createCanvasNodeIndex(nodes),
      connections: getCanvasIncomingConnections(connections, node.id),
      nodeDirtyVersion, lightingUpdateTrigger,
    });

    // 从连接的分镜节点读取JSON数据（原始字符串，用于提示词框）
    const storyboardJsonDataRaw = useMemo(() => {
      if (!connectedStoryboardNode) return null;

      const jsonData = connectedStoryboardNode.settings?.jsonData as
        string | undefined;
      if (!jsonData) return null;

      // 直接返回原始JSON字符串，不进行解析
      return jsonData;
    }, [connectedStoryboardNode]);

    // 从连接的分镜节点读取JSON数据（解析后的对象，用于发送请求）
    const storyboardJsonData = useMemo(() => {
      if (!storyboardJsonDataRaw) return null;

      try {
        return JSON.parse(storyboardJsonDataRaw);
      } catch (error) {
        console.error("[GenImage] 解析分镜JSON数据失败:", error);
        return null;
      }
    }, [storyboardJsonDataRaw]);

    const { connectedTextNodes, connectedAgentNodes } = useMemo(() => {
      const collected = collectDirectUpstreamTextAndAgentNodes(
        node.id,
        connections,
        nodes,
      );
      return {
        connectedTextNodes: collected.textNodes,
        connectedAgentNodes: collected.agentNodes,
      };
    }, [node.id, connections, nodes, nodeDirtyVersion]);

    const textFromUpstream = useMemo(() => {
      return resolveGenNodeTextFromUpstream({
        nodeId: node.id,
        connections,
        nodes,
        storyboardJsonDataRaw: connectedStoryboardNode
          ? storyboardJsonDataRaw
          : null,
      });
    }, [
      connectedStoryboardNode,
      storyboardJsonDataRaw,
      nodes,
      node.id,
      connections,
      nodeDirtyVersion,
    ]);

    // 【新增】自动将上游内容填充到提示词框（当连接分镜节点时，直接复制原始JSON）
    // 使用 ref 跟踪是否已经自动填充过，避免覆盖用户手动编辑的内容
    const autoFilledRef = useRef<string>("");

    useEffect(() => {
      // 仅当连接分镜节点时，自动填充原始JSON数据
      if (
        connectedStoryboardNode &&
        storyboardJsonDataRaw &&
        storyboardJsonDataRaw.trim()
      ) {
        const currentPrompt = node.prompt || "";

        // 如果当前提示词为空，或者当前提示词就是之前自动填充的内容，则更新
        if (!currentPrompt || currentPrompt === autoFilledRef.current) {
          // 使用防抖，避免频繁更新
          const timer = setTimeout(() => {
            updateNode(node.id, { prompt: storyboardJsonDataRaw });
            autoFilledRef.current = storyboardJsonDataRaw; // 记录已填充的内容
          }, 100);
          return () => clearTimeout(timer);
        } else if (
          currentPrompt !== autoFilledRef.current &&
          storyboardJsonDataRaw !== autoFilledRef.current
        ) {
          // 如果JSON数据变化了，且用户没有手动编辑，则更新
          // 检查当前提示词是否包含JSON格式（简单判断）
          const isJsonFormat =
            currentPrompt.trim().startsWith("{") &&
            currentPrompt.trim().endsWith("}");
          if (isJsonFormat) {
            const timer = setTimeout(() => {
              updateNode(node.id, { prompt: storyboardJsonDataRaw });
              autoFilledRef.current = storyboardJsonDataRaw;
            }, 100);
            return () => clearTimeout(timer);
          }
        }
      } else if (!connectedStoryboardNode) {
        // 断开连接时，清除记录
        autoFilledRef.current = "";
      }
    }, [
      connectedStoryboardNode,
      storyboardJsonDataRaw,
      node.id,
      node.prompt,
      updateNode,
    ]);

    // 【旧版逻辑】不把上游链接的文本（文字节点/Agent 节点）写入提示词框，仅保留用户自己输入的内容在框中显示；
    // 生成时再合并 node.prompt + textFromUpstream 发送；多上游文字在 textFromUpstream 中按连接顺序直接拼接（1+1）。

    const upstreamPromptTrimmed = textFromUpstream.trim();
    const localPromptTrimmed = (node.prompt || "").trim();
    const hasUserOnlyPrompt =
      Boolean(localPromptTrimmed) &&
      !isGenNodePlaceholderPrompt(localPromptTrimmed) &&
      (!upstreamPromptTrimmed ||
        !isSyncedUpstreamCopy(localPromptTrimmed, upstreamPromptTrimmed));

    const hidePromptWhenUpstreamConnected =
      !hasUserOnlyPrompt &&
      !connectedStoryboardNode &&
      (connectedAgentNodes.length > 0 || connectedTextNodes.length > 0);

    // 旧版曾把上游文字写入 node.prompt；框内只留用户补充，复制时也不带走上游正文
    useEffect(() => {
      const upstream = upstreamPromptTrimmed;
      const local = (node.prompt || "").trim();
      if (!upstream || !local || !isSyncedUpstreamCopy(local, upstream)) return;
      updateNode(node.id, { prompt: "" });
    }, [node.id, node.prompt, upstreamPromptTrimmed, updateNode]);

    const lightingPromptSummary = useMemo(
      () =>
        Object.values(lightingNodes)
          .map((l) => l.prompt)
          .join("\n")
          .trim(),
      [lightingNodes],
    );

    const portraitTexturePromptSummary = useMemo(
      () =>
        connectedPortraitTextureNodes
          .map((src) => buildPortraitTexturePrompt(src.settings?.portraitTexture))
          .filter(Boolean)
          .join("\n\n")
          .trim(),
      [connectedPortraitTextureNodes],
    );

    const moodAdjustPromptSummary = useMemo(
      () =>
        connectedMoodAdjustNodes
          .map((src) => buildMoodAdjustPrompt(src.settings?.moodAdjust))
          .filter(Boolean)
          .join("\n\n")
          .trim(),
      [connectedMoodAdjustNodes],
    );

    const { connectedAngleNodes, anglePromptSummary, markersFeedback } = useGenSpatialTools({
      node, nodeIndex: createCanvasNodeIndex(nodes),
      connections: getCanvasIncomingConnections(connections, node.id),
      nodeDirtyVersion, angleUpdateTrigger,
    });

    const sanitizedStoredPrompt = useMemo(
      () => stripChatAgentInternalReferenceInstructions(node.prompt || ""),
      [node.prompt],
    );

    // 兼容此前已经落库的节点：仅剥 Agent 注入的「参考图职责」块。
    // 禁止在剥空后回写：过宽清洗曾把「图1不要改变外貌」整段用户提示词清掉并持久化。
    useEffect(() => {
      const rawPrompt = node.prompt || "";
      if (!rawPrompt || !hasChatAgentInternalReferenceBlock(rawPrompt)) return;
      if (sanitizedStoredPrompt && sanitizedStoredPrompt !== rawPrompt) {
        updateNode(node.id, { prompt: sanitizedStoredPrompt });
      }
    }, [node.id, node.prompt, sanitizedStoredPrompt, updateNode]);

    const {
      showUpstreamTextPreview, showLightingPreview, showTextEditPreview, showMoveObjectPreview, showAnglePreview,
      showPortraitTexturePreview, showMoodAdjustPreview,
      showUpstreamPromptPreview, showLightingPromptPreview, showTextEditPromptPreview, showMoveObjectPromptPreview, showAnglePromptPreview,
      showPortraitTexturePromptPreview, showMoodAdjustPromptPreview,
      setShowLightingPreview, setShowTextEditPreview, setShowMoveObjectPreview, setShowAnglePreview,
      togglePreview, promptInputValue,
    } = useGenPromptPreview({
      storedPrompt: sanitizedStoredPrompt, hideStoredPrompt: hidePromptWhenUpstreamConnected,
      summaries: { upstream: upstreamPromptTrimmed, lighting: lightingPromptSummary,
        textEdit: textEditPromptSummary, moveObject: moveObjectPromptSummary, angle: anglePromptSummary,
        portraitTexture: portraitTexturePromptSummary, moodAdjust: moodAdjustPromptSummary },
    });
    const isPromptPreview = showUpstreamPromptPreview || showLightingPromptPreview ||
      showTextEditPromptPreview || showMoveObjectPromptPreview || showAnglePromptPreview ||
      showPortraitTexturePromptPreview || showMoodAdjustPromptPreview;

    const [genPromptExpandControl, setGenPromptExpandControl] =
      useState<React.ReactNode>(null);
    const promptExpandMode = usePromptExpandMode();
    const [composerPopup, setComposerPopup] = useState(false);
    const closeComposerPopup = useCallback(() => setComposerPopup(false), []);
    useEffect(() => {
      if (promptExpandMode !== "popup") setComposerPopup(false);
    }, [promptExpandMode]);

    const imageSourceMap = useMemo(
      () => buildReferenceImageSourceMap(connections, nodes, node.id),
      [connections, nodes, node.id],
    );

    const fromConnectionRefUrls = useMemo(
      () => (getConnectedInputImages?.(node.id) || []).filter(Boolean),
      [getConnectedInputImages, node.id, connections, nodes],
    );

    // 【修复】移除参考图：断开连线 / 清 settings，URL 与 getConnectedInputImages 同源解析
    const handleRemoveImage = useCallback(
      (imgSrc: string, e: React.MouseEvent, materialId?: string) => {
        e.preventDefault();
        e.stopPropagation();
        const trimmed = String(imgSrc || "").trim();
        if (node.type === "gen-video" && isSeedanceLikeMaterialsModel) {
          const mats =
            (node.settings?.seedanceMaterials as
              SeedanceMaterialItem[] | undefined) || [];
          const byId = materialId
            ? mats.find((m) => m.id === materialId)
            : undefined;
          const material = byId || mats.find((m) => m.url === trimmed);
          if (material) {
            removeSeedanceMaterial(material);
            return;
          }
        }
        const connIdx = fromConnectionRefUrls.findIndex(
          (u) => String(u).trim() === trimmed,
        );
        const sourceNodeId = resolveReferenceImageSourceNodeId(trimmed, {
          scopeNodeId: node.id,
          connections,
          nodes,
          imageSourceMap,
          fromConnectionUrls: fromConnectionRefUrls,
          connectionIndex: connIdx >= 0 ? connIdx : undefined,
        });
        const cur = (
          (node.settings?.referenceImages as string[] | undefined) || []
        ).filter(Boolean);
        const order = (
          (node.settings?.inputImageOrder as string[] | undefined) || []
        ).filter(Boolean);
        const nextOrder = order.includes(trimmed)
          ? order.filter((u) => u !== trimmed)
          : order;

        if (sourceNodeId) {
          setConnections((prev) =>
            prev.flatMap((conn) => {
              if (conn.to !== node.id) return [conn];
              if (conn.fromGroupNodeIds?.includes(sourceNodeId)) {
                const nextIds = conn.fromGroupNodeIds.filter(
                  (id) => id !== sourceNodeId,
                );
                if (nextIds.length === 0) return [];
                return [
                  { ...conn, from: nextIds[0], fromGroupNodeIds: nextIds },
                ];
              }
              if (conn.from === sourceNodeId) return [];
              return [conn];
            }),
          );
          const nextRef = cur.includes(trimmed)
            ? cur.filter((u) => u !== trimmed)
            : cur;
          const settingsPatch: Record<string, unknown> = { ...node.settings };
          let changed = false;
          if (nextRef.length !== cur.length) {
            settingsPatch.referenceImages = nextRef;
            changed = true;
          }
          if (nextOrder !== order) {
            settingsPatch.inputImageOrder = nextOrder;
            changed = true;
          }
          if (changed) {
            updateNode(node.id, { settings: settingsPatch });
          }
          return;
        }

        if (cur.includes(trimmed)) {
          updateNode(node.id, {
            settings: {
              ...node.settings,
              referenceImages: cur.filter((u) => u !== trimmed),
              ...(nextOrder !== order ? { inputImageOrder: nextOrder } : null),
            },
          });
        }
      },
      [
        imageSourceMap,
        fromConnectionRefUrls,
        node.id,
        node.settings,
        connections,
        nodes,
        setConnections,
        updateNode,
        isSeedanceLikeMaterialsModel,
        removeSeedanceMaterial,
      ],
    );

    /** 缩略条上取消文字/Agent 上游连线（含误入首尾帧口的历史边） */
    const handleRemoveUpstreamNode = useCallback(
      (sourceNodeId: string, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || "").trim();
        if (!id) return;
        setConnections((prev) =>
          prev.filter((conn) => !(conn.to === node.id && conn.from === id)),
        );
      },
      [node.id, setConnections],
    );

    const { handleRemoveLighting, handleRemoveTextEdit, handleRemoveMoveObject, handleRemoveAngle, handleRemovePortraitTexture, handleRemoveMoodAdjust } = useGenSourceToolRemoval({
      node, nodes, updateNode, setShowLightingPreview, setShowTextEditPreview, setShowMoveObjectPreview, setShowAnglePreview,
    });

    // 【多图排序】长按拖拽调换顺序（两槽位直接交换，非顺位平移）
    const handleReorderImages = useCallback(
      (fromIdx: number, toIdx: number) => {
        if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
        if (node.type === "gen-video" && isSeedanceLikeMaterialsModel) {
          const mats =
            (node.settings?.seedanceMaterials as
              SeedanceMaterialItem[] | undefined) || [];
          const next = swapReferenceStripOrder(mats, fromIdx, toIdx);
          if (!next) return;
          updateNode(node.id, {
            settings: { ...node.settings, seedanceMaterials: next },
          });
          return;
        }
        if (
          fromIdx >= connectedImages.length ||
          toIdx >= connectedImages.length
        )
          return;
        const next = swapReferenceStripOrder(connectedImages, fromIdx, toIdx);
        if (!next) return;
        updateNode(node.id, {
          settings: { ...node.settings, inputImageOrder: next },
        });
      },
      [
        connectedImages,
        node.id,
        node.settings,
        updateNode,
        isSeedanceLikeMaterialsModel,
      ],
    );

    // 处理输入端口的鼠标按下事件
    const handleInputMouseDown = (e: React.MouseEvent, inputType: string) => {
      e.stopPropagation();
      e.preventDefault();

      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect) {
        const worldX = (e.clientX - rect.left - view.x) / view.zoom;
        const worldY = (e.clientY - rect.top - view.y) / view.zoom;
        setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
      }
      setConnectingTarget(node.id);
      setConnectingInputType(inputType);
    };

    // 处理输入端口的鼠标释放事件
    const handleInputMouseUp = (e: React.MouseEvent, inputType: string) => {
      e.stopPropagation();
      if (connectingSource && connectingSource !== node.id) {
        // 添加保护性检查，确保 connections 存在
        if (!connections) return;

        const exists = connections.some(
          (c) =>
            c.from === connectingSource &&
            c.to === node.id &&
            c.inputType === inputType,
        );
        if (!exists) {
          // 先删除该输入点的旧连接
          setConnections((prev) =>
            prev.filter(
              (c) => !(c.to === node.id && c.inputType === inputType),
            ),
          );
          // 添加新连接
          setConnections((prev) => [
            ...prev,
            {
              id:
                inputType === "oref" || inputType === "sref"
                  ? generateId()
                  : `conn-${Date.now()}`,
              from: connectingSource,
              to: node.id,
              inputType: inputType as Connection["inputType"],
            },
          ]);
        }
        setConnectingSource(null);
      }
    };

    const isVideoNode = node.type === "gen-video";
    const handleStartCanvasReferencePick = useCallback(() => {
      onStartCompactRefCanvasPick?.(node.id, "default");
    }, [node.id, onStartCompactRefCanvasPick]);
    const nodeLabel = isVideoNode ? "生成视频" : "生成图片";

    // AI 绘画/视频节点已移除折叠入口；旧存档若仍标记折叠则恢复展开高度
    useEffect(() => {
      if (node.type !== "gen-image" && node.type !== "gen-video") return;
      if (node.settings?.isCollapsed !== true) return;
      const compactSquareSide = node.width || 320;
      const defaultExpandedH = isCompactImageWidget
        ? compactSquareSide
        : isMidjourney
          ? 440
          : 420;
      const savedHeight =
        (node.settings?._expandedHeight as number) || defaultExpandedH;
      const minHeight = isCompactImageWidget
        ? compactSquareSide
        : isMidjourney
          ? 440
          : 340;
      const finalHeight = Math.max(savedHeight, minHeight);
      updateNode(node.id, {
        settings: {
          ...(node.settings || {}),
          isCollapsed: false,
          savedNodeHeight: (node.settings as Record<string, unknown>)
            ?.hasCustomSize
            ? finalHeight
            : undefined,
        },
        height: finalHeight,
      });
    }, [
      node.id,
      node.type,
      node.settings?.isCollapsed,
      node.width,
      isCompactImageWidget,
      isMidjourney,
      updateNode,
    ]);

    // 非内嵌绘画/视频：节点高度大于内容时自动收矮，去掉底栏下「空壳」留白（用户未勾选自定义尺寸时）
    useEffect(() => {
      if (isCompactImageWidget) return;
      const el = genLayoutRootRef.current;
      if (!el) return;
      let raf = 0;
      const syncHeight = () => {
        if (hasCustomNodeSizeRef.current) return;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          const measured = Math.ceil(el.getBoundingClientRect().height);
          const cur = nodeHeightForShrinkRef.current;
          if (typeof cur !== "number" || cur <= 0) return;
          if (measured + 16 < cur) {
            const next = Math.max(measured, 200);
            if (next < cur - 4) {
              updateNode(node.id, {
                height: next,
                settings: {
                  ...(nodeSettingsForShrinkRef.current || {}),
                  savedNodeHeight: next,
                },
              });
            }
          }
        });
      };
      const ro = new ResizeObserver(syncHeight);
      ro.observe(el);
      syncHeight();
      return () => {
        ro.disconnect();
        cancelAnimationFrame(raf);
      };
    }, [isCompactImageWidget, node.id, updateNode]);

    // MJ 模型选中后自动加高（仅非内嵌紧凑；紧凑模式保持正方形预览）
    const MJ_MIN_HEIGHT = 440;
    useEffect(() => {
      if (isCompactImageWidget) return;
      if (isMidjourney && node.height && node.height < MJ_MIN_HEIGHT) {
        updateNode(node.id, { height: MJ_MIN_HEIGHT });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCompactImageWidget, isMidjourney]);

    const compactMergedRefImages = useMemo(() => {
      if (!isCompactImageWidget) return [];
      const filt = (url: string) => {
        if (!url) return false;
        const t = String(url).trim();
        if (!t || t === "undefined" || t === "null") return false;
        return true;
      };
      const fromConn = (getConnectedInputImages(node.id) || []).filter(filt);
      const fromSettings = (
        (node.settings?.referenceImages as string[] | undefined) || []
      ).filter(filt);
      const connectionAssetIds = (
        getConnectedInputItems?.(node.id) || []
      )
        .filter((x) => x?.type === "image")
        .map((x) => x?.assetId);
      const order = (node.settings?.inputImageOrder as string[] | undefined)
        ?.map((x) => String(x).trim())
        .filter(Boolean);
      // 紧凑条此前只做字符串全等去重，Agent 连线+settings 双写同图会显示 1/2
      return mergeConnectedReferenceUrls({
        fromConnections: fromConn,
        fromSettings,
        order,
        connectionAssetIds,
      });
    }, [
      isCompactImageWidget,
      node.id,
      node.settings?.referenceImages,
      node.settings?.inputImageOrder,
      getConnectedInputImages,
      getConnectedInputItems,
      nodeDirtyVersion,
      connections,
    ]);

    const handleReorderCompactRefImages = useCallback(
      (fromIdx: number, toIdx: number) => {
        if (!isCompactImageWidget) return;
        const next = swapReferenceStripOrder(
          compactMergedRefImages,
          fromIdx,
          toIdx,
        );
        if (!next) return;
        updateNode(node.id, {
          settings: { ...node.settings, inputImageOrder: next },
        });
      },
      [
        isCompactImageWidget,
        compactMergedRefImages,
        node.id,
        node.settings,
        updateNode,
      ],
    );

    /** 提示词整卡（常用库/底栏等）：仅拦截非编辑区的双击，避免穿透到画布；编辑区由 PromptInputWithTags 自行处理 */
    const swallowGenPromptPanelDoubleClick = useCallback(
      (e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        if (
          target.closest("[data-prompt-editor-area]") ||
          target.closest('[data-scrollable="true"]')
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        (
          e.nativeEvent as MouseEvent & { __handledByContent?: boolean }
        ).__handledByContent = true;
      },
      [],
    );

    const needsGenPromptViewSync =
      !isCompactImageWidget || compactWidgetPromptOpen;
    const promptCanvasView = useGenPromptLiveCanvasView(
      view,
      needsGenPromptViewSync,
    );
    const genLayoutRootRef = useRef<HTMLDivElement | null>(null);
    const compactPromptPanelHostRef = useRef<HTMLDivElement | null>(null);
    const nodeHeightForShrinkRef = useRef(node.height);
    const hasCustomNodeSizeRef = useRef(
      !!(node.settings as Record<string, unknown>)?.hasCustomSize,
    );
    const nodeSettingsForShrinkRef = useRef(node.settings);
    nodeHeightForShrinkRef.current = node.height;
    hasCustomNodeSizeRef.current = !!(node.settings as Record<string, unknown>)
      ?.hasCustomSize;
    nodeSettingsForShrinkRef.current = node.settings;

    const compactPreviewRuntime = useGenCompactPreviewRuntime({
      node,
      isCompactImageWidget,
      isVideoNode,
      compactWidgetPromptOpen,
      generationHistory,
      isGenerationTimerActive,
      generationTimers,
      textFromUpstream,
      connectedTextNodes,
      connectedAgentNodes,
      currentModel,
      setNodes,
      updateNode,
      setLightboxItem,
      setLightboxOpen,
      closeCompactWidgetPromptPanel,
    });
    const {
      localGenerating,
      setLocalGenerating,
      generationRefs,
      beginCompactPreviewClearForRegenerate,
      compactCurrentResultKey,
      compactVideoBlobUrl,
      compactSingleImagePreviewFailed,
      compactVideoIntrinsic,
      compactProgressFillRef,
      compactProgressThinBarRef,
      compactProgressFadeOut,
      setCompactProgressFadeOut,
      compactGenImgSrc,
      compactGenVideoPlaybackSrc,
      compactGenImgLazyLoading,
      compactVideoFrameReady,
      isCompactGeneratingAny,
      nodeRuntimeGenerating,
      hasCompactDisplayContent,
      showCompactVideoMediaPending,
      compactGenErrorDisplay,
      isGenNodeBusyGlobal,
      showGenNodeErrorBanner,
      compactPreviewHeaderSizeLabel,
      compactSingleImageDims,
      showCompactHeaderRightCluster,
      reserveCompactHeaderSlot,
      showCompactCenterStartCta,
      compactGenVideoPosterSrc,
      handleCompactProgressFadeEnd,
      handleCompactVideoLoadedMetadata,
      handleCompactVideoCanPlay,
      handleCompactVideoLoadedData,
      handleCompactVideoPlaybackError,
      handleCompactSingleImageError,
      handleCompactImageIntrinsicSize,
      retryCompactSingleImagePreview,
      handleCompactPreviewDoubleClick,
      handleCompactResultView,
    } = compactPreviewRuntime;

    const isGenMediaNodeSelected = selectedNodeId === node.id;
    const canvasZoomMediaOpacity = useMemo(
      () =>
        getCanvasZoomBandOpacity(
          typeof view?.zoom === "number" ? view.zoom : 1,
        ),
      [view?.zoom],
    );

    const handleGenMediaFullscreen = useCallback(
      (e: React.MouseEvent) => {
        void handleCompactPreviewDoubleClick(e);
      },
      [handleCompactPreviewDoubleClick],
    );

    const handleCompactResultApply = useCallback(
      (entry: CompactGenResultEntry) => {
        if (!generateId || !setNodes) return;
        const child = buildCompactGenResultApplyNode({
          source: node,
          entry,
          id: generateId(),
          existingNodes: nodes || [],
        });
        setNodes((prev) => [...prev, child]);
        showAppToast("success", "已复制到画布");
      },
      [generateId, setNodes, node, nodes],
    );

    /** 与右上角「下载」同一套：多图全量、本地缓存直拷、进度 Toast */
    const handleGenMediaDownload = useCallback(
      (e?: React.MouseEvent) => {
        e?.stopPropagation();
        if (!onDownloadSelected) {
          showAppToast("error", "下载功能暂不可用");
          return;
        }
        void onDownloadSelected([node.id]);
      },
      [onDownloadSelected, node.id],
    );

    /** HD：按节点类型创建或复用 topaz-upscale（图片→图片增强，视频→视频增强） */
    const ensureHdUpscaleLinked = useCallback(
      (mode: "image" | "video") => {
        if (
          !nodes ||
          !setNodes ||
          !setConnections ||
          !generateId ||
          !updateNode
        )
          return;
        const conns = connections || [];
        const allNodes = nodes || [];
        const isDefaultEdge = (c: Connection) =>
          !c.inputType || c.inputType === "default";
        const existing = conns.find(
          (c) =>
            c.from === node.id &&
            isDefaultEdge(c) &&
            allNodes.find((n) => n.id === c.to)?.type === "topaz-upscale",
        );

        const imageSettings: Record<string, unknown> = {
          superResMode: "image",
          topazProvider: "Topazlabs",
          topazModel: "Standard V2",
          topazFactor: 2,
          topazFormat: "jpeg",
        };
        const videoSettings: Record<string, unknown> = {
          superResMode: "video",
          topazVideoModel: "Proteus",
          videoResolution: "1080P",
          frameInterpolationMode: "none",
          targetFps: 30,
          slowMotionFactor: "1x",
        };
        const nodeName = mode === "video" ? "视频增强" : "图片增强";

        if (existing) {
          const targetId = existing.to;
          const target = allNodes.find((n) => n.id === targetId);
          const prevSt = (target?.settings || {}) as Record<string, unknown>;
          const nextSettings =
            mode === "video"
              ? {
                  ...prevSt,
                  ...videoSettings,
                  videoResolution: prevSt.videoResolution ?? "1080P",
                  frameInterpolationMode:
                    prevSt.frameInterpolationMode ?? "none",
                  targetFps: prevSt.targetFps ?? 30,
                  slowMotionFactor: prevSt.slowMotionFactor ?? "1x",
                  topazVideoModel: prevSt.topazVideoModel ?? "Proteus",
                }
              : { ...prevSt, ...imageSettings };
          const hasResult = Boolean(String(target?.content || "").trim());
          updateNode(targetId, {
            nodeName,
            settings: nextSettings,
            ...(hasResult
              ? {}
              : {
                  width: 250,
                  height: 250,
                }),
          });
          // 单选状态必须成对更新。只写 selectedNodeId 会把旧节点留在
          // selectedNodeIds / selectedNodeIdsRef 中，导致新目标首帧仍走轻壳与旧焦点逻辑。
          setSelectedNodeIds?.(new Set([targetId]));
          setSelectedNodeId?.(targetId);
          return;
        }

        const id = generateId();
        const right = node.x + (node.width || 300) + 88;
        const defaults = mode === "video" ? videoSettings : imageSettings;
        const child = createNode(
          id,
          "topaz-upscale",
          right,
          node.y,
          nodeName,
          defaults,
          allNodes,
        );
        child.width = 250;
        child.height = 250;
        setNodes((prev) => [...prev, child]);
        setConnections((prev) => [
          ...prev,
          { id: generateId(), from: node.id, to: id },
        ]);
        setSelectedNodeIds?.(new Set([id]));
        setSelectedNodeId?.(id);
      },
      [
        connections,
        generateId,
        node.id,
        node.width,
        node.x,
        node.y,
        nodes,
        setConnections,
        setNodes,
        setSelectedNodeId,
        setSelectedNodeIds,
        updateNode,
      ],
    );

    const ensureImageInfoJsonLinked = useCallback(() => {
      if (!nodes || !setNodes || !setConnections || !generateId) return;
      if (isVideoNode) return;
      const result = createLinkedImageInfoJsonNode({
        source: node,
        nodes,
        generateId,
        setNodes,
        setConnections,
        setSelectedNodeId,
        setSelectedNodeIds,
      });
      if (!result.ok) {
        showAppToast("error", result.error);
        return;
      }
      showAppToast("info", "开始转换为 JSON...");
    }, [
      generateId,
      isVideoNode,
      node,
      nodes,
      setConnections,
      setNodes,
      setSelectedNodeId,
      setSelectedNodeIds,
    ]);

    /** 去除背景：创建或复用 fal-rembg（火山主体分割在节点内「模型选择」切换） */
    const ensureRembgLinked = useCallback(() => {
      if (!nodes || !setNodes || !setConnections || !generateId || !updateNode)
        return;
      if (isVideoNode) return;
      const conns = connections || [];
      const allNodes = nodes || [];
      const isDefaultEdge = (c: Connection) =>
        !c.inputType || c.inputType === "default";
      const existing = conns.find(
        (c) =>
          c.from === node.id &&
          isDefaultEdge(c) &&
          allNodes.find((n) => n.id === c.to)?.type === "fal-rembg",
      );

      const defaults: Record<string, unknown> = {
        rembgProvider: "fal",
        rembgCropToBbox: false,
      };

      if (existing) {
        const targetId = existing.to;
        const target = allNodes.find((n) => n.id === targetId);
        const prevSt = (target?.settings || {}) as Record<string, unknown>;
        const hasResult = Boolean(String(target?.content || "").trim());
        updateNode(targetId, {
          nodeName: "去除背景",
          settings: {
            ...prevSt,
            rembgProvider: prevSt.rembgProvider ?? "fal",
            rembgCropToBbox: prevSt.rembgCropToBbox ?? false,
          },
          ...(hasResult
            ? {}
            : {
                width: 250,
                height: 250,
              }),
        });
        setSelectedNodeId?.(targetId);
        return;
      }

      const id = generateId();
      const right = node.x + (node.width || 300) + 88;
      const child = createNode(
        id,
        "fal-rembg",
        right,
        node.y,
        "去除背景",
        defaults,
        allNodes,
      );
      child.width = 250;
      child.height = 250;
      setNodes((prev) => [...prev, child]);
      setConnections((prev) => [
        ...prev,
        { id: generateId(), from: node.id, to: id },
      ]);
      setSelectedNodeId?.(id);
    }, [
      connections,
      generateId,
      isVideoNode,
      node.id,
      node.width,
      node.x,
      node.y,
      nodes,
      setConnections,
      setNodes,
      setSelectedNodeId,
      updateNode,
    ]);

    const [isAnglePanelOpen, setIsAnglePanelOpen] = useState(false);
    const [isCropSelectMode, setIsCropSelectMode] = useState(false);
    const [isMarkerMode, setIsMarkerMode] = useState(false);
    const [isAnnotationOpen, setIsAnnotationOpen] = useState(false);
    const [isMarkerEditOpen, setIsMarkerEditOpen] = useState(false);
    const [isLightPanelOpen, setIsLightPanelOpen] = useState(false);
    const [isPortraitTexturePanelOpen, setIsPortraitTexturePanelOpen] = useState(false);
    const [isFaceRetouchOpen, setIsFaceRetouchOpen] = useState(false);
    const [isMoodAdjustPanelOpen, setIsMoodAdjustPanelOpen] = useState(false);
    const [moodDetectUi, setMoodDetectUi] = useState({ analyzing: false, picking: false });
    useEffect(() => {
      if (!isMoodAdjustPanelOpen) setMoodDetectUi(prev =>
        prev.analyzing || prev.picking ? { analyzing: false, picking: false } : prev);
    }, [isMoodAdjustPanelOpen]);
    const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
    const [editingMarkerSnapshot, setEditingMarkerSnapshot] =
      useState<ImageMarker | null>(null);
    const [optimisticMarkers, setOptimisticMarkers] = useState<
      ImageMarker[] | null
    >(null);
    const [genPreviewContainerSize, setGenPreviewContainerSize] = useState({
      width: 0,
      height: 0,
    });
    const [toolOriginalUrl, setToolOriginalUrl] = useState<string | null>(null);
    const [toolOriginalDims, setToolOriginalDims] = useState<{
      w: number;
      h: number;
    } | null>(null);
    const toolOriginalObjectUrlRef = useRef<string | null>(null);

    /** 橡皮擦涂抹：OSS 公网原图优先，其次工具态原图 / 当前预览（避免再解一份缩略图） */
    const eraserPaintImageUrl = useMemo(() => {
      const oss = getGenNodeOssOriginalUrl(node);
      if (
        typeof oss === "string" &&
        oss.trim() &&
        !/\/thumbnails\//i.test(oss)
      ) {
        return oss.trim();
      }
      const fromTool = toolOriginalUrl?.trim();
      if (fromTool) return fromTool;
      const fromImg =
        typeof compactGenImgSrc === "string" && compactGenImgSrc.trim()
          ? compactGenImgSrc.trim()
          : "";
      if (fromImg) return fromImg;
      return typeof node.content === "string" ? node.content.trim() : "";
    }, [toolOriginalUrl, compactGenImgSrc, node]);

    const {
      isEraserToolOpen,
      setIsEraserToolOpen,
      isEraserPainting,
      setIsEraserPainting,
      setEraserMaskBlob,
      setEraserSaveMeta,
      eraserMarkPreset,
      eraserBrushWidth,
      toggleEraser,
      eraserToolbarApi,
    } = useGenMediaEraserTool({
      node,
      updateNode,
      setNodes,
      setConnections,
      generateId,
      setSelectedNodeId,
      apiConfigs,
      globalApiKey,
      nodes,
      isDark,
      paintImageUrl: eraserPaintImageUrl,
      activeDropdown,
      setActiveDropdown,
    });

    type MediaToolExcept =
      | "angle"
      | "crop"
      | "marker"
      | "annotation"
      | "eraser"
      | "relight"
      | "portraitTexture"
      | "faceRetouch"
      | "moodAdjust"
      | "colorAdjust"
      | "lut"
      | "panorama"
      | "gridSplit"
      | "freeSplit"
      | "layerSplit"
      | "expand"
      | "xianyiRembg"
      | "textEdit"
      | "moveObject"
      | "imageInfoJson"
      | "rembg"
      | "videoDepth"
      | "imageDepth"
      | "nb3Dense"
      | "imageCutout"
      | "jimengCutout"
      | "jimengInterpolation"
      | "jimengRecreate"
      | "jimengPromotion"
      | "videoAspectCrop"
      | "videoTrim"
      | "videoReverse"
      | "videoExtractAudio"
      | "videoCompress"
      | "videoToGif";
    const closeSiblingMediaToolsRef = useRef<
      (except?: MediaToolExcept) => void
    >(() => {});

    const genMediaLiveDisplayUrl =
      (typeof compactGenImgSrc === "string" && compactGenImgSrc.trim()) ||
      (typeof node.content === "string" ? node.content.trim() : "") ||
      "";

    const [isVideoDepthDialogOpen, setIsVideoDepthDialogOpen] = useState(false);
    const [isImageDepthProcessing, setIsImageDepthProcessing] = useState(false);
    const [isImageCutoutOpen, setIsImageCutoutOpen] = useState(false);
    const [isJimengCutoutOpen, setIsJimengCutoutOpen] = useState(false);
    const [isJimengInterpolationOpen, setIsJimengInterpolationOpen] = useState(false);
    const [isJimengRecreateOpen, setIsJimengRecreateOpen] = useState(false);
    const [isJimengPromotionOpen, setIsJimengPromotionOpen] = useState(false);
    const promotionTaskId = samplePromotionTask(node);
    const [isVideoAspectCropOpen, setIsVideoAspectCropOpen] = useState(false);
    const [isVideoTrimOpen, setIsVideoTrimOpen] = useState(false);
    const [isCustomFrameCaptureOpen, setIsCustomFrameCaptureOpen] = useState(false);
    useEffect(() => {
      if (!isGenMediaNodeSelected) setIsCustomFrameCaptureOpen(false);
    }, [isGenMediaNodeSelected]);
    const [isVideoReverseOpen, setIsVideoReverseOpen] = useState(false);
    const [isVideoExtractAudioOpen, setIsVideoExtractAudioOpen] = useState(false);
    const [isVideoCompressOpen, setIsVideoCompressOpen] = useState(false);
    const [isVideoToGifOpen, setIsVideoToGifOpen] = useState(false);

    const {
      isColorAdjustPanelOpen,
      setIsColorAdjustPanelOpen,
      isLutColorPanelOpen,
      setIsLutColorPanelOpen,
      isPanoramaPanelOpen,
      setIsPanoramaPanelOpen,
      anyGradeToolOpen,
      gradeSourceUrl,
      gradeSourceLoading,
      lutPreviewImageUrls,
      lutVideoPreviewLoading,
      handleLutApplyVideo,
      closeAllGradeTools,
      toggleColorAdjust,
      toggleLut,
      togglePanorama,
      handleColorAdjustApply,
      handleLutApply,
      handlePanoramaExport,
      colorAdjustSavedParams,
      lutSavedState,
    } = useGenMediaGradeTools({
      node,
      updateNode,
      setNodes,
      generateId,
      liveDisplayUrl: genMediaLiveDisplayUrl,
      liveVideoUrl:
        (typeof compactGenVideoPlaybackSrc === "string" &&
          compactGenVideoPlaybackSrc.trim()) ||
        genMediaLiveDisplayUrl,
      isVideoNode,
      nodes,
      setSelectedNodeId,
      onOpenTool: (tool) => {
        closeSiblingMediaToolsRef.current(tool);
        closeCompactWidgetPromptPanel();
      },
    });

    const {
      isGridSplitModalOpen,
      gridSplitSourceUrl,
      isFreeSplitModalOpen,
      freeSplitSourceUrl,
      anySplitToolOpen,
      closeAllSplitTools,
      openGridSplit,
      quickGridSplit,
      openFreeSplit,
      handleGridSplitConfirm,
      handleFreeSplitConfirm,
      setIsGridSplitModalOpen,
      setIsFreeSplitModalOpen,
      setGridSplitSourceUrl,
      setFreeSplitSourceUrl,
    } = useGenMediaSplitTools({
      node,
      updateNode,
      setNodes,
      nodes,
      generateId,
      liveDisplayUrl: genMediaLiveDisplayUrl,
      naturalSize:
        toolOriginalDims?.w && toolOriginalDims?.h
          ? { width: toolOriginalDims.w, height: toolOriginalDims.h }
          : compactSingleImageDims?.w && compactSingleImageDims?.h
            ? {
                width: compactSingleImageDims.w,
                height: compactSingleImageDims.h,
              }
            : undefined,
      onOpenTool: (tool) => {
        closeSiblingMediaToolsRef.current(tool);
        closeCompactWidgetPromptPanel();
      },
    });

    const layerSplit = useLayerSplit({
      node,
      isImage: !isVideoNode,
      nodes,
      setNodes,
      setConnections,
      documentSession,
      setHistory,
      generateId,
      setCroppingNodeId,
      resolveImageUrl: async () => {
        const resolved = await resolveGenMediaToolOriginalUrl(
          node,
          genMediaLiveDisplayUrl,
        );
        return String(resolved.url || genMediaLiveDisplayUrl || "").trim();
      },
      naturalSize:
        toolOriginalDims?.w && toolOriginalDims?.h
          ? { width: toolOriginalDims.w, height: toolOriginalDims.h }
          : undefined,
    });

    const {
      expandModalOpen,
      expandModalImageUrl,
      expandImageConfigs,
      isXianyiRembgProcessing,
      openExpand,
      closeExpand,
      runXianyiRembg,
      handleExpandStartGenerate,
    } = useGenMediaExpandTools({
      documentSession,
      node,
      updateNode,
      setNodes,
      setConnections,
      setSelectedNodeId,
      setSelectedNodeIds,
      nodes,
      generateId,
      apiConfigs: catalogExpandImageConfigs?.length ? catalogExpandImageConfigs : apiConfigs,
      liveDisplayUrl: genMediaLiveDisplayUrl,
      runExpandImage,
      setHistory,
      setCroppingNodeId,
      setActiveDropdown,
      onOpenExpand: () => {
        closeSiblingMediaToolsRef.current("expand");
        closeCompactWidgetPromptPanel();
      },
    });

    const { isNb3DenseProcessing, runNb3Dense } = useGenMediaNb3DenseTool({
      node,
      updateNode,
      setNodes,
      setConnections,
      nodes,
      globalApiKey,
      liveDisplayUrl: genMediaLiveDisplayUrl,
      generateId,
      setHistory,
      onBeforeRun: () => {
        closeSiblingMediaToolsRef.current("nb3Dense");
        closeCompactWidgetPromptPanel();
      },
    });

    const {
      isTextEditPanelOpen,
      setIsTextEditPanelOpen,
      isMoveObjectPanelOpen,
      setIsMoveObjectPanelOpen,
      anyInstructionToolOpen,
      instructionSourceUrl,
      instructionNaturalSize,
      hasSelfTextEditData,
      hasSelfMoveObjectData,
      closeAllInstructionTools,
      toggleTextEdit,
      toggleMoveObject,
      handleTextEditStateChange,
      clearTextEditSaved,
      handleTextEditGenerated,
      handleMoveObjectConfirmed,
    } = useGenMediaTextMoveTools({
      node,
      updateNode,
      setNodes,
      setConnections,
      setSelectedNodeId,
      generateId,
      liveDisplayUrl: genMediaLiveDisplayUrl,
      apiConfigs,
      globalApiKey,
      onOpenTool: (tool) => {
        closeSiblingMediaToolsRef.current(tool);
        closeCompactWidgetPromptPanel();
      },
    });

    const {
      isExtractingFrames,
      extractFirstLastFrames,
      extractFirstFrame,
      extractLastFrame,
    } =
      useGenMediaVideoFrameExtract({
        node,
        livePlaybackUrl:
          (typeof compactGenVideoPlaybackSrc === "string" &&
            compactGenVideoPlaybackSrc.trim()) ||
          genMediaLiveDisplayUrl,
        setNodes,
        setSelectedNodeId,
        generateId,
        nodes,
      });

    /** 卸载时释放工具态 blob，避免本地缓存模式下原图 ObjectURL 滞留 */
    useEffect(() => {
      return () => {
        if (toolOriginalObjectUrlRef.current) {
          try {
            URL.revokeObjectURL(toolOriginalObjectUrlRef.current);
          } catch {
            /* ignore */
          }
          toolOriginalObjectUrlRef.current = null;
        }
      };
    }, []);

    const nodeMarkers = node.markers || [];
    const markers = optimisticMarkers ?? nodeMarkers;

    /** 标记保存后：每次新建下游绘画节点并打开其提示词面板（缩略条显示文字标记标签） */
    const createDownstreamGenImageForMarkers = useCallback((overrideMarkers?: ImageMarker[]) => {
      if (!setNodes || !setConnections || !generateId) return;
      const conns = connections || [];
      const isDefaultEdge = (c: { inputType?: string }) =>
        !c.inputType || c.inputType === "default";
      const outbound = conns.filter(
        (c) => c.from === node.id && isDefaultEdge(c),
      ).length;
      const newId = generateId();
      const connId = generateId();
      const gap = 80;
      const nx = node.x + node.width + gap;
      const ny = node.y + outbound * 48;
      const snapshotMarkers = [
        ...(overrideMarkers && overrideMarkers.length > 0
          ? overrideMarkers
          : markers.length > 0
            ? markers
            : node.markers || []),
      ];
      setNodes((prev) => {
        const child = createNode(
          newId,
          "gen-image",
          nx,
          ny,
          undefined,
          undefined,
          prev,
        );
        return [
          ...prev,
          {
            ...child,
            markers: snapshotMarkers,
            settings: withIsolatedToolDispatchSettings(child.settings, {}),
          },
        ];
      });
      setConnections((prev) => [
        ...prev,
        { id: connId, from: node.id, to: newId },
      ]);
      requestCompactGenPromptAutoOpen(newId);
      setSelectedNodeId?.(newId);
    }, [
      node.x,
      node.y,
      node.width,
      node.id,
      node.markers,
      markers,
      connections,
      setNodes,
      setConnections,
      generateId,
      setSelectedNodeId,
    ]);

    const handleMarkerSaveCommit = useCallback((savedMarkers?: ImageMarker[]) => {
      // 每次对勾都新建下游，不复用已有绘画节点；保持标记模式以便连续发送
      queueMicrotask(() => createDownstreamGenImageForMarkers(savedMarkers));
    }, [createDownstreamGenImageForMarkers]);

    const handleMarkerExitMode = useCallback(() => {
      setIsMarkerMode(false);
      setIsMarkerEditOpen(false);
      setEditingMarkerId(null);
      setEditingMarkerSnapshot(null);
    }, []);
    const handleMarkersChange = useCallback(
      (newMarkers: ImageMarker[]) => {
        setOptimisticMarkers(newMarkers);
        updateNode(node.id, { markers: newMarkers });
      },
      [node.id, updateNode],
    );
    useEffect(() => {
      if (optimisticMarkers == null) return;
      // 轻量比对，避免 JSON.stringify 大对象造成短时分配尖峰
      const synced =
        optimisticMarkers.length === nodeMarkers.length &&
        optimisticMarkers.every((m) => {
          const n = nodeMarkers.find((nm) => nm.id === m.id);
          if (!n) return false;
          return (
            n.x === m.x &&
            n.y === m.y &&
            n.radius === m.radius &&
            n.label === m.label &&
            n.activeLevel === m.activeLevel &&
            n.mainLabel === m.mainLabel &&
            n.partLabel === m.partLabel &&
            n.detailLabel === m.detailLabel &&
            n.isAnalyzing === m.isAnalyzing
          );
        });
      if (synced) setOptimisticMarkers(null);
    }, [nodeMarkers, optimisticMarkers]);

    const handleMarkerEdit = useCallback((marker: ImageMarker) => {
      setEditingMarkerId(marker.id);
      setEditingMarkerSnapshot(marker);
      setIsMarkerEditOpen(true);
    }, []);

    const handleMarkerSave = useCallback(
      (updatedMarker: ImageMarker) => {
        const exists = markers.some((m) => m.id === updatedMarker.id);
        const updatedMarkers = exists
          ? markers.map((m) =>
              m.id === updatedMarker.id ? { ...m, ...updatedMarker } : m,
            )
          : [...markers, updatedMarker];
        handleMarkersChange(updatedMarkers);
        setEditingMarkerSnapshot((prev) =>
          prev?.id === updatedMarker.id ? { ...prev, ...updatedMarker } : prev,
        );
      },
      [markers, handleMarkersChange],
    );

    const handleMarkerLevelChange = useCallback(
      (level: MarkerLevel) => {
        if (!editingMarkerId) return;
        const updatedMarkers = markers.map((m) => {
          if (m.id !== editingMarkerId) return m;
          let newLabel = m.label;
          if (level === "main") {
            newLabel = m.mainLabel || node.nodeName || "图片";
          } else if (level === "part") {
            newLabel = m.partLabel || "部件";
          } else if (level === "detail") {
            newLabel = m.detailLabel || "细节";
          }
          return { ...m, activeLevel: level, label: newLabel };
        });
        handleMarkersChange(updatedMarkers);
      },
      [editingMarkerId, markers, handleMarkersChange, node.nodeName],
    );

    const isHighlighted = Boolean(
      (node.settings as Record<string, unknown> | undefined)?.highlighted,
    );

    const hasCanvasNode = useMemo(() => {
      if (!nodes || !connections) return false;
      return nodes.some(
        (n) =>
          n.type === "canvas-node" &&
          connections.some((c) => c.from === node.id && c.to === n.id),
      );
    }, [node.id, nodes, connections]);

    const canvasSourceImageUrl = useMemo(() => {
      const fromTool = toolOriginalUrl?.trim();
      if (fromTool) return fromTool;
      const oss = getGenNodeOssOriginalUrl(node);
      if (typeof oss === "string" && oss.trim()) return oss.trim();
      const fromImg =
        typeof compactGenImgSrc === "string" && compactGenImgSrc.trim()
          ? compactGenImgSrc.trim()
          : "";
      if (fromImg) return fromImg;
      return typeof node.content === "string" ? node.content.trim() : "";
    }, [toolOriginalUrl, node, compactGenImgSrc]);

    const multiAngleConfig: MultiAngleConfig = (node.settings
      ?.multiAngle as MultiAngleConfig) || {
      rotation: 60,
      tilt: 35,
      scale: 1,
      isActive: false,
      viewMode: "subject",
      angleProtocol: "wavespeed-v1",
    };

    const genAnglePreviewUrl = useMemo(() => {
      // 角度立方体贴图优先缩略/紧凑预览，避免一打开就拉全分辨率原图
      const fromImg =
        typeof compactGenImgSrc === "string" && compactGenImgSrc.trim()
          ? compactGenImgSrc.trim()
          : "";
      if (fromImg) return fromImg;
      const content =
        typeof node.content === "string" ? node.content.trim() : "";
      if (content && /\/thumbnails\//i.test(content)) return content;
      const fromTool = toolOriginalUrl?.trim();
      if (fromTool) return fromTool;
      const oss = getGenNodeOssOriginalUrl(node);
      if (typeof oss === "string" && oss.trim()) return oss.trim();
      return content;
    }, [toolOriginalUrl, compactGenImgSrc, node]);

    const handleMultiAngleChange = useCallback(
      (config: MultiAngleConfig) => {
        updateNode(node.id, {
          settings: {
            ...node.settings,
            multiAngle: config,
          },
        });
      },
      [node.id, node.settings, updateNode],
    );

    /** 角度发送：每次新建下游绘画节点，并把当前角度快照写入新节点（不复用已有绘画节点） */
    const createDownstreamGenImageForAngle = useCallback(
      (config: MultiAngleConfig) => {
        if (!setNodes || !setConnections || !generateId) return;
        const newId = generateId();
        const connId = generateId();
        const gap = 80;
        const outbound = (connections || []).filter(
          (c) =>
            c.from === node.id && (!c.inputType || c.inputType === "default"),
        ).length;
        const nx = node.x + node.width + gap;
        const ny = node.y + outbound * 48;
        setNodes((prev) => {
          const child = createNode(
            newId,
            "gen-image",
            nx,
            ny,
            undefined,
            undefined,
            prev,
          );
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
        setConnections((prev) => [
          ...prev,
          { id: connId, from: node.id, to: newId },
        ]);
        requestCompactGenPromptAutoOpen(newId);
        setSelectedNodeId?.(newId);
      },
      [
        node.x,
        node.y,
        node.width,
        node.id,
        connections,
        setNodes,
        setConnections,
        generateId,
        setSelectedNodeId,
      ],
    );

    const handleMultiAngleConfirm = useCallback(
      (config: MultiAngleConfig) => {
        // 本节点只保留参数供再次打开面板微调；激活态交给新建的下游绘画节点
        const retained = { ...config, isActive: false };
        updateNode(node.id, {
          settings: {
            ...node.settings,
            multiAngle: retained,
          },
        });
        window.dispatchEvent(
          new CustomEvent("multiAngleUpdated", {
            detail: { nodeId: node.id, config: retained },
          }),
        );
        setIsAnglePanelOpen(false);
        queueMicrotask(() =>
          createDownstreamGenImageForAngle({ ...config, isActive: true }),
        );
      },
      [node.id, node.settings, updateNode, createDownstreamGenImageForAngle],
    );

    const needsToolOriginalPixels =
      !isVideoNode &&
      (isCropSelectMode ||
        isAnnotationOpen ||
        isEraserToolOpen ||
        isEraserPainting ||
        isLightPanelOpen ||
        anyGradeToolOpen ||
        anySplitToolOpen ||
        expandModalOpen ||
        anyInstructionToolOpen ||
        layerSplit.isActive ||
        layerSplit.isSubmitting ||
        isVideoAspectCropOpen);

    const closeSiblingMediaTools = useCallback(
      (except?: MediaToolExcept) => {
        if (except !== "angle") setIsAnglePanelOpen(false);
        if (except !== "crop") setIsCropSelectMode(false);
        if (except !== "marker") {
          setIsMarkerMode(false);
          setIsMarkerEditOpen(false);
          setEditingMarkerId(null);
          setEditingMarkerSnapshot(null);
        }
        if (except !== "annotation") setIsAnnotationOpen(false);
        if (except !== "eraser") {
          setIsEraserToolOpen(false);
          setIsEraserPainting(false);
          setEraserMaskBlob(null);
          setEraserSaveMeta({ ...DEFAULT_ERASER_SAVE_META });
        }
        if (except !== "relight") setIsLightPanelOpen(false);
        if (except !== "moodAdjust") setIsMoodAdjustPanelOpen(false);
        if (except !== "faceRetouch") setIsFaceRetouchOpen(false);
        if (
          except !== "colorAdjust" &&
          except !== "lut" &&
          except !== "panorama"
        ) {
          closeAllGradeTools();
        } else {
          if (except !== "colorAdjust") setIsColorAdjustPanelOpen(false);
          if (except !== "lut") setIsLutColorPanelOpen(false);
          if (except !== "panorama") setIsPanoramaPanelOpen(false);
        }
        if (except !== "gridSplit" && except !== "freeSplit") {
          closeAllSplitTools();
        } else {
          if (except !== "gridSplit") {
            setIsGridSplitModalOpen(false);
            setGridSplitSourceUrl("");
          }
          if (except !== "freeSplit") {
            setIsFreeSplitModalOpen(false);
            setFreeSplitSourceUrl("");
          }
        }
        if (except !== "expand") {
          closeExpand();
        }
        if (except !== "layerSplit") {
          layerSplit.exit();
        }
        if (except !== "textEdit" && except !== "moveObject") {
          closeAllInstructionTools();
        } else {
          if (except !== "textEdit") setIsTextEditPanelOpen(false);
          if (except !== "moveObject") setIsMoveObjectPanelOpen(false);
        }
        if (except !== "videoDepth") setIsVideoDepthDialogOpen(false);
        setIsCustomFrameCaptureOpen(false);
        if (except !== "videoAspectCrop") setIsVideoAspectCropOpen(false);
        if (except !== "videoTrim") setIsVideoTrimOpen(false);
        if (except !== "videoReverse") setIsVideoReverseOpen(false);
        if (except !== "videoExtractAudio") setIsVideoExtractAudioOpen(false);
        if (except !== "videoCompress") setIsVideoCompressOpen(false);
        if (except !== "videoToGif") setIsVideoToGifOpen(false);
        if (except !== "imageCutout") setIsImageCutoutOpen(false);
        if (except !== "jimengCutout") setIsJimengCutoutOpen(false);
        if (except !== "jimengInterpolation") setIsJimengInterpolationOpen(false);
        if (except !== "jimengRecreate") setIsJimengRecreateOpen(false);
        if (except !== "jimengPromotion") setIsJimengPromotionOpen(false);
      },
      [
        setIsEraserToolOpen,
        setIsEraserPainting,
        setEraserMaskBlob,
        setEraserSaveMeta,
        closeAllGradeTools,
        setIsColorAdjustPanelOpen,
        setIsLutColorPanelOpen,
        setIsPanoramaPanelOpen,
        closeAllSplitTools,
        setIsGridSplitModalOpen,
        setGridSplitSourceUrl,
        setIsFreeSplitModalOpen,
        setFreeSplitSourceUrl,
        closeExpand,
        layerSplit.exit,
        closeAllInstructionTools,
        setIsTextEditPanelOpen,
        setIsMoveObjectPanelOpen,
      ],
    );
    closeSiblingMediaToolsRef.current = closeSiblingMediaTools;

    const handleToggleAnglePanel = useCallback(() => {
      setIsAnglePanelOpen((open) => {
        const next = !open;
        if (next) {
          closeSiblingMediaTools("angle");
          closeCompactWidgetPromptPanel();
        }
        return next;
      });
    }, [closeSiblingMediaTools, closeCompactWidgetPromptPanel]);

    const handleToggleCropSelect = useCallback(() => {
      setIsCropSelectMode((open) => {
        const next = !open;
        if (next) {
          closeSiblingMediaTools("crop");
        }
        return next;
      });
    }, [closeSiblingMediaTools]);

    const handleToggleMarkerMode = useCallback(() => {
      if (isVideoNode) return;
      const next = !isMarkerMode;
      if (next) {
        closeSiblingMediaTools("marker");
        // 标记模式：收起下方提示词面板，专注打点/分析
        closeCompactWidgetPromptPanel();
        setIsMarkerMode(true);
      } else {
        setIsMarkerMode(false);
        setIsMarkerEditOpen(false);
        setEditingMarkerId(null);
        setEditingMarkerSnapshot(null);
      }
    }, [
      isVideoNode,
      isMarkerMode,
      closeCompactWidgetPromptPanel,
      closeSiblingMediaTools,
    ]);

    const handleToggleAnnotation = useCallback(() => {
      if (isVideoNode) return;
      if (isAnnotationOpen) {
        setIsAnnotationOpen(false);
        return;
      }
      closeSiblingMediaTools("annotation");
      closeCompactWidgetPromptPanel();
      setIsAnnotationOpen(true);
    }, [
      isVideoNode,
      isAnnotationOpen,
      closeSiblingMediaTools,
      closeCompactWidgetPromptPanel,
    ]);

    const handleToggleEraser = useCallback(() => {
      if (isVideoNode) return;
      if (!isEraserToolOpen) {
        closeSiblingMediaTools("eraser");
        closeCompactWidgetPromptPanel();
      }
      toggleEraser();
    }, [
      isVideoNode,
      isEraserToolOpen,
      closeSiblingMediaTools,
      closeCompactWidgetPromptPanel,
      toggleEraser,
    ]);

    const lightingSettings: LightingSettings = (node.settings
      ?.lighting as LightingSettings) || {
      direction: "front",
      hardness: "soft",
      brightness: 50,
      color: "#fffdf8",
      colorTemperature: 5600,
      rimLight: true,
      isActive: false,
    };

    const handleLightingChange = useCallback(
      (settings: LightingSettings) => {
        updateNode(node.id, {
          settings: {
            ...node.settings,
            lighting: settings,
          },
        });
      },
      [node.id, node.settings, updateNode],
    );

    /** 主动关闭重打光：清 isActive，本节点缩略条隐藏灯光芯片 */
    const dismissLightPanel = useCallback(() => {
      const current =
        (node.settings?.lighting as LightingSettings | undefined) ||
        lightingSettings;
      if (current.isActive) {
        updateNode(node.id, {
          settings: {
            ...node.settings,
            lighting: { ...current, isActive: false },
          },
        });
        setShowLightingPreview(false);
      }
      setIsLightPanelOpen(false);
    }, [node.id, node.settings, lightingSettings, updateNode]);

    const handleTogglePortraitTexturePanel = useCallback(() => {
      if (isVideoNode) return;
      if (!isPortraitTexturePanelOpen) {
        closeSiblingMediaTools("portraitTexture");
        closeCompactWidgetPromptPanel();
        setIsPortraitTexturePanelOpen(true);
      } else {
        setIsPortraitTexturePanelOpen(false);
      }
    }, [
      isVideoNode,
      isPortraitTexturePanelOpen,
      closeSiblingMediaTools,
      closeCompactWidgetPromptPanel,
    ]);

    const handleToggleFaceRetouch = useCallback(() => {
      if (isVideoNode) return;
      if (!isFaceRetouchOpen) {
        closeSiblingMediaTools("faceRetouch");
        closeCompactWidgetPromptPanel();
        setIsFaceRetouchOpen(true);
      } else {
        setIsFaceRetouchOpen(false);
      }
    }, [
      isVideoNode,
      isFaceRetouchOpen,
      closeSiblingMediaTools,
      closeCompactWidgetPromptPanel,
    ]);

    const handleToggleMoodAdjustPanel = useCallback(() => {
      if (isVideoNode) return;
      if (!isMoodAdjustPanelOpen) {
        closeSiblingMediaTools("moodAdjust");
        closeCompactWidgetPromptPanel();
        setIsMoodAdjustPanelOpen(true);
      } else {
        setIsMoodAdjustPanelOpen(false);
      }
    }, [
      isVideoNode,
      isMoodAdjustPanelOpen,
      closeSiblingMediaTools,
      closeCompactWidgetPromptPanel,
    ]);

    const createDownstreamGenImageForPortraitTexture = useCallback(
      (settings: PortraitTextureSettings) => {
        if (!setNodes || !setConnections || !generateId) return;
        const newId = generateId();
        const connId = generateId();
        const gap = 80;
        const outbound = (connections || []).filter(
          (c) =>
            c.from === node.id && (!c.inputType || c.inputType === "default"),
        ).length;
        const nx = node.x + node.width + gap;
        const ny = node.y + outbound * 48;
        setNodes((prev) => {
          const child = createNode(
            newId,
            "gen-image",
            nx,
            ny,
            undefined,
            undefined,
            prev,
          );
          return [
            ...prev,
            {
              ...child,
              nodeName: PORTRAIT_TEXTURE_NODE_NAME,
              settings: withIsolatedToolDispatchSettings(child.settings, {
                portraitTexture: { ...settings, isActive: true },
              }),
            },
          ];
        });
        setConnections((prev) => [
          ...prev,
          { id: connId, from: node.id, to: newId },
        ]);
        requestCompactGenPromptAutoOpen(newId);
        setSelectedNodeId?.(newId);
      },
      [
        node.x,
        node.y,
        node.width,
        node.id,
        connections,
        setNodes,
        setConnections,
        generateId,
        setSelectedNodeId,
      ],
    );

    const createDownstreamGenImageForMoodAdjust = useCallback(
      (settings: MoodAdjustSettings) => {
        if (!setNodes || !setConnections || !generateId) return;
        const newId = generateId();
        const connId = generateId();
        const gap = 80;
        const outbound = (connections || []).filter(
          (c) =>
            c.from === node.id && (!c.inputType || c.inputType === "default"),
        ).length;
        const nx = node.x + node.width + gap;
        const ny = node.y + outbound * 48;
        setNodes((prev) => {
          const child = createNode(
            newId,
            "gen-image",
            nx,
            ny,
            undefined,
            undefined,
            prev,
          );
          return [
            ...prev,
            {
              ...child,
              nodeName: MOOD_ADJUST_NODE_NAME,
              settings: withIsolatedToolDispatchSettings(child.settings, {
                moodAdjust: { ...settings, isActive: true },
              }),
            },
          ];
        });
        setConnections((prev) => [
          ...prev,
          { id: connId, from: node.id, to: newId },
        ]);
        requestCompactGenPromptAutoOpen(newId);
        setSelectedNodeId?.(newId);
      },
      [
        node.x,
        node.y,
        node.width,
        node.id,
        connections,
        setNodes,
        setConnections,
        generateId,
        setSelectedNodeId,
      ],
    );

    const handleToggleLightPanel = useCallback(() => {
      if (isVideoNode) return;
      if (!isLightPanelOpen) {
        // 勿在 setState updater 内改父组件状态（会触发 setState-during-render）
        closeSiblingMediaTools("relight");
        closeCompactWidgetPromptPanel();
        setIsLightPanelOpen(true);
      } else {
        dismissLightPanel();
      }
    }, [
      isVideoNode,
      isLightPanelOpen,
      closeSiblingMediaTools,
      closeCompactWidgetPromptPanel,
      dismissLightPanel,
    ]);

    useEffect(() => {
      const sett = (node.settings || {}) as Record<string, unknown>;
      const isOn = Boolean(sett.relightToolActive);
      if (isLightPanelOpen && !isVideoNode && !isOn) {
        updateNode(node.id, {
          settings: { ...node.settings, relightToolActive: true },
        });
      } else if ((!isLightPanelOpen || isVideoNode) && isOn) {
        updateNode(node.id, {
          settings: { relightToolActive: undefined },
        });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLightPanelOpen, isVideoNode, node.id]);

    /** 重打光发送：每次新建下游绘画节点，并把灯光快照写入新节点（对齐角度发送） */
    const createDownstreamGenImageForLighting = useCallback(
      (settings: LightingSettings) => {
        if (!setNodes || !setConnections || !generateId) return;
        const newId = generateId();
        const connId = generateId();
        const gap = 80;
        const outbound = (connections || []).filter(
          (c) =>
            c.from === node.id && (!c.inputType || c.inputType === "default"),
        ).length;
        const nx = node.x + node.width + gap;
        const ny = node.y + outbound * 48;
        setNodes((prev) => {
          const child = createNode(
            newId,
            "gen-image",
            nx,
            ny,
            undefined,
            undefined,
            prev,
          );
          return [
            ...prev,
            {
              ...child,
              settings: withIsolatedToolDispatchSettings(child.settings, {
                lighting: { ...settings, isActive: true },
              }),
            },
          ];
        });
        setConnections((prev) => [
          ...prev,
          { id: connId, from: node.id, to: newId },
        ]);
        requestCompactGenPromptAutoOpen(newId);
        setSelectedNodeId?.(newId);
      },
      [
        node.x,
        node.y,
        node.width,
        node.id,
        connections,
        setNodes,
        setConnections,
        generateId,
        setSelectedNodeId,
      ],
    );

    useEffect(() => {
      if (!isMarkerMode) return;
      if (compactWidgetPromptOpen) {
        closeCompactWidgetPromptPanel();
      }
    }, [isMarkerMode, compactWidgetPromptOpen, closeCompactWidgetPromptPanel]);

    const handleOpenCanvas = useCallback(() => {
      if (
        !nodes ||
        !connections ||
        !setNodes ||
        !setConnections ||
        !setSelectedNodeId
      )
        return;
      const existingCanvasNode = nodes.find(
        (n) =>
          n.type === "canvas-node" &&
          connections.some((c) => c.from === node.id && c.to === n.id),
      );
      if (existingCanvasNode) {
        setSelectedNodeId(existingCanvasNode.id);
        return;
      }
      const canvasNodeId = generateId();
      const canvasNode = createNode(
        canvasNodeId,
        "canvas-node",
        node.x + node.width + 100,
        node.y,
        undefined,
        undefined,
        nodes,
      );
      const initialCanvasData: CanvasData = {
        strokes: [],
        maskStrokes: [],
        textElements: [],
        images: [],
        backgroundColor: "transparent",
        aspectRatio: "1:1",
        width: canvasNode.width,
        height: canvasNode.height,
        sourceImageUrl: canvasSourceImageUrl || undefined,
      };
      canvasNode.settings = {
        ...canvasNode.settings,
        canvasData: initialCanvasData,
      };
      setNodes((prev) => [...prev, canvasNode]);
      setConnections((prev) => [
        ...prev,
        { id: generateId(), from: node.id, to: canvasNodeId },
      ]);
      setSelectedNodeId(canvasNodeId);
    }, [
      node.id,
      node.x,
      node.y,
      node.width,
      nodes,
      connections,
      setNodes,
      setConnections,
      setSelectedNodeId,
      generateId,
      canvasSourceImageUrl,
    ]);

    const handleToggleHighlight = useCallback(() => {
      const settings = (node.settings || {}) as Record<string, unknown>;
      updateNode(node.id, {
        settings: { ...settings, highlighted: !settings.highlighted },
      });
    }, [node.id, node.settings, updateNode]);

    const handleImageDepth = useCallback(() => {
      if (!setNodes || isImageDepthProcessing || isVideoNode) return;
      setIsImageDepthProcessing(true);
    }, [setNodes, isImageDepthProcessing, isVideoNode]);

    const handleGenMediaToolSelect = useCallback(
      (id: GenMediaToolId) => {
        if (id === "canvas") {
          handleOpenCanvas();
          return;
        }
        if (id === "marker") {
          handleToggleMarkerMode();
          return;
        }
        if (id === "annotation") {
          handleToggleAnnotation();
          return;
        }
        if (id === "smartEdit") {
          closeSiblingMediaTools("annotation");
          closeCompactWidgetPromptPanel();
          openSmartEditFromNode(node);
          return;
        }
        if (id === "eraser") {
          handleToggleEraser();
          return;
        }
        if (id === "relight") {
          handleToggleLightPanel();
          return;
        }
        if (id === "portraitTexture") {
          handleTogglePortraitTexturePanel();
          return;
        }
        if (id === "faceRetouch") {
          handleToggleFaceRetouch();
          return;
        }
        if (id === "moodAdjust") {
          handleToggleMoodAdjustPanel();
          return;
        }
        if (id === "colorAdjust") {
          toggleColorAdjust();
          return;
        }
        if (id === "lut") {
          toggleLut();
          return;
        }
        if (id === "panorama") {
          togglePanorama();
          return;
        }
        if (id === "gridSplit") {
          void openGridSplit();
          return;
        }
        if (id === "freeSplit") {
          void openFreeSplit();
          return;
        }
        if (id === "expand") {
          if (expandModalOpen) {
            closeExpand();
          } else {
            void openExpand();
          }
          return;
        }
        if (id === "xianyiRembg") {
          closeSiblingMediaTools("xianyiRembg");
          closeCompactWidgetPromptPanel();
          void runXianyiRembg();
          return;
        }
        if (id === "textEdit") {
          toggleTextEdit();
          return;
        }
        if (id === "moveObject") {
          toggleMoveObject();
          return;
        }
        if (id === "imageInfoJson") {
          closeSiblingMediaTools("imageInfoJson");
          closeCompactWidgetPromptPanel();
          ensureImageInfoJsonLinked();
          return;
        }
        if (id === "rembg") {
          closeSiblingMediaTools("rembg");
          closeCompactWidgetPromptPanel();
          ensureRembgLinked();
          return;
        }
        if (id === "highlight") {
          handleToggleHighlight();
          return;
        }
        if (id === "videoDepth") {
          if (isVideoDepthDialogOpen) {
            setIsVideoDepthDialogOpen(false);
            return;
          }
          closeSiblingMediaTools("videoDepth");
          closeCompactWidgetPromptPanel();
          setIsVideoDepthDialogOpen(true);
          return;
        }
        if (id === "imageDepth") {
          closeSiblingMediaTools("imageDepth");
          closeCompactWidgetPromptPanel();
          void handleImageDepth();
          return;
        }
        if (id === "jimengCutout") {
          closeSiblingMediaTools("jimengCutout");
          setIsJimengCutoutOpen(open => !open);
          return;
        }
        if (id === "jimengInterpolation") {
          closeSiblingMediaTools("jimengInterpolation");
          closeCompactWidgetPromptPanel();
          setIsJimengInterpolationOpen(open => !open);
          return;
        }
        if (id === "jimengRecreate") {
          closeSiblingMediaTools("jimengRecreate");
          closeCompactWidgetPromptPanel();
          setIsJimengRecreateOpen(open => !open);
          return;
        }
        if (id === "imageCutout") {
          if (isImageCutoutOpen) {
            setIsImageCutoutOpen(false);
            return;
          }
          closeSiblingMediaTools("imageCutout");
          closeCompactWidgetPromptPanel();
          setIsImageCutoutOpen(true);
          return;
        }
        if (id === "videoAspectCrop") {
          if (isVideoAspectCropOpen) {
            setIsVideoAspectCropOpen(false);
            return;
          }
          closeSiblingMediaTools("videoAspectCrop");
          closeCompactWidgetPromptPanel();
          setIsVideoAspectCropOpen(true);
          return;
        }
        if (id === "videoTrim") {
          if (isVideoTrimOpen) {
            setIsVideoTrimOpen(false);
            return;
          }
          closeSiblingMediaTools("videoTrim");
          closeCompactWidgetPromptPanel();
          setIsVideoTrimOpen(true);
          return;
        }
        if (id === "videoReverse") {
          if (isVideoReverseOpen) {
            setIsVideoReverseOpen(false);
            return;
          }
          closeSiblingMediaTools("videoReverse");
          closeCompactWidgetPromptPanel();
          setIsVideoReverseOpen(true);
          return;
        }
        if (id === "videoExtractAudio") {
          if (isVideoExtractAudioOpen) {
            setIsVideoExtractAudioOpen(false);
            return;
          }
          closeSiblingMediaTools("videoExtractAudio");
          closeCompactWidgetPromptPanel();
          setIsVideoExtractAudioOpen(true);
          return;
        }
        if (id === "videoCompress") {
          if (isVideoCompressOpen) {
            setIsVideoCompressOpen(false);
            return;
          }
          closeSiblingMediaTools("videoCompress");
          closeCompactWidgetPromptPanel();
          setIsVideoCompressOpen(true);
          return;
        }
        if (id === "videoToGif") {
          if (isVideoToGifOpen) {
            setIsVideoToGifOpen(false);
            return;
          }
          closeSiblingMediaTools("videoToGif");
          closeCompactWidgetPromptPanel();
          setIsVideoToGifOpen(true);
        }
      },
      [
        handleOpenCanvas,
        handleToggleMarkerMode,
        handleToggleAnnotation,
        node,
        handleToggleEraser,
        handleToggleLightPanel,
        handleTogglePortraitTexturePanel,
        handleToggleFaceRetouch,
        handleToggleMoodAdjustPanel,
        toggleColorAdjust,
        toggleLut,
        togglePanorama,
        openGridSplit,
        openFreeSplit,
        expandModalOpen,
        openExpand,
        closeExpand,
        closeSiblingMediaTools,
        closeCompactWidgetPromptPanel,
        runXianyiRembg,
        toggleTextEdit,
        toggleMoveObject,
        ensureImageInfoJsonLinked,
        ensureRembgLinked,
        closeSiblingMediaTools,
        closeCompactWidgetPromptPanel,
        handleToggleHighlight,
        isVideoDepthDialogOpen,
        handleImageDepth,
        isImageCutoutOpen,
        isVideoAspectCropOpen,
        isVideoTrimOpen,
        isVideoReverseOpen,
        isVideoExtractAudioOpen,
        isVideoCompressOpen,
        isVideoToGifOpen,
        closeSiblingMediaTools,
        closeCompactWidgetPromptPanel,
      ],
    );

    const handleLayerSplitCustom = useCallback(() => {
      if (isVideoNode) return;
      closeSiblingMediaTools("layerSplit");
      closeCompactWidgetPromptPanel();
      layerSplit.enterCustom();
    }, [closeCompactWidgetPromptPanel, closeSiblingMediaTools, isVideoNode, layerSplit]);

    useEffect(() => {
      if (!isLightPanelOpen) return;
      const handleLightingConfirmed = (e: Event) => {
        const detail = (e as CustomEvent).detail as
          | { nodeId?: string; settings?: LightingSettings }
          | undefined;
        if (!detail || detail.nodeId !== node.id) return;
        const confirmed = detail.settings;
        // 面板 flush 已把 isActive:true 写回本节点；发送后改为仅保留参数，激活态交给下游
        if (confirmed) {
          updateNode(node.id, {
            settings: {
              ...node.settings,
              lighting: { ...confirmed, isActive: false },
            },
          });
          setShowLightingPreview(false);
        }
        setIsLightPanelOpen(false);
        if (!confirmed) return;
        queueMicrotask(() =>
          createDownstreamGenImageForLighting({
            ...confirmed,
            isActive: true,
          }),
        );
      };
      window.addEventListener("lightingConfirmed", handleLightingConfirmed);
      return () =>
        window.removeEventListener(
          "lightingConfirmed",
          handleLightingConfirmed,
        );
    }, [
      isLightPanelOpen,
      node.id,
      node.settings,
      updateNode,
      createDownstreamGenImageForLighting,
    ]);

    useEffect(() => {
      if (!isGenMediaNodeSelected) {
        // 标记编辑面板打开时：选中态变化也不强关，避免选模型下拉误伤
        if (isMarkerEditOpen) return;
        if (isVideoAspectCropOpen && !selectedNodeId) return;
        setIsVideoAspectCropOpen(false);
        setIsAnglePanelOpen(false);
        setIsCropSelectMode(false);
        setIsMarkerMode(false);
        setIsAnnotationOpen(false);
        setIsMarkerEditOpen(false);
        setEditingMarkerId(null);
        setEditingMarkerSnapshot(null);
        setIsLightPanelOpen(false);
        // 人像质感 / 情绪调节：点画布/取消选中保持打开，只由关闭钮关掉
        // 橡皮擦：平移/取消选中保持打开（对齐图片输入）；由取消按钮 / 打开历史关闭
      }
    }, [isGenMediaNodeSelected, isMarkerEditOpen, isVideoAspectCropOpen, selectedNodeId]);

    /** 打开生成历史侧栏时关闭橡皮擦 / 重打光 / 调色 / 切分面板 */
    useEffect(() => {
      const onHistoryOpenChange = () => {
        if (!getIsHistoryOpen()) return;
        setIsEraserToolOpen(false);
        setIsEraserPainting(false);
        setEraserMaskBlob(null);
        setEraserSaveMeta({ ...DEFAULT_ERASER_SAVE_META });
        setIsLightPanelOpen(false);
        setIsMoodAdjustPanelOpen(false);
        closeAllGradeTools();
        closeAllSplitTools();
        closeExpand();
        closeAllInstructionTools();
      };
      return subscribeIsHistoryOpen(onHistoryOpenChange);
    }, [
      setIsEraserToolOpen,
      setIsEraserPainting,
      setEraserMaskBlob,
      setEraserSaveMeta,
      closeAllGradeTools,
      closeAllSplitTools,
      closeExpand,
      closeAllInstructionTools,
    ]);

    // 框选裁剪：按需切换到原图显示（禁止 thumbnails/）
    useEffect(() => {
      if (!needsToolOriginalPixels) {
        setToolOriginalUrl(null);
        setToolOriginalDims(null);
        if (toolOriginalObjectUrlRef.current) {
          try {
            URL.revokeObjectURL(toolOriginalObjectUrlRef.current);
          } catch {
            /* ignore */
          }
          toolOriginalObjectUrlRef.current = null;
        }
        return;
      }
      let cancelled = false;
      const liveDisplay =
        (typeof compactGenImgSrc === "string" && compactGenImgSrc.trim()) ||
        (typeof node.content === "string" && node.content.trim()) ||
        "";
      void (async () => {
        try {
          const resolved = await resolveGenMediaToolOriginalUrl(
            node,
            liveDisplay,
          );
          if (cancelled) return;
          const nextUrl = String(resolved.url || "").trim();
          if (!nextUrl) return;
          if (nextUrl.startsWith("blob:") && nextUrl !== liveDisplay) {
            if (
              toolOriginalObjectUrlRef.current &&
              toolOriginalObjectUrlRef.current !== nextUrl
            ) {
              try {
                URL.revokeObjectURL(toolOriginalObjectUrlRef.current);
              } catch {
                /* ignore */
              }
            }
            toolOriginalObjectUrlRef.current = nextUrl;
          }
          setToolOriginalUrl(nextUrl);
          if (resolved.naturalWidth && resolved.naturalHeight) {
            setToolOriginalDims({
              w: resolved.naturalWidth,
              h: resolved.naturalHeight,
            });
          }
        } catch {
          if (!cancelled && liveDisplay) setToolOriginalUrl(liveDisplay);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [
      needsToolOriginalPixels,
      node,
      compactGenImgSrc,
      node.content,
      node.id,
      node.settings,
    ]);

    useEffect(() => {
      const ev = new CustomEvent("cropSelectModeChange", {
        detail: isCropSelectMode || isVideoAspectCropOpen || layerSplit.isActive ? node.id : null,
      });
      window.dispatchEvent(ev);
      return () => {
        if (isCropSelectMode || isVideoAspectCropOpen || layerSplit.isActive) {
          window.dispatchEvent(
            new CustomEvent("cropSelectModeChange", { detail: null }),
          );
        }
      };
    }, [isCropSelectMode, isVideoAspectCropOpen, layerSplit.isActive, node.id]);

    useEffect(() => {
      const ev = new CustomEvent("markerModeChange", {
        detail: isMarkerMode ? node.id : null,
      });
      window.dispatchEvent(ev);
      return () => {
        if (isMarkerMode) {
          window.dispatchEvent(
            new CustomEvent("markerModeChange", { detail: null }),
          );
        }
      };
    }, [isMarkerMode, node.id]);

    useEffect(() => {
      const sett = (node.settings || {}) as Record<string, unknown>;
      const has = Boolean(sett.markerModeActive);
      if (isMarkerMode && !has) {
        updateNode(node.id, { settings: { markerModeActive: true } });
      } else if (!isMarkerMode && has) {
        // updateNode 合并 settings：须显式 undefined 才能删掉字段（delete 无效）
        updateNode(node.id, { settings: { markerModeActive: undefined } });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isMarkerMode, node.id]);

    useEffect(() => {
      if (!isCropSelectMode) return;
      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (target.closest(`[data-node-id="${node.id}"]`)) return;
        if (target.closest("[data-gen-media-toolbar]")) return;
        // 全屏裁剪编辑器 portal 到 body；捕获阶段早于编辑器 stopPropagation，
        // 点图开始框选会被误判成「点外部」从而立刻关掉窗口。
        if (target.closest("[data-crop-select-fullscreen-editor]")) return;
        setIsCropSelectMode(false);
      };
      document.addEventListener("pointerdown", onPointerDown, true);
      return () =>
        document.removeEventListener("pointerdown", onPointerDown, true);
    }, [isCropSelectMode, node.id]);

    useEffect(() => {
      if (!isMarkerMode) return;
      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (target.closest(`[data-node-id="${node.id}"]`)) return;
        if (target.closest("[data-gen-media-toolbar]")) return;
        if (target.closest("[data-marker-edit-panel]")) return;
        // ChatModelDropdown / PlatformGroup 菜单挂到 body，点选项不能关编辑框
        if (
          target.closest(
            ".node-dropdown-menu, .node-dropdown-button, [data-platform-group-picker-menu]",
          )
        ) {
          return;
        }
        // 编辑面板打开时：仅「取消 / 关闭」关框，点画布空白不关
        if (isMarkerEditOpen) return;
        setIsMarkerMode(false);
        setIsMarkerEditOpen(false);
        setEditingMarkerId(null);
        setEditingMarkerSnapshot(null);
      };
      document.addEventListener("pointerdown", onPointerDown, true);
      return () =>
        document.removeEventListener("pointerdown", onPointerDown, true);
    }, [isMarkerMode, isMarkerEditOpen, node.id]);

    const needsGenPreviewMeasure =
      isCropSelectMode || isMarkerMode || isEraserPainting;

    useEffect(() => {
      if (!isCompactImageWidget || isVideoNode || !needsGenPreviewMeasure)
        return;
      const el = compactGenPreviewRef.current;
      if (!el) return;
      const updateSize = () => {
        const width = el.clientWidth;
        const height = el.clientHeight;
        if (width > 0 && height > 0) {
          setGenPreviewContainerSize({ width, height });
        }
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }, [
      isCompactImageWidget,
      isVideoNode,
      needsGenPreviewMeasure,
      hasCompactDisplayContent,
      compactGenImgSrc,
      toolOriginalUrl,
    ]);

    const handleConfirmDownstreamInpaintCrop = useCallback(() => {
      const sel = node.settings?.cropSelection as CropSelection | undefined;
      if (!sel || sel.width < 8 || sel.height < 8) return;
      if (!setNodes || !setConnections || !generateId) return;
      const newId = generateId();
      const connId = generateId();
      const gap = 80;
      const nx = node.x + node.width + gap;
      const ny = node.y;
      const cropSettings: Record<string, unknown> = {
        cropX: Math.round(sel.x),
        cropY: Math.round(sel.y),
        cropWidth: Math.round(sel.width),
        cropHeight: Math.round(sel.height),
      };
      setNodes((prev) => {
        const newNode = createNode(
          newId,
          "inpaint-crop",
          nx,
          ny,
          undefined,
          cropSettings,
          prev,
        );
        return [...prev, newNode];
      });
      setConnections((prev) => [
        ...prev,
        { id: connId, from: node.id, to: newId },
      ]);
      setSelectedNodeId?.(newId);
      setIsCropSelectMode(false);
    }, [
      node.settings?.cropSelection,
      node.id,
      node.x,
      node.y,
      node.width,
      setNodes,
      setConnections,
      generateId,
      setSelectedNodeId,
    ]);

    const genCropNaturalWidth = Math.max(
      1,
      Number(toolOriginalDims?.w) ||
        Number(compactSingleImageDims?.w) ||
        Number(node.width) ||
        1024,
    );
    const genCropNaturalHeight = Math.max(
      1,
      Number(toolOriginalDims?.h) ||
        Number(compactSingleImageDims?.h) ||
        Number(node.height) ||
        1024,
    );

    /** 工具态用原图替换缩略图预览 */
    const compactPreviewDisplaySrc =
      needsToolOriginalPixels && toolOriginalUrl
        ? toolOriginalUrl
        : compactGenImgSrc;

    /** 标记分析：OSS 优先公网原图（免 base64）；本地模式用当前显示 URL */
    const markerPanelImageUrl = useMemo(() => {
      const oss = getGenNodeOssOriginalUrl(node);
      if (
        typeof oss === "string" &&
        oss.trim() &&
        !/\/thumbnails\//i.test(oss)
      ) {
        return oss.trim();
      }
      const display =
        typeof compactPreviewDisplaySrc === "string"
          ? compactPreviewDisplaySrc.trim()
          : "";
      return display;
    }, [node, compactPreviewDisplaySrc]);

    const cropSelectOverlay = null;

    /** 仅标记模式显示打点/标签；保存并创建下游后退出模式即隐藏，再次进入才显示 */
    const markerLayerOverlay =
      !isVideoNode &&
      !isCropSelectMode &&
      !isEraserPainting &&
      isMarkerMode &&
      hasCompactDisplayContent &&
      genPreviewContainerSize.width > 0 &&
      compactPreviewDisplaySrc ? (
        <MarkerLayerLazy
          nodeId={node.id}
          markers={markers}
          onMarkersChange={handleMarkersChange}
          isDark={isDark}
          isMarkerMode={isMarkerMode}
          imageWidth={genPreviewContainerSize.width}
          imageHeight={genPreviewContainerSize.height}
          imageUrl={compactPreviewDisplaySrc}
          mainLabel={node.nodeName}
          onMarkerEdit={handleMarkerEdit}
        />
      ) : null;

    const moodAdjustDraft = normalizeMoodAdjustSettings(node.settings?.moodAdjust);
    const moodFaceOverlay =
      isMoodAdjustPanelOpen &&
      !isVideoNode &&
      hasCompactDisplayContent &&
      genPreviewContainerSize.width > 0 ? (
        <MoodFaceBoxOverlay
          faces={moodAdjustDraft.faces}
          selectedFaceId={moodAdjustDraft.selectedFaceId}
          imageWidth={moodAdjustDraft.imageWidth || genCropNaturalWidth}
          imageHeight={moodAdjustDraft.imageHeight || genCropNaturalHeight}
          analyzing={moodDetectUi.analyzing}
          picking={moodDetectUi.picking}
          onSelectFace={(faceId) =>
            updateNode(node.id, {
              settings: {
                ...node.settings,
                moodAdjust: selectMoodFaceId(node.settings?.moodAdjust, faceId),
              },
            })
          }
          onPickBox={(bbox, imageSize) => {
            updateNode(node.id, {
              settings: {
                ...node.settings,
                moodAdjust: addMoodFaceFromBox(
                  node.settings?.moodAdjust,
                  bbox,
                  imageSize.width || genCropNaturalWidth,
                  imageSize.height || genCropNaturalHeight,
                ),
              },
            });
            setMoodDetectUi({ analyzing: false, picking: false });
          }}
        />
      ) : null;

    const mediaToolOverlay =
      cropSelectOverlay || markerLayerOverlay || moodFaceOverlay ? (
        <>
          {cropSelectOverlay}
          {markerLayerOverlay}
          {moodFaceOverlay}
        </>
      ) : null;

    /** 仅 low 空壳藏分辨率顶栏。视口内 medium 与 OSS 一样保留。 */
    const hideCompactGenLocalLightChrome =
      isCanvasLocalCacheMode() && renderQuality === "low";
    const showCompactHeaderRightClusterEffective =
      showCompactHeaderRightCluster && !hideCompactGenLocalLightChrome;
    const reserveCompactHeaderSlotEffective =
      reserveCompactHeaderSlot && !hideCompactGenLocalLightChrome;
    const {
      compactGenerationStartMediaKeyRef,
      compactReturnedMediaKeyRef,
      compactStableMediaSrcRef,
      compactSuppressMediaDisplayRef,
      sawGlobalGeneratingForCompactRef,
      compactGlobalWasGeneratingRef,
      prevGlobalGeneratingForFadeRef,
      prevGlobalGeneratingForLocalRef,
      compactWasGeneratingRef,
      compactProgressAnimStartRef,
    } = generationRefs;

    const [compactStackAlignTx, setCompactStackAlignTx] = useState(0);

    const compactHeaderLabelScaleCleanupRef = useRef<(() => void) | null>(null);
    const compactHeaderLabelScaleRef = useCallback((el: HTMLDivElement | null) => {
      compactHeaderLabelScaleCleanupRef.current?.();
      compactHeaderLabelScaleCleanupRef.current = el ? registerCanvasNodeLabel(el) : null;
    }, []);

    const startGenerateBusyRef = useRef(false);
    const compactRefFileInputRef = useRef<HTMLInputElement | null>(null);
    const compactMjOrefInputRef = useRef<HTMLInputElement | null>(null);
    const compactMjSrefInputRef = useRef<HTMLInputElement | null>(null);
    const compactRefMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const compactMjOrefMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const compactMjSrefMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const [compactRefSourceMenuOpen, setCompactRefSourceMenuOpen] =
      useState(false);
    const [compactMjOrefMenuOpen, setCompactMjOrefMenuOpen] = useState(false);
    const [compactMjSrefMenuOpen, setCompactMjSrefMenuOpen] = useState(false);

    const handleCompactMjOrefFileChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file?.type.startsWith("image/")) return;
        const prev = (node.settings?.mjOrefUrl as string | undefined) || "";
        if (prev.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            /* ignore */
          }
        }
        const url = URL.createObjectURL(file);
        updateNode(node.id, { settings: { ...node.settings, mjOrefUrl: url } });
      },
      [node.id, node.settings, updateNode],
    );

    const handleCompactMjSrefFileChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file?.type.startsWith("image/")) return;
        const prev = (node.settings?.mjSrefUrl as string | undefined) || "";
        if (prev.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            /* ignore */
          }
        }
        const url = URL.createObjectURL(file);
        updateNode(node.id, { settings: { ...node.settings, mjSrefUrl: url } });
      },
      [node.id, node.settings, updateNode],
    );

    const clearCompactMjOref = useCallback(
      (ev: React.MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        setConnections((prev) =>
          prev.filter((c) => !(c.to === node.id && c.inputType === "oref")),
        );
        const u = node.settings?.mjOrefUrl as string | undefined;
        if (u?.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            /* ignore */
          }
        }
        updateNode(node.id, {
          settings: { ...node.settings, mjOrefUrl: undefined },
        });
      },
      [node.id, node.settings, setConnections, updateNode],
    );

    const clearCompactMjSref = useCallback(
      (ev: React.MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        setConnections((prev) =>
          prev.filter((c) => !(c.to === node.id && c.inputType === "sref")),
        );
        const u = node.settings?.mjSrefUrl as string | undefined;
        if (u?.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            /* ignore */
          }
        }
        updateNode(node.id, {
          settings: { ...node.settings, mjSrefUrl: undefined },
        });
      },
      [node.id, node.settings, setConnections, updateNode],
    );

    const handleCompactRefLocalFilesChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        e.target.value = "";
        if (!files?.length) return;
        const imageFiles = Array.from(files).filter((f) =>
          f.type.startsWith("image/"),
        );
        if (imageFiles.length === 0) return;
        const gen = nodes.find((n) => n.id === node.id);
        const bx = gen?.x ?? node.x;
        const by = gen?.y ?? node.y;
        const additions: CanvasNode[] = [];
        for (let i = 0; i < imageFiles.length; i++) {
          const id = generateId();
          const base = createNode(
            id,
            "input-image",
            bx - 280 - i * 28,
            by + 48 + i * 12,
            undefined,
            undefined,
            [...nodes, ...additions],
          );
          additions.push({
            ...base,
            content: URL.createObjectURL(imageFiles[i]),
          });
        }
        setNodes((prev) => [...prev, ...additions]);
        setConnections((prev) => [
          ...prev,
          ...additions.map((n) => ({
            id: generateId(),
            from: n.id,
            to: node.id,
          })),
        ]);
        setCompactRefSourceMenuOpen(false);
      },
      [node.id, node.x, node.y, nodes, generateId, setNodes, setConnections],
    );

    useEffect(() => {
      if (!isCompactImageWidget || !compactRefSourceMenuOpen) return;
      const onDown = (ev: MouseEvent) => {
        const el = ev.target;
        if (!el || !(el instanceof Element)) return;
        if (compactRefMenuContainerRef.current?.contains(el)) return;
        setCompactRefSourceMenuOpen(false);
      };
      window.addEventListener("mousedown", onDown);
      return () => window.removeEventListener("mousedown", onDown);
    }, [isCompactImageWidget, compactRefSourceMenuOpen]);

    useEffect(() => {
      if (
        !isCompactImageWidget ||
        (!compactMjOrefMenuOpen && !compactMjSrefMenuOpen)
      )
        return;
      const onDown = (ev: MouseEvent) => {
        const el = ev.target;
        if (!el || !(el instanceof Element)) return;
        if (compactMjOrefMenuContainerRef.current?.contains(el)) return;
        if (compactMjSrefMenuContainerRef.current?.contains(el)) return;
        setCompactMjOrefMenuOpen(false);
        setCompactMjSrefMenuOpen(false);
      };
      window.addEventListener("mousedown", onDown);
      return () => window.removeEventListener("mousedown", onDown);
    }, [isCompactImageWidget, compactMjOrefMenuOpen, compactMjSrefMenuOpen]);

    const getGenNodeWrapperEl = useCallback(() => {
      const safeId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(node.id)
          : node.id;
      return document.querySelector(`[data-node-id="${safeId}"].node-wrapper`);
    }, [node.id]);

    const dispatchGenPreviewHoverChrome = useCallback(
      (kind: "enter" | "leave", relatedTarget?: EventTarget | null) => {
        const wrapper = getGenNodeWrapperEl();
        if (!wrapper) return;
        wrapper.dispatchEvent(
          new CustomEvent(
            kind === "enter"
              ? GEN_PREVIEW_HOVER_CHROME_ENTER
              : GEN_PREVIEW_HOVER_CHROME_LEAVE,
            { detail: { relatedTarget } },
          ),
        );
      },
      [getGenNodeWrapperEl],
    );

    const handleGenPreviewHoverChromeEnter = useCallback(
      (_e: React.MouseEvent) => {
        if (!isCompactImageWidget) return;
        // 【起手优化】悬停预览即预取底栏 chunk（模块级去重），首次单击开提示词不再等懒加载解析
        prefetchGenFullBottomToolbar();
        dispatchGenPreviewHoverChrome("enter");
      },
      [dispatchGenPreviewHoverChrome, isCompactImageWidget],
    );

    const handleGenPreviewHoverChromeLeave = useCallback(
      (e: React.MouseEvent) => {
        if (!isCompactImageWidget) return;
        dispatchGenPreviewHoverChrome("leave", e.relatedTarget);
      },
      [dispatchGenPreviewHoverChrome, isCompactImageWidget],
    );

    useEffect(() => {
      if (!isCompactImageWidget) return;
      return () => {
        dispatchGenPreviewHoverChrome("leave", null);
      };
    }, [dispatchGenPreviewHoverChrome, isCompactImageWidget, node.id]);

    const tableBatchView = useMemo(() => {
      if (node.type !== "gen-image") return null;
      const table = findUpstreamGenerateListTable(node.id, nodes, connections || []);
      if (!table) return null;
      const rows = buildTableBatchRows(table, nodes, connections || []);
      if (!rows.length) return null;
      return { rows, channels: listTableImageChannels(table.id, nodes, connections || []) };
    }, [node.type, node.id, nodes, connections]);

    const tableBatchSnapshot = tableBatchView
      ? buildTableBatchSnapshot(node.id, tableBatchView.rows, nodes)
      : "";
    useEffect(() => {
      const stored = String(node.settings?._tableBatchSnap || "");
      if (stored === tableBatchSnapshot) return;
      const { _tableBatchSnap: _drop, ...rest } = node.settings || {};
      updateNode(node.id, {
        settings: tableBatchSnapshot ? { ...rest, _tableBatchSnap: tableBatchSnapshot } : rest,
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tableBatchSnapshot, node.settings?._tableBatchSnap]);

    useEffect(() => {
      const saved = node.settings?._preBatchSize as { width: number; height: number } | undefined;
      if (!saved) return;
      const { _preBatchSize: _drop, ...rest } = node.settings || {};
      updateNode(node.id, { height: saved.height, settings: rest });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [node.settings?._preBatchSize]);

    const handleStartGenerate = useCallback(() => {
      const directorLive =
        isMiniMaxH3MaxFalLiveDirectorEnabled(
          (node.settings || {}) as Record<string, unknown>,
        ) &&
        ["live", "connecting"].includes(
          String(getH3MaxDirectorSession(node.id)?.status || ""),
        );
      if (
        !directorLive &&
        (startGenerateBusyRef.current ||
          localGenerating ||
          nodeRuntimeGenerating ||
          node.isGenerating ||
          Boolean(
            (node.settings as Record<string, unknown> | undefined)?.isGenerating,
          ))
      ) {
        return;
      }
      if (directorLive) {
        flushGenNodePromptEditor(node.id);
        const safeNodeId =
          typeof CSS !== "undefined" && typeof CSS.escape === "function"
            ? CSS.escape(node.id)
            : node.id;
        const promptEditorEl =
          getGenNodePromptEditorElement(node.id) ||
          (document.querySelector(
            `[data-node-id="${safeNodeId}"][data-prompt-editor-area="true"]`,
          ) as HTMLElement | null);
        const liveFromDom = promptEditorEl
          ? extractGenNodePromptFromContentEditable(promptEditorEl)
          : node.prompt || "";
        generate({
          ...node,
          prompt: liveFromDom || node.prompt,
          isGenerating: true,
          settings: {
            ...(node.settings || {}),
            isGenerating: true,
          },
        });
        return;
      }
      if (node.type === "gen-image") {
        const latestNodes = nodesRef.current;
        const latestConnections = connectionsRef.current || [];
        const table = findUpstreamGenerateListTable(node.id, latestNodes, latestConnections);
        const batchRows = table ? buildTableBatchRows(table, latestNodes, latestConnections) : [];
        if (table && batchRows.length) {
          if (tableBatchDispatchingRef.current) return;
          if (selectedTableBatchRows(node, batchRows).length === 0) {
            showAppToast("info", batchRows.some(row => row.missingMedia) ? "请先在表格中绑定对应素材图，再勾选要生成的行" : "请先勾选要生成的行");
            return;
          }
          if (!generateId || !setNodes) {
            showAppToast("error", "无法创建任务卡");
            return;
          }
          const liveIds = new Set(latestNodes.map((item) => item.id));
          pendingBatchCardsRef.current = pendingBatchCardsRef.current.filter((item) => !liveIds.has(item.id));
          const cards = planTableBatchCards({
            source: node,
            rows: batchRows,
            nodes: [...latestNodes, ...pendingBatchCardsRef.current],
            connections: latestConnections,
            generateId,
          });
          pendingBatchCardsRef.current = [...pendingBatchCardsRef.current, ...cards];
          if (!cards.length) {
            showAppToast("info", "已选行正在生成，请完成后再次生成");
            return;
          }
          tableBatchDispatchingRef.current = true;
          window.setTimeout(() => {
            tableBatchDispatchingRef.current = false;
          }, 600);
          setNodes((prev) => [...prev, ...cards]);
          cards.forEach((card, index) => {
            window.setTimeout(() => {
              generate({
                ...card,
                isGenerating: true,
                settings: {
                  ...(card.settings || {}),
                  isGenerating: true,
                  progress: 0,
                  error: null,
                },
              });
            }, (index + 1) * 80);
          });
          return;
        }
      }
      startGenerateBusyRef.current = true;
      // 点击时捕获文档租约：yield/克隆延时/rAF 后若已切项目，则不再通知新画布同 ID 预览
      const lease = documentSession?.lease();
      // ComfyUI：先 DOM/本地态即时反馈，重逻辑延后到下一帧（避免文生图首送粘手）
      markCanvasGenerationBurst();
      compactGenerationStartMediaKeyRef.current = compactCurrentResultKey;
      compactReturnedMediaKeyRef.current = "";
      noteCanvasGenerationStarted(node.id);
      setNodeGeneratingVisual(node.id, true);
      sawGlobalGeneratingForCompactRef.current = true;
      compactGlobalWasGeneratingRef.current = true;
      prevGlobalGeneratingForFadeRef.current = false;
      prevGlobalGeneratingForLocalRef.current = false;
      if (isCompactImageWidget) {
        setLocalGenerating(true);
        setCompactProgressFadeOut(false);
        compactWasGeneratingRef.current = true;
        compactProgressAnimStartRef.current = Date.now();
      }

      const shouldClearCompactPreview =
        isCompactImageWidget && genNodeHasDisplayContent(node);
      if (shouldClearCompactPreview) {
        beginCompactPreviewClearForRegenerate();
      }

      const rawStoredPrompt = node.prompt || "";
      let currentPrompt = stripChatAgentInternalReferenceInstructions(rawStoredPrompt);
      // 大段粘贴/打字防抖未落库时，先 flush 再读 DOM，避免点生成读到空串
      flushGenNodePromptEditor(node.id);
      const safeNodeId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(node.id)
          : node.id;
      const promptEditorEl =
        getGenNodePromptEditorElement(node.id) ||
        (document.querySelector(
          `[data-node-id="${safeNodeId}"][data-prompt-editor-area="true"]`,
        ) as HTMLElement | null);
      if (promptEditorEl && !isPromptPreview) {
        const liveFromDom =
          extractGenNodePromptFromContentEditable(promptEditorEl);
        currentPrompt = stripChatAgentInternalReferenceInstructions(liveFromDom);
      }

      const latestNodes = nodesRef.current;
      const latestConnections = connectionsRef.current;
      // 用画布最新节点 settings（含刚切换的 platformGroup），避免 memo/异步帧仍持有旧 prop
      const liveNode = latestNodes.find((n) => n.id === node.id) ?? node;
      const liveSettings = (liveNode.settings || node.settings || {}) as Record<
        string,
        unknown
      >;
      // 这里只提交本节点补充词；上游文字由 useGeneration 合并，避免回写到输入框。

      const klingVideoPatch = latestVideoInfoRef.current.klingVideoUrl
        ? {
            klingVideoUrl: latestVideoInfoRef.current.klingVideoUrl,
            klingVideoReferType: latestVideoInfoRef.current.klingVideoReferType,
            klingVideoKeepSound: latestVideoInfoRef.current.klingVideoKeepSound,
            klingVideoSegment: latestVideoInfoRef.current.klingVideoSegment,
          }
        : {};

      const clearPatch = shouldClearCompactPreview
        ? buildGenNodeRegenerateClearPatch({
            ...liveNode,
            settings: {
              ...liveSettings,
              ...klingVideoPatch,
            },
          })
        : null;

      const baseSettings = clearPatch
        ? ({
            ...((clearPatch.settings || {}) as Record<string, unknown>),
            ...klingVideoPatch,
          } as Record<string, unknown>)
        : ({
            ...liveSettings,
            ...klingVideoPatch,
          } as Record<string, unknown>);

      compactStableMediaSrcRef.current = undefined;

      // 秒表 / 进度条依赖 node.isGenerating，须同步写入，勿等 generate() 里的 startTransition
      updateNode(node.id, {
        ...(clearPatch
          ? {
              content: clearPatch.content,
              _contentAssetId: clearPatch._contentAssetId,
              videoPosterUrl: clearPatch.videoPosterUrl,
              errorMsg: clearPatch.errorMsg,
            }
          : {}),
        isGenerating: true,
        errorMsg: undefined,
        settings: {
          ...baseSettings,
          isGenerating: true,
          progress: 0,
          error: null,
        },
      });

      const runPipeline = async () => {
        try {
          await yieldToMain();

          if (
            promptEditorEl &&
            currentPrompt.trim() &&
            currentPrompt !== rawStoredPrompt &&
            (hasChatAgentInternalReferenceBlock(rawStoredPrompt) ||
              currentPrompt.trim().length >= Math.min(rawStoredPrompt.trim().length, 8))
          ) {
            updateNode(node.id, { prompt: currentPrompt });
          }

          await yieldToMain();

          const previewNodeId = isCompactImageWidget
            ? null
            : autoConnectPreviewNode();
          const windowCount =
            liveNode.type === "gen-image"
              ? resolveApTaskWindowCount(
                  liveSettings.batchSize ?? liveSettings.batchCount,
                )
              : 1;
          const fanout =
            windowCount > 1
              ? buildApTaskWindowFanout({
                  source: {
                    ...liveNode,
                    prompt: currentPrompt,
                    width: liveNode.width || node.width,
                    height: liveNode.height || node.height,
                  },
                  windowCount,
                  nodes: latestNodes,
                  connections: latestConnections,
                  generateId,
                  prompt: currentPrompt,
                  referenceImages: [
                    ...(getConnectedInputImages?.(node.id) || []),
                    ...((liveSettings.referenceImages as string[] | undefined) || []),
                  ],
                })
              : { clones: [], connections: [] };

          if (fanout.clones.length > 0) {
            setNodes((prev) => [...prev, ...fanout.clones]);
            if (fanout.connections.length > 0) {
              addGenerationConnectionExtras(fanout.connections);
              if (setConnections) {
                setConnections((prev) => [...prev, ...fanout.connections]);
              }
            }
            for (const clone of fanout.clones) {
              noteCanvasGenerationStarted(clone.id);
              setNodeGeneratingVisual(clone.id, true);
            }
          }

          const latestSettings = {
            ...baseSettings,
            isGenerating: true,
            progress: 0,
            error: null,
            ...(fanout.clones.length > 0
              ? {
                  batchSize: windowCount,
                  batchCount: windowCount,
                  _apFanoutMember: true,
                }
              : {}),
            _autoCreatedPreviewId: previewNodeId || undefined,
          };

          await yieldToMain();

          generate({
            ...liveNode,
            ...(clearPatch
              ? {
                  content: clearPatch.content,
                  _contentAssetId: clearPatch._contentAssetId,
                  videoPosterUrl: clearPatch.videoPosterUrl,
                  errorMsg: clearPatch.errorMsg,
                }
              : {}),
            prompt: currentPrompt,
            settings: latestSettings,
            isGenerating: true,
          });

          for (let cloneIndex = 0; cloneIndex < fanout.clones.length; cloneIndex++) {
            const clone = fanout.clones[cloneIndex];
            // 错开克隆窗口提交，避免多个请求同时拉同一张 OSS/七牛参考图被网关拒掉
            await new Promise((resolve) => window.setTimeout(resolve, 480 * (cloneIndex + 1)));
            generate({
              ...clone,
              prompt: currentPrompt,
              isGenerating: true,
              settings: {
                ...(clone.settings || {}),
                isGenerating: true,
                progress: 0,
                error: null,
                batchSize: 1,
                batchCount: 1,
              },
            });
          }

          if (previewNodeId) {
            requestAnimationFrame(() => {
              notifyPreviewEventForLease(lease, previewNodeId, 'previewGenerationStarted');
            });
          }
        } catch (error) {
          // 【修复】autoConnectPreviewNode / generate 同步抛错时复位生成态，
          // 避免节点永久卡「生成中」（此前 isGenerating=true 已写入 store）。
          const message = error instanceof Error ? error.message : String(error);
          console.error("[GenImageVideoNode] 生成管线异常:", error);
          setNodeGeneratingVisual(node.id, false);
          if (isCompactImageWidget) {
            setLocalGenerating(false);
            compactWasGeneratingRef.current = false;
          }
          updateNode(node.id, {
            isGenerating: false,
            errorMsg: message,
            // 【B2 修正】错误路径用最新 settings（nodeSettingsRef）而非闭包旧值，
            // 避免覆盖用户在此次生成期间刚改的设置。
            settings: {
              ...(nodeSettingsRef.current || node.settings || {}),
              isGenerating: false,
              progress: 0,
              error: message,
            },
          });
        }
      };

      queueMicrotask(() => {
        void runPipeline();
      });
    }, [
      autoConnectPreviewNode,
      beginCompactPreviewClearForRegenerate,
      compactCurrentResultKey,
      documentSession,
      generate,
      generateId,
      getConnectedInputImages,
      setNodes,
      setConnections,
      isCompactImageWidget,
      localGenerating,
      nodeRuntimeGenerating,
      node,
      isPromptPreview,
      updateNode,
    ]);

    useEffect(() => {
      const busy =
        localGenerating ||
        nodeRuntimeGenerating ||
        Boolean(node.isGenerating) ||
        Boolean(
          (node.settings as Record<string, unknown> | undefined)?.isGenerating,
        ) ||
        isCompactGeneratingAny ||
        isGenNodeBusyGlobal;
      if (!busy) startGenerateBusyRef.current = false;
    }, [
      localGenerating,
      nodeRuntimeGenerating,
      node.isGenerating,
      node.settings,
      isCompactGeneratingAny,
      isGenNodeBusyGlobal,
    ]);

    /** 始终用 1 / zoom 抵消画布缩放，面板保持固定屏幕尺寸。 */
    const genPromptZoomCompScaleRaw = useMemo(() => {
      const z3 = Number(promptCanvasView.zoom || 1);
      return getCanvasLockedUiScale(z3);
    }, [promptCanvasView.zoom]);
    const genPromptZoomCompScale = genPromptZoomCompScaleRaw;

    const prevViewZoomForCompactAlignRef = useRef(promptCanvasView.zoom);
    const prevGenPromptZoomCompScaleForAlignRef = useRef(
      genPromptZoomCompScale,
    );

    const compactPromptBoundary = useFloatingPromptPanelBoundary({
      hostRef: compactPromptPanelHostRef,
      open: isCompactFloatingPromptPanel && (!suppressCompactPromptOnPreviewClick || compactRefCanvasPickTargetId === node.id),
      zoom: promptCanvasView.zoom,
      remeasureKey: `${Math.round(promptCanvasView.x)}:${Math.round(promptCanvasView.y)}:${promptCanvasView.zoom}:${connectedImages.length}:${currentModel}`,
      // 空态比例改框壳过渡期间冻结边界重测，避免提示词与壳互相拉扯
      stabilizeNodeId: isCompactFloatingPromptPanel ? node.id : "",
    });

    /** 仅横向对齐（与预览中心线对齐）：与补偿 scale 分层，避免同一 transform 字符串频繁变化打断 scale 过渡 */
    const compactGenAlignTransform = useMemo(() => {
      if (!isCompactImageWidget || !compactWidgetPromptOpen) return undefined;
      // 悬浮态 host transform 由 useFloatingPromptPanelBoundary 同帧直写
      if (isCompactFloatingPromptPanel) return undefined;

      const align = Number.isFinite(compactStackAlignTx)
        ? compactStackAlignTx
        : 0;
      const hasAlign = Math.abs(align) > 0.05;

      if (!hasAlign) return undefined;
      return `translateX(${align}px)`;
    }, [
      compactStackAlignTx,
      compactWidgetPromptOpen,
      isCompactFloatingPromptPanel,
      isCompactImageWidget,
    ]);

    /** transform 由 useApplyCanvasLockedUiScale 同帧直写，避免 React commit 落后一帧弹跳 */
    const compactGenZoomCompInnerStyle = useMemo((): React.CSSProperties => ({
      transition: "none",
    }), []);

    useApplyCanvasLockedUiScale(
      compactGenStackRef,
      "50% 0%",
      !composerPopup,
    );

    useLayoutEffect(() => {
      const stack = compactGenStackRef.current;
      if (!stack) return;
      // 清掉上一版展开动画残留的 clip-path，避免底栏和提示词叠在一起
      stack.style.clipPath = "";
      stack.style.removeProperty("clip-path");
    }, [isCompactImageWidget, compactWidgetPromptOpen, node.id]);

    /** 视口外 / 极小缩放：非紧凑节点用占位壳；全局 OSS 且已有公网 URL 时仍挂载轻量 <img>，避免白块；本地缓存有缩略图时同样展示 */
    const genOssCanvasDisplayUrl = globalOssUploadEnabled
      ? getGenNodeOssDisplayUrl(node)
      : "";
    const localGenThumbSyncUrl = isCanvasLocalCacheMode()
      ? getCanvasGenNodeThumbSyncUrl(node)
      : "";
    const showGenMediaLowShell =
      !showGenNodeErrorBanner &&
      !node.isGenerating &&
      !localGenerating &&
      renderQuality === "low" &&
      !(globalOssUploadEnabled && genOssCanvasDisplayUrl) &&
      !localGenThumbSyncUrl;
    const showOssThumbViewportShell =
      !node.isGenerating &&
      !localGenerating &&
      !isCanvasLocalCacheMode() &&
      (showGenMediaLowShell ||
        (ossThumbFastMode &&
          renderQuality === "low" &&
          shouldShowOssViewportPlaceholder(ossThumbZone)));

    useMediaNodeLabelDeferEffect(
      node.id,
      showGenMediaLowShell || showCompactVideoMediaPending,
    );

    // 紧凑内嵌：以「绘画预览窗（视觉内容层优先）」中心线为基准，把提示词/库/底栏在水平方向对齐到同一条中心线
    useEffect(() => {
      // 视频节点提示词面板不需要横向对齐预览中心线；跳过 getBoundingClientRect 首帧测量。
      if (
        !isCompactImageWidget ||
        !compactWidgetPromptOpen ||
        isCompactFloatingPromptPanel ||
        showGenMediaLowShell ||
        isVideoNode
      ) {
        setCompactStackAlignTx(0);
        compactGenAlignSettleUntilRef.current = 0;
        return;
      }

      const SETTLE_MS = 220;
      /** 仅画布 zoom 变化：短延迟合并连续事件，不长时间锁住测量（避免滚轮连续缩放时「对齐一直不更新、像 UI 没动」） */
      const ZOOM_ONLY_ALIGN_DELAY_MS = 20;
      const RO_DEBOUNCE_MS = 48;

      const compute = () => {
        if (
          typeof performance !== "undefined" &&
          performance.now() < compactGenAlignSettleUntilRef.current
        ) {
          return;
        }
        if (getCanvasPanning()) return;
        const previewEl = compactGenPreviewRef.current;
        const previewAnchorEl = compactGenPreviewAnchorRef.current;
        const anchorEl =
          previewAnchorEl && previewEl?.contains(previewAnchorEl)
            ? previewAnchorEl
            : previewEl;
        const stackEl = compactGenStackRef.current;
        if (!anchorEl || !stackEl) {
          setCompactStackAlignTx(0);
          return;
        }

        const p = anchorEl.getBoundingClientRect();
        const s = stackEl.getBoundingClientRect();
        if (p.width <= 1 || s.width <= 1) {
          setCompactStackAlignTx(0);
          return;
        }

        const previewCx = p.left + p.width / 2;
        const stackCx = s.left + s.width / 2;
        const next = previewCx - stackCx;

        setCompactStackAlignTx((prev) =>
          Math.abs(prev - next) < 3 ? prev : next,
        );
      };

      computeCompactStackAlignRef.current = compute;

      let roDebounceTimer: number | undefined;
      let settleTimer: number | undefined;
      let cancelled = false;

      const scheduleCompute = (delayMs: number) => {
        window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(() => {
          if (cancelled) return;
          compactGenAlignSettleUntilRef.current = 0;
          window.requestAnimationFrame(() => {
            if (cancelled) return;
            compute();
          });
        }, delayMs);
      };

      const zoomChanged =
        prevViewZoomForCompactAlignRef.current !== promptCanvasView.zoom;
      const compScaleChanged =
        prevGenPromptZoomCompScaleForAlignRef.current !==
        genPromptZoomCompScale;
      prevViewZoomForCompactAlignRef.current = promptCanvasView.zoom;
      prevGenPromptZoomCompScaleForAlignRef.current = genPromptZoomCompScale;

      const nowMs =
        typeof performance !== "undefined" ? performance.now() : Date.now();

      if (compScaleChanged) {
        // 内层「补偿 scale」有 transition：用较长稳定窗，避免与 translate 打架
        compactGenAlignSettleUntilRef.current = nowMs + SETTLE_MS;
        scheduleCompute(SETTLE_MS);
      } else if (zoomChanged) {
        // 只变画布 zoom、补偿倍率不变：不要套 220ms 大锁，否则每帧 zoom 都会打断定时器 → 永不对齐
        compactGenAlignSettleUntilRef.current = 0;
        scheduleCompute(ZOOM_ONLY_ALIGN_DELAY_MS);
      } else {
        scheduleCompute(0);
      }

      const roHandler = () => {
        window.clearTimeout(roDebounceTimer);
        roDebounceTimer = window.setTimeout(() => {
          window.requestAnimationFrame(() => {
            if (cancelled) return;
            compute();
          });
        }, RO_DEBOUNCE_MS);
      };

      const ro =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(() => roHandler())
          : null;
      if (ro) {
        if (compactGenPreviewRef.current)
          ro.observe(compactGenPreviewRef.current);
        if (compactGenPreviewAnchorRef.current)
          ro.observe(compactGenPreviewAnchorRef.current);
        if (compactGenStackRef.current) ro.observe(compactGenStackRef.current);
      } else {
        window.addEventListener("resize", roHandler);
      }

      return () => {
        cancelled = true;
        window.clearTimeout(roDebounceTimer);
        window.clearTimeout(settleTimer);
        compactGenAlignSettleUntilRef.current = 0;
        if (ro) ro.disconnect();
        else window.removeEventListener("resize", roHandler);
      };
    }, [
      compactWidgetPromptOpen,
      connectedImages.length,
      currentModel,
      genPromptZoomCompScale,
      isCompactFloatingPromptPanel,
      isCompactImageWidget,
      node.height,
      node.width,
      node.type,
      showGenMediaLowShell,
      promptCanvasView.zoom,
    ]);

    const showGenFullBottomToolbar =
      !isMarkerMode && (!isCompactImageWidget || compactWidgetPromptOpen);
    /**
     * 紧凑悬浮提示词：壳先出（卡片描边 + 底栏摘要 chrome），重正文（contenteditable）
     * 让出主线程后再挂，避免与开合同帧堵 V8 / 布局。底栏交互件仍走 lazy chunk。
     */
    const showCompactPromptHeavyBody =
      !isCompactImageWidget ||
      !compactWidgetPromptOpen ||
      compactPromptBodyReady;
    const isFlowWeb = isFlowWebModel(currentModel);
    const supportsPromptLibrary = node.type === "gen-image" || isFlowWeb;
    const promptLibraryInToolbar = isCompactFloatingPromptPanel || isFlowWeb || !!geminiMediaMode(currentModel);
    const showPromptLibraryShortcut =
      promptLibraryInToolbar &&
      supportsPromptLibrary &&
      !promptLibraryEditorOpen &&
      localPromptLibraryCollapsed;
    const toolbarChromePlatformLabel = (() => {
      if (currentModel === "codex-image") return "Codex 账号";
      if (!currentModelConfig) return null;
      const hidden = isModelHiddenInList?.(currentModel) ?? false;
      if (
        !shouldShowGatewayKeyPicker(
          currentModelConfig,
          apiConfigManager.getGlobalBaseUrl(),
        ) ||
        hidden
      ) {
        return null;
      }
      const raw = String(
        (node.settings as Record<string, unknown> | undefined)?.platformGroup ||
          "",
      ).trim();
      if (!raw || raw === "__auto__") return "Default";
      return formatPlatformGroupDisplayLabel(raw);
    })();
    const isGeneratingUi = Boolean(
      localGenerating ||
        nodeRuntimeGenerating ||
        node.isGenerating ||
        (node.settings as Record<string, unknown> | undefined)?.isGenerating ||
        isCompactGeneratingAny ||
        isGenNodeBusyGlobal,
    );
    // 【P8】chrome 与 api 用 useMemo 稳定引用：父节点因无关本地 state（预览开关、悬浮等）重渲染时，
    // 懒加载底栏不随之重建/重渲染。依赖按「会影响底栏显示/行为」的字段收敛，避免闭包过期。
    const genFullToolbarChrome = useMemo(
      () => ({
        isDark,
        nodeType: node.type,
        currentModel,
        currentModelConfig,
        ratio: String(
          (node.settings as Record<string, unknown> | undefined)?.ratio || "Auto",
        ),
        resolution: String(
          (node.settings as Record<string, unknown> | undefined)?.resolution ||
            "",
        ),
        batchSize: Number(
          (node.settings as Record<string, unknown> | undefined)?.batchSize || 1,
        ),
        showPromptLibraryShortcut,
        platformLabel: toolbarChromePlatformLabel,
        isModelHidden: isModelHiddenInList?.(currentModel) ?? false,
        isGeneratingUi,
      }),
      [
        isDark,
        node.type,
        currentModel,
        currentModelConfig,
        node.settings,
        showPromptLibraryShortcut,
        toolbarChromePlatformLabel,
        isModelHiddenInList,
        isGeneratingUi,
      ],
    );
    const genFullToolbarApi = useMemo(
      () =>
        buildGenFullToolbarApi({
          node,
          isDark,
          updateNode,
          activeDropdown,
          setActiveDropdown,
          currentModel,
          currentModelConfig,
          allModels,
          availableModels,
          modelDropdownOptionKeys,
          modelDropdownMenuWidth,
          selectedChannel,
          onSelectChannel,
          isModelDropdownOpen,
          isModelOptionSelected,
          modelDropdownButtonRef,
          ratioDropdownButtonRef,
          durationDropdownButtonRef,
          getConnectedImageForInput,
          handleStartGenerate,
          onRecoverFlow: () => {
            const input = { ...node, flowRecoverOnly: true };
            generate(input);
          },
          isGeneratingUi,
          showPromptLibraryShortcut,
          onOpenPromptLibrary: () => setLocalPromptLibraryCollapsed(false),
          isModelHiddenInList,
          genUseAliyunOss,
          onGenUseAliyunOssChange: setGenUseAliyunOss,
          getLatestNodeSettings: () =>
            nodeSettingsRef.current as Record<string, unknown> | undefined,
          getMetasoInput: () => {
            const live = nodesRef.current.find((item) => item.id === node.id) || node;
            const editor = getGenNodePromptEditorElement(node.id);
            const local = editor && !isPromptPreview ? extractGenNodePromptFromContentEditable(editor) : live.prompt || "";
            const prompt = [textFromUpstream, isGenNodePlaceholderPrompt(local) || isSyncedUpstreamCopy(local, textFromUpstream) ? '' : local].filter(Boolean).join('\n\n');
            return {
              node: { ...live, settings: { ...live.settings, genUseAliyunOss } }, prompt,
              refImages: connectedImages,
              refMetaByRawUrl: buildGenRefMetaByRawUrl(node.id, getConnectedInputItems),
              startPort: getConnectedImageForInput(node.id, "veo_start"),
              endPort: getConnectedImageForInput(node.id, "veo_end"),
              videoPort: getConnectedImageForInput(node.id, "video") || getConnectedImageForInput(node.id, "reference_video"),
              audioPort: getConnectedImageForInput(node.id, "audio") || getConnectedImageForInput(node.id, "reference_audio"),
            };
          },
          globalOssUploadEnabled,
          ossConfigured,
          mediaHostingProvider,
          pendingAudioFile,
          showAudioSegmentSelector,
          setPendingAudioFile,
          setShowAudioSegmentSelector,
          setWan26AudioError,
          wan26AudioFileInputRef,
          setShowVideoSegmentSelector,
          setShowKlingSubjectSelector,
          setShowKlingImageUploadPanel,
          onGenInlineDirectorUiChange,
          onInlineMovementPanelChange: setInlineMovementPanelOpen,
          shotAtMention: {
            connectedNodes: promptReferenceItems,
            assetItems: mergedAtMentionItems,
            categories: assetAtMentionCategories,
            onSelectAsset: handleSelectAssetAtMention,
          },
        }),
      [
        node,
        isDark,
        updateNode,
        activeDropdown,
        currentModel,
        currentModelConfig,
        availableModels,
        modelDropdownOptionKeys,
        modelDropdownMenuWidth,
        selectedChannel,
        onSelectChannel,
        isModelDropdownOpen,
        isModelOptionSelected,
        getConnectedImageForInput,
        handleStartGenerate,
        generate,
        isGeneratingUi,
        connectedImages,
        getConnectedInputItems,
        textFromUpstream,
        isPromptPreview,
        showPromptLibraryShortcut,
        isModelHiddenInList,
        genUseAliyunOss,
        globalOssUploadEnabled,
        ossConfigured,
        mediaHostingProvider,
        pendingAudioFile,
        showAudioSegmentSelector,
        onGenInlineDirectorUiChange,
        promptReferenceItems,
        mergedAtMentionItems,
        assetAtMentionCategories,
        handleSelectAssetAtMention,
      ],
    );

    /** 仅活动节点挂顶栏；退选保留到 160ms 退场结束。 */
    const genMediaToolbarEligible =
      !isCompactUiMode &&
      !showGenMediaLowShell &&
      !isEraserToolOpen &&
      !isMoveObjectPanelOpen &&
      !isCropSelectMode &&
      (hasCompactDisplayContent || genNodeHasDisplayContent(node));
    const showGenMediaTopToolbar =
      genMediaToolbarEligible &&
      (isGenMediaNodeSelected ||
        isAnglePanelOpen ||
        isMarkerMode ||
        isAnnotationOpen ||
        isLightPanelOpen ||
        isPortraitTexturePanelOpen ||
        isMoodAdjustPanelOpen ||
        anyGradeToolOpen ||
        anySplitToolOpen ||
        expandModalOpen ||
        isXianyiRembgProcessing ||
        isImageCutoutOpen ||
        isJimengCutoutOpen ||
        isJimengInterpolationOpen ||
        isJimengRecreateOpen ||
        isJimengPromotionOpen ||
        isVideoAspectCropOpen ||
        anyInstructionToolOpen ||
        isExtractingFrames ||
        layerSplit.isActive ||
        layerSplit.isSubmitting);
    const mountGenMediaTopToolbar = useFloatingToolbarPresence(showGenMediaTopToolbar);

    if (showGenMediaLowShell && !isCompactImageWidget) {
      if (localGenThumbSyncUrl) {
        return (
          <div className="relative w-full min-h-[88px] rounded-2xl border pointer-events-none overflow-hidden">
            <img
              src={localGenThumbSyncUrl}
              alt=""
              {...getCanvasImageLoadingProps(false)}
              draggable={false}
              className="absolute inset-0 h-full w-full object-contain"
            />
          </div>
        );
      }
      return (
        <div
          className={`relative w-full min-h-[88px] rounded-2xl border pointer-events-none ${getViewportMediaShellClass(isDark)}`}
          aria-hidden
        />
      );
    }

    return (
      <div
        ref={(el) => {
          genLayoutRootRef.current = el;
          if (isCompactImageWidget) compactWidgetRootRef.current = el;
        }}
        className={`relative w-full flex flex-col min-h-0 min-w-0 pointer-events-auto group overflow-visible ${
          isCompactImageWidget ? "h-full p-0" : "h-auto p-3"
        }`}
        data-crop-select-mode={isCropSelectMode || isVideoAspectCropOpen || layerSplit.isActive ? "true" : undefined}
        data-marker-mode={isMarkerMode ? "true" : undefined}
        data-video-frame-capture-active={isCustomFrameCaptureOpen ? "true" : undefined}
      >
        {isCustomFrameCaptureOpen && isVideoNode && setNodes && (
          <VideoFrameCapturePanel key={`${node.id}:${compactGenVideoPlaybackSrc || genMediaLiveDisplayUrl}`}
            node={node} videoUrl={compactGenVideoPlaybackSrc || genMediaLiveDisplayUrl} isDark={isDark}
            setNodes={setNodes} setSelectedNodeId={setSelectedNodeId} generateId={generateId}
            onClose={() => setIsCustomFrameCaptureOpen(false)} />
        )}
        {genMediaToolbarEligible && mountGenMediaTopToolbar && (
          <GenMediaTopToolbarLazy
            isSelected={isGenMediaNodeSelected}
            isDark={isDark}
            canvasZoomMediaOpacity={canvasZoomMediaOpacity}
            isVideoNode={isVideoNode}
            showImageTools={
              !isVideoNode &&
              (hasCompactDisplayContent || genNodeHasDisplayContent(node))
            }
            isAnglePanelOpen={isAnglePanelOpen}
            onToggleAngle={handleToggleAnglePanel}
            isCropSelectMode={isCropSelectMode}
            onToggleCrop={handleToggleCropSelect}
            onToolSelect={handleGenMediaToolSelect}
            onQuickGridSplit={quickGridSplit}
            hasCanvasNode={hasCanvasNode}
            isMarkerMode={isMarkerMode}
            isAnnotationOpen={isAnnotationOpen}
            isHighlighted={isHighlighted}
            isEraserToolOpen={isEraserToolOpen}
            isLightPanelOpen={isLightPanelOpen}
            isPortraitTexturePanelOpen={isPortraitTexturePanelOpen}
            isFaceRetouchOpen={isFaceRetouchOpen}
            isMoodAdjustPanelOpen={isMoodAdjustPanelOpen}
            isColorAdjustPanelOpen={isColorAdjustPanelOpen}
            isLutColorPanelOpen={isLutColorPanelOpen}
            isVideoDepthDialogOpen={isVideoDepthDialogOpen}
            isImageDepthProcessing={isImageDepthProcessing}
            isImageCutoutOpen={isImageCutoutOpen}
            isJimengCutoutOpen={isJimengCutoutOpen}
            isJimengInterpolationOpen={isJimengInterpolationOpen}
            isJimengRecreateOpen={isJimengRecreateOpen}
            canPromoteSample={!!promotionTaskId}
            isJimengPromotionOpen={isJimengPromotionOpen}
            onTogglePromotion={() => {
              closeSiblingMediaTools("jimengPromotion");
              closeCompactWidgetPromptPanel();
              setIsJimengPromotionOpen(open => !open);
            }}
            isVideoAspectCropOpen={isVideoAspectCropOpen}
            isVideoTrimOpen={isVideoTrimOpen}
            isVideoReverseOpen={isVideoReverseOpen}
            isVideoExtractAudioOpen={isVideoExtractAudioOpen}
            isVideoCompressOpen={isVideoCompressOpen}
            isVideoToGifOpen={isVideoToGifOpen}
            isPanoramaPanelOpen={isPanoramaPanelOpen}
            isGridSplitModalOpen={isGridSplitModalOpen}
            isFreeSplitModalOpen={isFreeSplitModalOpen}
            isLayerSplitOpen={layerSplit.isActive}
            isLayerSplitProcessing={layerSplit.isSubmitting}
            onLayerSplitCustom={handleLayerSplitCustom}
            onLayerSplitExit={layerSplit.exit}
            isExpandModalOpen={expandModalOpen}
            isXianyiRembgProcessing={isXianyiRembgProcessing}
            isNb3DenseProcessing={isNb3DenseProcessing}
            onNb3DenseRun={!isVideoNode ? (task) => void runNb3Dense(task) : undefined}
            isTextEditPanelOpen={isTextEditPanelOpen}
            isMoveObjectPanelOpen={isMoveObjectPanelOpen}
            hasSelfTextEditData={hasSelfTextEditData}
            hasSelfMoveObjectData={hasSelfMoveObjectData}
            hasMarkers={markers.length > 0}
            isExtractingFrames={isExtractingFrames}
            onExtractFirstLastFrames={
              isVideoNode ? () => void extractFirstLastFrames() : undefined
            }
            onExtractCustomFrames={isVideoNode ? () => {
              closeSiblingMediaTools();
              closeCompactWidgetPromptPanel();
              setIsCustomFrameCaptureOpen(true);
            } : undefined}
            onExtractFirstFrame={
              isVideoNode ? () => void extractFirstFrame() : undefined
            }
            onExtractLastFrame={
              isVideoNode ? () => void extractLastFrame() : undefined
            }
            onHdUpscale={() =>
              ensureHdUpscaleLinked(isVideoNode ? "video" : "image")
            }
            onDownload={handleGenMediaDownload}
            onFullscreen={handleGenMediaFullscreen}
            node={node}
          />
        )}
        {layerSplit.isActive && !isVideoNode ? (
          <>
            <LayerSplitMarqueeOverlay
              className={isCompactImageWidget ? "inset-0" : "inset-3"}
              regions={layerSplit.regions}
              isPicking={layerSplit.isPicking}
              onRegionAdd={(bbox) => {
                const region = layerSplit.addRegion(bbox);
                if (region) layerSplit.insertRegionToken(region.refId);
              }}
            />
            <div className="absolute left-full top-0 z-[130] ml-3">
              <LayerSplitPanel
                session={layerSplit}
                imageUrl={genMediaLiveDisplayUrl}
                isDark={isDark}
              />
            </div>
          </>
        ) : null}
        {isAnglePanelOpen && !isVideoNode && genAnglePreviewUrl && (
          <div
            data-multi-angle-panel
            className="nodrag nowheel pointer-events-auto absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <MultiAngleControllerLazy
              config={multiAngleConfig}
              onConfigChange={handleMultiAngleChange}
              onConfirm={handleMultiAngleConfirm}
              isDark={isDark}
              isVisible={isGenMediaNodeSelected}
              isOpen={isAnglePanelOpen}
              onClose={() => setIsAnglePanelOpen(false)}
              previewImageUrl={genAnglePreviewUrl}
            />
          </div>
        )}
        {isCropSelectMode && !isVideoNode && (markerPanelImageUrl || compactPreviewDisplaySrc) ? (
          <CropSelectFullscreenEditorLazy
            imageUrl={markerPanelImageUrl || compactPreviewDisplaySrc || ""}
            imageName={node.nodeName || "图片"}
            selection={(node.settings?.cropSelection as CropSelection) ?? null}
            onSelectionChange={(sel) =>
              updateNode(node.id, {
                settings: { ...node.settings, cropSelection: sel },
              })
            }
            onClose={() => {
              const nextSettings = { ...(node.settings || {}) };
              delete nextSettings.cropSelection;
              updateNode(node.id, { settings: nextSettings });
              setIsCropSelectMode(false);
            }}
            onConfirmDownstreamInpaintCrop={handleConfirmDownstreamInpaintCrop}
            isDark={isDark}
          />
        ) : null}
        {isAnnotationOpen && !isVideoNode && markerPanelImageUrl ? (
          <GenMediaAnnotationEditorLazy
            imageUrl={markerPanelImageUrl}
            imageName={node.nodeName || "图片"}
            initialDocument={
              (
                node.settings as
                  | { imageAnnotationDocument?: ImageAnnotationDocument }
                  | undefined
              )?.imageAnnotationDocument
            }
            isDark={isDark}
            onCancel={() => setIsAnnotationOpen(false)}
            onSave={async (blob, annotationDocument) => {
              if (!setNodes || !setConnections) {
                throw new Error("无法创建标注结果节点，请刷新画布后重试");
              }
              try {
                await saveAnnotationAsDownstreamGenImage({
                  blob,
                  annotationDocument,
                  sourceNode: node,
                  nodes: nodes || [],
                  connections: connections || [],
                  generateId,
                  setNodes,
                  setConnections,
                  setSelectedNodeId,
                });
                showAppToast("success", "已连接下游绘画节点，可确认后发送");
                setIsAnnotationOpen(false);
              } catch (error) {
                console.error("[ImageAnnotation] 保存失败:", error);
                showAppToast("error", "标注保存失败，请重试");
                throw error;
              }
            }}
          />
        ) : null}
        {isEraserToolOpen && !isVideoNode && eraserPaintImageUrl ? (
          <GenMediaEraserToolPanelLazy api={eraserToolbarApi} />
        ) : null}
        {isLightPanelOpen && !isVideoNode && eraserPaintImageUrl ? (
          <div
            className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <LightControlPanelLazy
              settings={lightingSettings}
              onChange={handleLightingChange}
              isDark={isDark}
              onClose={() => {
                setIsLightPanelOpen(false);
                // 与 input-image 一致：关闭后面板不再抑制连线「+」
                updateNode(node.id, {
                  settings: { suppressHoverUi: undefined },
                });
              }}
              nodeId={node.id}
              previewImageUrl={eraserPaintImageUrl}
            />
          </div>
        ) : null}
        {!isVideoNode && isJimengCutoutOpen ? (
          <div className="absolute inset-0 z-[60]" style={{ pointerEvents: 'auto' }}>
            <JimengCutoutLazy sourceNode={node} displayUrl={genMediaLiveDisplayUrl} isDark={isDark}
              generateId={generateId} setNodes={setNodes} setConnections={setConnections}
              documentSession={documentSession} onClose={() => setIsJimengCutoutOpen(false)} />
          </div>
        ) : null}
        {!isVideoNode && isImageCutoutOpen ? (
          <div
            className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ImageCutoutLazy
              open
              isDark={isDark}
              sourceNode={node}
              nodes={nodes}
              generateId={generateId}
              setNodes={setNodes}
              setSelectedNodeId={setSelectedNodeId}
              onClose={() => setIsImageCutoutOpen(false)}
            />
          </div>
        ) : null}
        {!isVideoNode && isImageDepthProcessing ? (
          <div
            className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ImageDepthProgressLazy
              open
              sourceNode={node}
              nodes={nodes}
              generateId={generateId}
              setNodes={setNodes}
              setSelectedNodeId={setSelectedNodeId}
              onClose={() => setIsImageDepthProcessing(false)}
            />
          </div>
        ) : null}
        {isVideoNode && isVideoDepthDialogOpen ? (
          <div
            className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <VideoDepthDialogLazy
              open
              videoUrl={
                (typeof compactGenVideoPlaybackSrc === "string" &&
                  compactGenVideoPlaybackSrc.trim()) ||
                genMediaLiveDisplayUrl
              }
              sourceNode={node}
              nodes={nodes}
              generateId={generateId}
              setNodes={setNodes}
              setSelectedNodeId={setSelectedNodeId}
              onClose={() => setIsVideoDepthDialogOpen(false)}
            />
          </div>
        ) : null}
        {isVideoAspectCropOpen ? (
          <VideoAspectCropLazy
            open
            videoUrl={
              isVideoNode
                ? (typeof compactGenVideoPlaybackSrc === "string" &&
                    compactGenVideoPlaybackSrc.trim()) ||
                  genMediaLiveDisplayUrl
                : undefined
            }
            imageUrl={
              isVideoNode
                ? undefined
                : toolOriginalUrl || genMediaLiveDisplayUrl
            }
            sourceNode={node}
            nodes={nodes}
            generateId={generateId}
            setNodes={setNodes}
            setSelectedNodeId={setSelectedNodeId}
            onClose={() => setIsVideoAspectCropOpen(false)}
            isDark={isDark}
          />
        ) : null}
        {isVideoNode && isJimengInterpolationOpen ? (
          <JimengInterpolationLazy sourceNode={node} videoUrl={compactGenVideoPlaybackSrc || genMediaLiveDisplayUrl} isDark={isDark}
            generateId={generateId} setNodes={setNodes} setConnections={setConnections}
            documentSession={documentSession} onClose={() => setIsJimengInterpolationOpen(false)} />
        ) : null}
        {isVideoNode && isJimengRecreateOpen ? (
          <JimengRecreateLazy sourceNode={node} videoUrl={compactGenVideoPlaybackSrc || genMediaLiveDisplayUrl} nodes={nodes} isDark={isDark}
            generateId={generateId} setNodes={setNodes} setConnections={setConnections}
            documentSession={documentSession} onClose={() => setIsJimengRecreateOpen(false)} />
        ) : null}
        {isVideoNode && isJimengPromotionOpen && promotionTaskId ? (
          <JimengPromotionLazy key={`${node.id}:${promotionTaskId}`} sourceNode={node} taskId={promotionTaskId} isDark={isDark}
            generateId={generateId} setNodes={setNodes} setConnections={setConnections}
            documentSession={documentSession} onClose={() => setIsJimengPromotionOpen(false)} />
        ) : null}
        {isVideoNode && isVideoTrimOpen ? (
          <VideoTrimLazy
            open
            videoUrl={
              (typeof compactGenVideoPlaybackSrc === "string" &&
                compactGenVideoPlaybackSrc.trim()) ||
              genMediaLiveDisplayUrl
            }
            sourceNode={node}
            nodes={nodes}
            generateId={generateId}
            setNodes={setNodes}
            setSelectedNodeId={setSelectedNodeId}
            onClose={() => setIsVideoTrimOpen(false)}
          />
        ) : null}
        {isVideoNode && isVideoReverseOpen ? (
          <VideoReverseLazy
            open
            videoUrl={
              (typeof compactGenVideoPlaybackSrc === "string" &&
                compactGenVideoPlaybackSrc.trim()) ||
              genMediaLiveDisplayUrl
            }
            sourceNode={node}
            nodes={nodes}
            generateId={generateId}
            setNodes={setNodes}
            setSelectedNodeId={setSelectedNodeId}
            onClose={() => setIsVideoReverseOpen(false)}
          />
        ) : null}
        {isVideoNode && isVideoExtractAudioOpen ? (
          <VideoExtractAudioLazy
            open
            videoUrl={
              (typeof compactGenVideoPlaybackSrc === "string" &&
                compactGenVideoPlaybackSrc.trim()) ||
              genMediaLiveDisplayUrl
            }
            sourceNode={node}
            nodes={nodes}
            generateId={generateId}
            setNodes={setNodes}
            setSelectedNodeId={setSelectedNodeId}
            onClose={() => setIsVideoExtractAudioOpen(false)}
          />
        ) : null}
        {isVideoNode && isVideoCompressOpen ? (
          <VideoCompressLazy
            open
            videoUrl={
              (typeof compactGenVideoPlaybackSrc === "string" &&
                compactGenVideoPlaybackSrc.trim()) ||
              genMediaLiveDisplayUrl
            }
            sourceNode={node}
            nodes={nodes}
            generateId={generateId}
            setNodes={setNodes}
            setSelectedNodeId={setSelectedNodeId}
            onClose={() => setIsVideoCompressOpen(false)}
          />
        ) : null}
        {isVideoNode && isVideoToGifOpen ? (
          <VideoToGifLazy
            open
            videoUrl={
              (typeof compactGenVideoPlaybackSrc === "string" &&
                compactGenVideoPlaybackSrc.trim()) ||
              genMediaLiveDisplayUrl
            }
            sourceNode={node}
            nodes={nodes}
            generateId={generateId}
            setNodes={setNodes}
            setSelectedNodeId={setSelectedNodeId}
            onClose={() => setIsVideoToGifOpen(false)}
          />
        ) : null}
        {isFaceRetouchOpen && !isVideoNode && (eraserPaintImageUrl || genMediaLiveDisplayUrl) ? (
          <FaceRetouchDialog
            imageUrl={eraserPaintImageUrl || genMediaLiveDisplayUrl}
            isDark={isDark}
            onClose={() => setIsFaceRetouchOpen(false)}
            onExport={async (dataUrl) => {
              await placeRetouchedImage({
                source: node,
                dataUrl,
                setNodes,
                setSelectedNodeId,
                generateId,
              });
              setIsFaceRetouchOpen(false);
            }}
          />
        ) : null}
        {isPortraitTexturePanelOpen && !isVideoNode && eraserPaintImageUrl ? (
          <div
            className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <PortraitTexturePanelLazy
              isDark={isDark}
              settings={node.settings?.portraitTexture}
              previewImageUrl={eraserPaintImageUrl}
              onChange={(settings) =>
                updateNode(node.id, {
                  settings: { ...node.settings, portraitTexture: settings },
                })
              }
              onClose={() => setIsPortraitTexturePanelOpen(false)}
              onGenerate={(settings) => {
                const alreadyTaskNode =
                  isPortraitTextureActive(node.settings?.portraitTexture) &&
                  !String(node.content || "").trim();
                if (alreadyTaskNode) {
                  updateNode(node.id, {
                    settings: {
                      ...node.settings,
                      portraitTexture: { ...settings, isActive: true },
                    },
                  });
                  setIsPortraitTexturePanelOpen(false);
                  return;
                }
                updateNode(node.id, {
                  settings: {
                    ...node.settings,
                    portraitTexture: { ...settings, isActive: false },
                  },
                });
                setIsPortraitTexturePanelOpen(false);
                queueMicrotask(() =>
                  createDownstreamGenImageForPortraitTexture(settings),
                );
              }}
            />
          </div>
        ) : null}
        {isMoodAdjustPanelOpen && !isVideoNode && eraserPaintImageUrl ? (
          <div
            className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <MoodAdjustPanelLazy
              isDark={isDark}
              settings={node.settings?.moodAdjust}
              previewImageUrl={eraserPaintImageUrl}
              apiConfigs={apiConfigs}
              globalApiKey={globalApiKey}
              nodeId={node.id}
              picking={moodDetectUi.picking}
              onPickingChange={(picking) => setMoodDetectUi((prev) => ({ ...prev, picking }))}
              onAnalyzingChange={(analyzing) => setMoodDetectUi((prev) => ({ ...prev, analyzing }))}
              onChange={(settings) =>
                updateNode(node.id, {
                  settings: { ...node.settings, moodAdjust: settings },
                })
              }
              onClose={() => {
                setMoodDetectUi({ analyzing: false, picking: false });
                setIsMoodAdjustPanelOpen(false);
              }}
              onGenerate={(settings) => {
                const alreadyTaskNode =
                  isMoodAdjustActive(node.settings?.moodAdjust) &&
                  !String(node.content || "").trim();
                if (alreadyTaskNode) {
                  updateNode(node.id, {
                    settings: {
                      ...node.settings,
                      moodAdjust: { ...settings, isActive: true },
                    },
                  });
                  setIsMoodAdjustPanelOpen(false);
                  return;
                }
                updateNode(node.id, {
                  settings: {
                    ...node.settings,
                    moodAdjust: { ...settings, isActive: false },
                  },
                });
                setIsMoodAdjustPanelOpen(false);
                queueMicrotask(() =>
                  createDownstreamGenImageForMoodAdjust(settings),
                );
              }}
            />
          </div>
        ) : null}
        {isColorAdjustPanelOpen && !isVideoNode ? (
          <ColorAdjustPanelLazy
            imageContent={gradeSourceUrl || eraserPaintImageUrl || ""}
            isDark={isDark}
            imageLoading={gradeSourceLoading && !gradeSourceUrl}
            savedParams={colorAdjustSavedParams}
            onClose={(draftParams) => {
              if (draftParams) {
                updateNode(node.id, {
                  settings: { ...node.settings, colorAdjustDraft: draftParams },
                });
              }
              setIsColorAdjustPanelOpen(false);
            }}
            onApply={handleColorAdjustApply}
          />
        ) : null}
        {isLutColorPanelOpen ? (
          <LutColorPanelLazy
            imageUrls={lutPreviewImageUrls}
            isDark={isDark}
            imageLoading={
              isVideoNode
                ? lutVideoPreviewLoading || !lutPreviewImageUrls.length
                : gradeSourceLoading || !lutPreviewImageUrls.length
            }
            savedState={lutSavedState}
            onClose={(draftState) => {
              if (draftState) {
                updateNode(node.id, {
                  settings: { ...node.settings, lutColorDraft: draftState },
                });
              }
              setIsLutColorPanelOpen(false);
            }}
            onApply={handleLutApply}
            onApplyVideo={isVideoNode ? handleLutApplyVideo : undefined}
          />
        ) : null}
        {isPanoramaPanelOpen &&
        !isVideoNode &&
        (gradeSourceUrl || eraserPaintImageUrl) ? (
          <PanoramaPanelLazy
            imageUrl={gradeSourceUrl || eraserPaintImageUrl}
            imageLoading={gradeSourceLoading && !gradeSourceUrl}
            isDark={isDark}
            imageName={node.nodeName}
            naturalW={
              toolOriginalDims?.w || compactSingleImageDims?.w || undefined
            }
            naturalH={
              toolOriginalDims?.h || compactSingleImageDims?.h || undefined
            }
            onClose={() => setIsPanoramaPanelOpen(false)}
            onExportFrame={(dataUrl, w, h) => {
              void handlePanoramaExport(dataUrl, w, h);
            }}
          />
        ) : null}
        {isGridSplitModalOpen && !isVideoNode && gridSplitSourceUrl ? (
          <GridSplitModalLazy
            isOpen
            onClose={() => {
              setIsGridSplitModalOpen(false);
              setGridSplitSourceUrl("");
            }}
            imageUrl={gridSplitSourceUrl}
            isDark={isDark}
            nodes={nodes}
            sourceNode={node}
            onConfirm={handleGridSplitConfirm}
          />
        ) : null}
        {isFreeSplitModalOpen && !isVideoNode && freeSplitSourceUrl ? (
          <FreeSplitModalLazy
            isOpen
            onClose={() => {
              setIsFreeSplitModalOpen(false);
              setFreeSplitSourceUrl("");
            }}
            imageUrl={freeSplitSourceUrl}
            isDark={isDark}
            nodes={nodes}
            sourceNode={node}
            onConfirm={handleFreeSplitConfirm}
          />
        ) : null}
        {expandModalOpen &&
        !isVideoNode &&
        expandModalImageUrl &&
        runExpandImage ? (
          <ExpandModalLazy
            documentSession={documentSession}
            isOpen
            onClose={closeExpand}
            imageUrl={expandModalImageUrl}
            isDark={isDark}
            sourceNode={node}
            nodes={nodes}
            view={view}
            canvasPortalEl={canvasPortalRef?.current ?? null}
            runExpandImage={runExpandImage}
            imageConfigs={expandImageConfigs}
            onStartGenerate={handleExpandStartGenerate}
            onError={error => showAppToast("error", error.message || "扩图失败")}
          />
        ) : null}
        {isTextEditPanelOpen && !isVideoNode && instructionSourceUrl ? (
          <TextEditPanelLazy
            imageContent={instructionSourceUrl}
            imageMimeType="image/png"
            isDark={isDark}
            apiConfigs={apiConfigs}
            globalApiKey={globalApiKey}
            initialPlatformGroup={
              typeof node.settings?.textEditPlatformGroup === "string"
                ? node.settings.textEditPlatformGroup
                : undefined
            }
            savedState={
              node.settings?.textEditState as
                | {
                    detectedRegions: import("../../types/textEdit").DetectedRegion[];
                    selectedRegions: import("../../types/textEdit").SelectedRegion[];
                    selectedLLMModel: string;
                    platformGroup?: string;
                  }
                | undefined
            }
            onStateChange={handleTextEditStateChange}
            onClose={() => setIsTextEditPanelOpen(false)}
            onCancel={clearTextEditSaved}
            onGenerated={handleTextEditGenerated}
          />
        ) : null}
        {isMoveObjectPanelOpen &&
        !isVideoNode &&
        instructionSourceUrl &&
        (instructionNaturalSize?.w ||
          toolOriginalDims?.w ||
          compactSingleImageDims?.w) ? (
          <MoveObjectPanelLazy
            imageContent={instructionSourceUrl}
            imageMimeType="image/png"
            naturalWidth={
              instructionNaturalSize?.w ||
              toolOriginalDims?.w ||
              compactSingleImageDims?.w ||
              1024
            }
            naturalHeight={
              instructionNaturalSize?.h ||
              toolOriginalDims?.h ||
              compactSingleImageDims?.h ||
              1024
            }
            isDark={isDark}
            apiConfigs={apiConfigs}
            globalApiKey={globalApiKey}
            view={view}
            canvasPortalEl={canvasPortalRef?.current ?? null}
            sourceNode={node}
            platformGroup={
              typeof node.settings?.moveObjectPlatformGroup === "string"
                ? node.settings.moveObjectPlatformGroup
                : ""
            }
            onPlatformGroupChange={(group) =>
              updateNode(node.id, {
                settings: {
                  ...node.settings,
                  moveObjectPlatformGroup: group,
                },
              })
            }
            initialJson={
              typeof node.settings?.moveObjectData === "string"
                ? (node.settings.moveObjectData as string)
                : undefined
            }
            onClose={() => setIsMoveObjectPanelOpen(false)}
            onConfirmed={handleMoveObjectConfirmed}
          />
        ) : null}
        <div
          className={`relative z-[1] flex flex-col min-h-0 min-w-0 flex-1 ${isCompactImageWidget ? "h-full" : ""}`}
        >
          {reserveCompactHeaderSlotEffective && (
            <div
              ref={compactHeaderLabelScaleRef}
              style={{
                // 与节点标题同一缩放：远景时标题按 1/zoom 放大，分辨率不跟着放大会被标题压住
                transform: "scale(var(--node-label-scale, 1))",
                transformOrigin: "right bottom",
              }}
              className={`absolute right-2 top-[calc(-6px-1.25rem)] z-[130] flex min-h-5 max-w-[calc(100%-0.5rem)] items-center justify-end gap-1.5 leading-none ${
                showCompactHeaderRightClusterEffective
                  ? ""
                  : "pointer-events-none opacity-0"
              }`}
            >
              {compactPreviewHeaderSizeLabel ? (
                <span
                  className={`min-w-0 shrink truncate rounded-md px-1.5 py-[3px] text-[11px] font-normal leading-none tabular-nums ${
                    isDark ? "bg-white/[0.06] text-[#c2c0b6]" : "bg-[#f0eee6] text-[#6b6a68]"
                  }`}
                  title={compactPreviewHeaderSizeLabel}
                >
                  {compactPreviewHeaderSizeLabel}
                </span>
              ) : null}
            </div>
          )}
          {!isCompactImageWidget && showGenNodeErrorBanner && (
            <GenNodeFailureOverlay
              variant="banner"
              isDark={isDark}
              message={compactGenErrorDisplay}
              onMouseDown={(e) => e.stopPropagation()}
            />
          )}
          {isCompactImageWidget && (
            <div className="relative flex-1 min-h-0 w-full">
              <GenCompactPreviewSection
                ref={compactGenPreviewRef}
                node={node}
                isDark={isDark}
                isVideoNode={isVideoNode}
                isNodeSelected={selectedNodeId === node.id}
                showGenNodeErrorBanner={showGenNodeErrorBanner}
                hasCompactDisplayContent={hasCompactDisplayContent}
                showCompactVideoMediaPending={showCompactVideoMediaPending}
                compactVideoFrameReady={compactVideoFrameReady}
                compactGenErrorDisplay={compactGenErrorDisplay}
                showOssThumbViewportShell={showOssThumbViewportShell}
                mountOssThumbOnCanvas={mountOssThumbOnCanvas}
                compactGenImgSrc={compactPreviewDisplaySrc}
                compactGenVideoPlaybackSrc={compactGenVideoPlaybackSrc}
                compactGenImgLazyLoading={compactGenImgLazyLoading}
                compactVideoBlobUrl={compactVideoBlobUrl}
                compactGenVideoPosterSrc={compactGenVideoPosterSrc}
                compactVideoIntrinsic={compactVideoIntrinsic}
                compactWidgetPromptOpen={compactWidgetPromptOpen}
                compactSingleImagePreviewFailed={
                  compactSingleImagePreviewFailed
                }
                compactSingleImageDims={compactSingleImageDims}
                showCompactCenterStartCta={showCompactCenterStartCta}
                isCompactGeneratingAny={isCompactGeneratingAny}
                compactProgressFadeOut={compactProgressFadeOut}
                enableGenerationNodeAnimation={enableGenerationNodeAnimation}
                onPreviewHoverEnter={handleGenPreviewHoverChromeEnter}
                onPreviewHoverLeave={handleGenPreviewHoverChromeLeave}
                onPreviewDoubleClick={handleCompactPreviewDoubleClick}
                onViewResult={handleCompactResultView}
                onApplyResult={handleCompactResultApply}
                onPreviewPointerDown={handleCompactPreviewPointerDown}
                onPreviewContextMenu={(e) => {
                  if (!setPreviewContextMenu) return;
                  const selectedFromMj = isVideoNode
                    ? compactGenVideoPlaybackSrc || compactGenImgSrc || ""
                    : compactGenImgSrc || "";
                  if (!selectedFromMj) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setPreviewContextMenu({
                    visible: true,
                    x: e.clientX,
                    y: e.clientY,
                    item: {
                      url: selectedFromMj,
                      type: isVideoNode ? "video" : "image",
                      sourceNode: node,
                      prompt: (node.prompt || "").trim(),
                      selectedUrls: [selectedFromMj],
                      selectedIndices: [0],
                    },
                  });
                }}
                onCompactVideoLoadedMetadata={handleCompactVideoLoadedMetadata}
                onCompactVideoLoadedData={handleCompactVideoLoadedData}
                onCompactVideoCanPlay={handleCompactVideoCanPlay}
                onCompactVideoPlaybackError={handleCompactVideoPlaybackError}
                onCompactSingleImageError={handleCompactSingleImageError}
                onCompactImageIntrinsicSize={handleCompactImageIntrinsicSize}
                onRetryImagePreview={retryCompactSingleImagePreview}
                onStartGenerate={handleStartGenerate}
                onProgressFadeEnd={handleCompactProgressFadeEnd}
                relightImageUrl={
                  isLightPanelOpen && !isVideoNode
                    ? compactPreviewDisplaySrc || undefined
                    : undefined
                }
                relightSettings={lightingSettings}
                relightRevision={
                  isLightPanelOpen && !isVideoNode
                    ? relightPreviewRevision(lightingSettings)
                    : ""
                }
                updateNode={updateNode}
                progressFillRef={compactProgressFillRef}
                progressThinBarRef={compactProgressThinBarRef}
                previewAnchorRef={
                  compactGenPreviewAnchorRef as React.RefObject<HTMLDivElement | null>
                }
                referenceStripOverlay={null}
                referenceStripOverlayRevision=""
                cropSelectOverlay={mediaToolOverlay}
                cropSelectOverlayRevision={
                  isCropSelectMode || isMarkerMode || isEraserPainting || isMoodAdjustPanelOpen
                    ? `${isCropSelectMode ? "c" : ""}${isMarkerMode ? "m" : ""}${isEraserPainting ? "e" : ""}${isMoodAdjustPanelOpen ? "d" : ""}:${genPreviewContainerSize.width}x${genPreviewContainerSize.height}:${String(
                        (
                          node.settings?.cropSelection as
                            CropSelection | undefined
                        )?.width ?? 0,
                      )}:${markers.length}:${editingMarkerId || ""}:${eraserMarkPreset}:${eraserBrushWidth}:${moodDetectUi.analyzing ? 1 : 0}${moodDetectUi.picking ? 1 : 0}:${moodAdjustDraft.selectedFaceId}:${moodAdjustDraft.faces.map((face) => face.bbox ? `${face.id}:${face.bbox.x}` : face.id).join(",")}`
                    : ""
                }
              />
              {tableBatchView && !hasCompactDisplayContent && !isCompactGeneratingAny ? (
                <TableBatchPreview
                  sourceId={node.id}
                  rows={tableBatchView.rows}
                  nodes={nodes}
                  isDark={isDark}
                />
              ) : null}
            </div>
          )}
          {isMarkerEditOpen &&
          editingMarkerId &&
          !isVideoNode &&
          markerPanelImageUrl
            ? (() => {
                const markerFromNode = markers.find(
                  (m) => m.id === editingMarkerId,
                );
                const marker = markerFromNode ?? editingMarkerSnapshot;
                if (!marker) return null;
                const markersForPanel =
                  markerFromNode || !editingMarkerSnapshot
                    ? markers
                    : [...markers, editingMarkerSnapshot];
                return (
                  <div
                    className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
                    data-marker-edit-panel
                    style={{ pointerEvents: "auto" }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <MarkerEditPanelLazy
                      marker={marker}
                      markers={markersForPanel}
                      isDark={isDark}
                      imageWidth={genCropNaturalWidth}
                      imageHeight={genCropNaturalHeight}
                      imageUrl={markerPanelImageUrl}
                      apiConfigs={apiConfigs}
                      globalApiKey={globalApiKey}
                      nodeId={node.id}
                      platformGroup={
                        typeof node.settings?.markerEditPlatformGroup ===
                        "string"
                          ? node.settings.markerEditPlatformGroup
                          : ""
                      }
                      onPlatformGroupChange={(group) =>
                        updateNode(node.id, {
                          settings: {
                            ...node.settings,
                            markerEditPlatformGroup: group,
                          },
                        })
                      }
                      onClose={() => {
                        setIsMarkerEditOpen(false);
                        setEditingMarkerId(null);
                        setEditingMarkerSnapshot(null);
                      }}
                      onExitMode={handleMarkerExitMode}
                      onSave={handleMarkerSave}
                      onSaveCommit={handleMarkerSaveCommit}
                      onLevelChange={handleMarkerLevelChange}
                      onRadiusChange={(newRadius) => {
                        const updatedMarkers = markers.map((m) =>
                          m.id === marker.id ? { ...m, radius: newRadius } : m,
                        );
                        handleMarkersChange(updatedMarkers);
                      }}
                    />
                  </div>
                );
              })()
            : null}
          <div
            ref={compactPromptPanelHostRef}
            data-gen-prompt-panel="true"
            data-gen-prompt-panel-host={
              isCompactImageWidget && compactWidgetPromptOpen ? "" : undefined
            }
            data-floating-placement={
              isCompactFloatingPromptPanel
                ? compactPromptBoundary.offset.placement
                : undefined
            }
            className={
              isCompactImageWidget
                ? compactWidgetPromptOpen &&
                  !isMarkerMode &&
                  (!suppressCompactPromptOnPreviewClick || compactRefCanvasPickTargetId === node.id)
                  ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS
                  : "hidden"
                : // 勿用 flex-1：否则会与上方预览区 flex-1 对分高度，底栏下出现大块空白；多余纵向空间只给预览
                  isMarkerMode
                  ? "hidden"
                  : "flex flex-col shrink-0 min-w-0 overflow-visible"
            }
            style={{
              // 悬浮态 transform 由 useFloatingPromptPanelBoundary 同帧直写；
              // 非悬浮紧凑态才用 React style 写 translateX 对齐。
              ...(compactGenAlignTransform
                ? { transform: compactGenAlignTransform }
                : {}),
              ...(isCompactImageWidget && compactWidgetPromptOpen
                ? GEN_FLOATING_PROMPT_PANEL_HOST_STYLE
                : {}),
            }}
            onMouseEnter={
              isCompactImageWidget && compactWidgetPromptOpen
                ? handleGenPreviewHoverChromeEnter
                : undefined
            }
            onMouseLeave={
              isCompactImageWidget && compactWidgetPromptOpen
                ? handleGenPreviewHoverChromeLeave
                : undefined
            }
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              restoreGenNodeCanvasSelection();
              e.stopPropagation();
            }}
            onDoubleClick={swallowGenPromptPanelDoubleClick}
          >
            <PromptComposerPopup
              open={composerPopup}
              isDark={isDark}
              onClose={closeComposerPopup}
            >
            <div
              ref={compactGenStackRef}
              data-gen-prompt-panel="true"
              className={
                composerPopup || isCompactFloatingPromptPanel
                  ? `gen-prompt-panel-enter box-border flex min-h-0 w-full min-w-0 flex-1 flex-col rounded-2xl border px-3 pb-2 pt-3 ${
                      isDark
                        ? GEN_FLOATING_PROMPT_CARD_SURFACE_DARK
                        : GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT
                    }`
                  : "flex w-full min-w-0 flex-col"
              }
              style={composerPopup ? undefined : compactGenZoomCompInnerStyle}
              onTransitionEnd={(e) => {
                if (e.propertyName !== "transform") return;
                compactGenAlignSettleUntilRef.current = 0;
                window.requestAnimationFrame(() => {
                  computeCompactStackAlignRef.current();
                });
              }}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                restoreGenNodeCanvasSelection();
                e.stopPropagation();
              }}
              onDoubleClick={swallowGenPromptPanelDoubleClick}
            >
              <div
                data-gen-prompt-body={isCompactFloatingPromptPanel ? "true" : undefined}
                className={
                  isCompactFloatingPromptPanel
                    ? "relative flex flex-1 min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-hidden"
                    : "contents"
                }
              >
                {/* 引用成功标识。紧凑面板关掉或正文未让出主线程时不挂缩略图，避免点开同帧解码整排参考图。 */}
                {(!isCompactImageWidget || (compactWidgetPromptOpen && showCompactPromptHeavyBody)) ? (
                <GenConnectedImagesStrip
                  isDark={isDark}
                  node={node}
                  currentModel={currentModel}
                  activeReferenceStripRows={activeReferenceStripRows}
                  genReferenceStripThumbs={genReferenceStripThumbs}
                  genPromptExpandControl={genPromptExpandControl}
                  hasTextEditData={hasTextEditData}
                  hasMoveObjectData={hasMoveObjectData}
                  lightingNodeCount={Object.keys(lightingNodes).length}
                  lightingPromptSummary={lightingPromptSummary}
                  markersFeedback={markersFeedback}
                  isSeedanceLikeMaterialsModel={isSeedanceLikeMaterialsModel}
                  seedanceMaterialsCount={seedanceMaterialsCount}
                  seedanceMaterialInputRef={seedanceMaterialInputRef}
                  seedanceReplaceIndexRef={seedanceReplaceIndexRef}
                  onReorderImages={handleReorderImages}
                  onRemoveImage={handleRemoveImage}
                  onUpdatePrompt={(prompt) => {
                    if (prompt !== (node.prompt || "")) {
                      updateNode(node.id, { prompt });
                    }
                  }}
                  onOpenSeedanceMaterialLightbox={openSeedanceMaterialLightbox}
                  onSetSeedanceReplaceMenu={setSeedanceReplaceMenu}
                  focusEditActive={focusEditActive}
                  onToggleFocusEdit={handleToggleFocusEdit}
                  upstreamTextNodes={connectedTextNodes}
                  upstreamAgentNodes={connectedAgentNodes}
                  upstreamLightingNodes={connectedLightingNodes}
                  upstreamPortraitTextureNodes={connectedPortraitTextureNodes}
                  isPortraitTexturePanelOpen={isPortraitTexturePanelOpen}
                  onTogglePortraitTexturePanel={handleTogglePortraitTexturePanel}
                  onRemovePortraitTexture={(id, e) => {
                    setIsPortraitTexturePanelOpen(false);
                    handleRemovePortraitTexture(id, e);
                  }}
                  showPortraitTexturePreview={showPortraitTexturePreview}
                  onTogglePortraitTexturePreview={() => togglePreview('portraitTexture')}
                  upstreamMoodAdjustNodes={connectedMoodAdjustNodes}
                  isMoodAdjustPanelOpen={isMoodAdjustPanelOpen}
                  onToggleMoodAdjustPanel={handleToggleMoodAdjustPanel}
                  onRemoveMoodAdjust={(id, e) => {
                    setIsMoodAdjustPanelOpen(false);
                    handleRemoveMoodAdjust(id, e);
                  }}
                  showMoodAdjustPreview={showMoodAdjustPreview}
                  onToggleMoodAdjustPreview={() => togglePreview('moodAdjust')}
                  upstreamTextEditNodes={connectedTextEditNodes}
                  upstreamMoveObjectNodes={connectedMoveObjectNodes}
                  upstreamAngleNodes={connectedAngleNodes}
                  showUpstreamTextPreview={showUpstreamTextPreview}
                  onToggleUpstreamTextPreview={() => togglePreview('upstream')}
                  showLightingPreview={showLightingPreview}
                  onToggleLightingPreview={() => togglePreview('lighting')}
                  showTextEditPreview={showTextEditPreview}
                  onToggleTextEditPreview={() => togglePreview('textEdit')}
                  showMoveObjectPreview={showMoveObjectPreview}
                  onToggleMoveObjectPreview={() => togglePreview('moveObject')}
                  showAnglePreview={showAnglePreview}
                  onToggleAnglePreview={() => togglePreview('angle')}
                  onRemoveUpstreamNode={handleRemoveUpstreamNode}
                  onRemoveLighting={handleRemoveLighting}
                  onRemoveTextEdit={handleRemoveTextEdit}
                  onRemoveMoveObject={handleRemoveMoveObject}
                  onRemoveAngle={handleRemoveAngle}
                  onAddFromCanvas={handleStartCanvasReferencePick}
                  canvasPickActive={compactRefCanvasPickTargetId === node.id}
                  startEndFramesSignature={startEndFramesSignature}
                  startEndFramesSlot={
                    <GenStartEndFramesPanel
                      inline
                      node={node}
                      isDark={isDark}
                      currentModel={currentModel}
                      connectingTarget={connectingTarget}
                      connectingInputType={connectingInputType}
                      startFrameUrl={startFrameUrl}
                      endFrameUrl={endFrameUrl}
                      onInputMouseDown={handleInputMouseDown}
                      onInputMouseUp={handleInputMouseUp}
                      onRemoveFrame={handleRemoveFrame}
                      onUpdatePrompt={(prompt) => {
                        if (prompt !== (node.prompt || "")) {
                          updateNode(node.id, { prompt });
                        }
                      }}
                      onSwapFrames={() => {
                        setConnections((prev) =>
                          swapStartEndFrameConnections(prev, node.id),
                        );
                      }}
                    />
                  }
                />
                ) : compactWidgetPromptOpen ? (
                  <div className="mb-2 h-[38px] shrink-0" aria-hidden />
                ) : null}

                {/* 分镜上游提示（文字/Agent 已改走缩略条标签） */}
                <GenUpstreamConnectionsSection
                  isDark={isDark}
                  connectedStoryboardNode={connectedStoryboardNode}
                  storyboardJsonData={storyboardJsonData}
                />

                {/* 提示词区：悬浮态使用 80px，普通节点保持 120px；可展开 */}
                <div
                  className={`group/prompt relative z-0 min-w-0 shrink-0 overflow-hidden ${
                    isCompactFloatingPromptPanel ? "mb-1" : "mb-2"
                  }`}
                >
                  <div
                    className={`w-full flex flex-col min-w-0 overflow-hidden ${
                      isCompactFloatingPromptPanel ? "px-2 py-1" : "p-2"
                    } ${isDark ? "bg-transparent border-0" : "bg-transparent border border-transparent"}`}
                  >
                    {/* 【已隐藏】图片标记说明反馈 - 标记数据会自动添加到提示词，但不在UI中显示以节省空间 */}
                    {/* {renderMarkersFeedback()} */}
                    {supportsPromptLibrary &&
                    !localPromptLibraryCollapsed &&
                    !promptLibraryEditorOpen ? (
                      <div
                        className={`flex flex-col min-w-0 overflow-hidden shrink-0 ${PROMPT_WRAPPER_COLLAPSED_CLASS}`}
                        style={{
                          height: PROMPT_LIBRARY_EXPANDED_PX,
                          maxHeight: PROMPT_LIBRARY_EXPANDED_PX,
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center shrink-0 mb-1.5">
                          <button
                            type="button"
                            className="flex items-center gap-1 text-[11px] font-semibold"
                            onClick={() => setLocalPromptLibraryCollapsed(true)}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            <span
                              className={
                                isDark ? "text-white" : "text-zinc-700"
                              }
                            >
                              {tUi("常用提示词库")}</span>
                            <ChevronRight
                              size={12}
                              className={`rotate-90 ${isDark ? "text-white" : "text-zinc-500"}`}
                            />
                          </button>
                        </div>
                        <div
                          data-scrollable="true"
                          className={`flex-1 min-h-0 overflow-y-auto scrollbar-hide ${PROMPT_INNER_SCROLL_CLASS}`}
                          style={{ maxHeight: PROMPT_LIBRARY_LIST_MAX_PX }}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap gap-1.5 content-start">
                            {livePromptLibrary.map((item) => (
                              <button
                                key={item.id}
                                data-gen-prompt-apply
                                type="button"
                                title={tUi("点击应用：{0}", item.name)}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateNode(node.id, {
                                    prompt: item.prompt.trim(),
                                  });
                                  setLocalPromptLibraryCollapsed(true);
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                className={`relative z-10 h-7 rounded-lg px-2.5 text-[11px] max-w-full truncate transition-colors ${isDark ? "bg-white/[0.05] text-zinc-100 hover:bg-white/[0.12] hover:text-white" : "bg-black/[0.04] text-zinc-800 hover:bg-black/[0.08]"}`}
                              >
                                {formatPromptLibraryDisplayName(item.name)}
                              </button>
                            ))}
                            {livePromptLibrary.length === 0 && (
                              <div
                                className={`text-[11px] ${isDark ? "text-white" : "text-zinc-400"}`}
                              >
                                {tUi("暂无常用提示词")}</div>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : supportsPromptLibrary && promptLibraryEditorOpen ? (
                      <div
                        className="flex flex-col min-w-0 overflow-hidden shrink-0"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-between shrink-0 mb-2">
                          <span
                            className={`text-[11px] font-semibold ${isDark ? "text-white" : "text-zinc-700"}`}
                          >
                            {tUi("管理常用提示词（")}{livePromptLibrary.length}{tUi(" 项）")}</span>
                          <button
                            type="button"
                            className={`px-1.5 py-0.5 rounded-md text-[10px] transition-colors ${isDark ? "text-zinc-300 hover:text-white hover:bg-white/[0.1]" : "text-zinc-600 hover:text-zinc-900 hover:bg-black/[0.06]"}`}
                            onClick={() => {
                              setPromptLibraryEditorOpen(false);
                              setEditingPromptId(null);
                              setPromptLibraryForm({ name: "", prompt: "" });
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            {tUi("收起")}</button>
                        </div>
                        <div
                          data-scrollable="true"
                          className="shrink-0 overflow-y-auto minimal-scrollbar flex flex-wrap gap-1.5 content-start"
                          style={{ maxHeight: PROMPT_LIBRARY_LIST_MAX_PX }}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          {livePromptLibrary.map((item) => (
                            <div
                              key={item.id}
                              className={`group rounded-lg pl-2.5 pr-1 h-7 flex items-center gap-1 text-[11px] max-w-full ${isDark ? "bg-white/[0.05] text-zinc-100" : "bg-black/[0.04] text-zinc-800"}`}
                            >
                              <span className="font-medium truncate max-w-[7.5rem]">
                                {formatPromptLibraryDisplayName(item.name)}
                              </span>
                              <button
                                data-gen-prompt-apply
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateNode(node.id, {
                                    prompt: item.prompt.trim(),
                                  });
                                  setLocalPromptLibraryCollapsed(true);
                                  setPromptLibraryEditorOpen(false);
                                  setEditingPromptId(null);
                                  setPromptLibraryForm({
                                    name: "",
                                    prompt: "",
                                  });
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                className={`relative z-10 px-1.5 py-0.5 rounded-md text-[10px] shrink-0 transition-colors ${isDark ? "text-zinc-100 hover:bg-white/[0.1]" : "text-zinc-800 hover:bg-black/[0.06]"}`}
                              >
                                {tUi("应用")}</button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPromptLibraryForm({
                                    name: item.name,
                                    prompt: item.prompt,
                                  });
                                  setEditingPromptId(item.id);
                                }}
                                className={`px-1.5 py-0.5 rounded-md text-[10px] transition-colors ${isDark ? "text-zinc-300 hover:text-white hover:bg-white/[0.1]" : "text-zinc-600 hover:text-zinc-900 hover:bg-black/[0.06]"}`}
                                onMouseDown={(e) => e.stopPropagation()}
                              >
                                {tUi("编辑")}</button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  commitPromptLibrary((prev) =>
                                    prev.filter((p) => p.id !== item.id),
                                  );
                                  if (editingPromptId === item.id) {
                                    setEditingPromptId(null);
                                    setPromptLibraryForm({
                                      name: "",
                                      prompt: "",
                                    });
                                  }
                                }}
                                className={`px-1.5 py-0.5 rounded-md text-[10px] transition-colors ${isDark ? "text-zinc-300 hover:text-white hover:bg-white/[0.1]" : "text-zinc-600 hover:text-zinc-900 hover:bg-black/[0.06]"}`}
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                              >
                                {tUi("删除")}</button>
                            </div>
                          ))}
                          {livePromptLibrary.length === 0 && (
                            <div
                              className={`text-[11px] ${isDark ? "text-white" : "text-zinc-400"}`}
                            >
                              {tUi("暂无常用提示词")}</div>
                          )}
                        </div>
                        <div
                          className="shrink-0 mt-2 pt-2 border-t border-dashed"
                          style={{
                            borderColor: isDark
                              ? "rgba(255,255,255,0.15)"
                              : "rgba(0,0,0,0.1)",
                          }}
                        >
                          <PromptLibraryEditor
                            isDark={isDark}
                            promptLibraryForm={promptLibraryForm}
                            setPromptLibraryForm={setPromptLibraryForm}
                            setPromptLibrary={commitPromptLibrary}
                            editingId={editingPromptId || undefined}
                            onCancelEdit={() => setEditingPromptId(null)}
                          />
                        </div>
                      </div>
                    ) : tableBatchView ? (
                      <TableBatchGenPanel
                        rows={tableBatchView.rows}
                        channels={tableBatchView.channels}
                        nodes={nodes}
                        selectedIds={
                          Array.isArray(node.settings?.tableBatchSelectedRowIds)
                            ? (node.settings.tableBatchSelectedRowIds as string[])
                            : null
                        }
                        isDark={isDark}
                        onToggleRow={(rowId) => {
                          const runnable = tableBatchView.rows
                            .filter(isTableBatchRowRunnable)
                            .map((row) => row.id);
                          const current = Array.isArray(node.settings?.tableBatchSelectedRowIds)
                            ? (node.settings.tableBatchSelectedRowIds as string[])
                            : runnable;
                          const next = current.includes(rowId)
                            ? current.filter((id) => id !== rowId)
                            : [...current, rowId];
                          updateNode(node.id, {
                            settings: { ...node.settings, tableBatchSelectedRowIds: next },
                          });
                        }}
                      />
                    ) : (!isCompactImageWidget || compactWidgetPromptOpen) &&
                      showCompactPromptHeavyBody ? (
                      <PromptInputWithTags
                        key={`${node.id}-upstream-preview-${showUpstreamPromptPreview ? 1 : 0}-${showLightingPromptPreview ? 1 : 0}-${showTextEditPromptPreview ? 1 : 0}-${showMoveObjectPromptPreview ? 1 : 0}-${showAnglePromptPreview ? 1 : 0}-${showPortraitTexturePromptPreview ? 1 : 0}-${showMoodAdjustPromptPreview ? 1 : 0}`}
                        nodeId={node.id}
                        nodeType={node.type}
                        value={promptInputValue}
                        onChange={(newPrompt) => {
                          if (isPromptPreview) return;
                          updateNode(node.id, { prompt: newPrompt });
                        }}
                        placeholder={
                          showLightingPromptPreview
                            ? tUi("灯光提示词预览")
                            : showTextEditPromptPreview
                              ? tUi("文字编辑预览")
                              : showMoveObjectPromptPreview
                                ? tUi("移动对象预览")
                                : showAnglePromptPreview
                                  ? tUi("3D角度提示词预览")
                                  : showPortraitTexturePromptPreview
                                    ? tUi("人像质感提示词预览")
                                    : showMoodAdjustPromptPreview
                                      ? tUi("情绪调节提示词预览")
                                  : hidePromptWhenUpstreamConnected
                                    ? tUi("提示词由上游节点提供")
                                    : tUi("输入提示词...")
                        }
                        isDark={isDark}
                        videoUrl={
                          (node.settings?.klingVideoUrl as string) || undefined
                        }
                        seedanceMaterials={atReferenceMaterials}
                        assetAtMentionItems={mergedAtMentionItems}
                        assetAtMentionCategories={assetAtMentionCategories}
                        onSelectAssetAtMention={handleSelectAssetAtMention}
                        auxiliaryPromptEditMode={inlineMovementPanelOpen}
                        promptExpanded={
                          composerPopup || !!node.settings?.promptInputExpanded
                        }
                        onPromptExpandedChange={(expanded) =>
                          updateNode(node.id, {
                            settings: {
                              ...node.settings,
                              promptInputExpanded: expanded,
                            },
                          })
                        }
                        onComposerPopupToggle={
                          promptExpandMode === "popup"
                            ? () => setComposerPopup((open) => !open)
                            : undefined
                        }
                        compactFloatingPromptPanel={
                          isCompactFloatingPromptPanel
                        }
                        compactAutoFocusSeq={compactPromptAutoFocusSeq}
                        promptOverflowRemeasureKey={`${genPromptZoomCompScale.toFixed(2)}:${isCompactFloatingPromptPanel ? 1 : 0}`}
                        expandControlOnReferenceStrip={
                          node.type === "gen-image" || node.type === "gen-video"
                        }
                        onExpandControlChange={setGenPromptExpandControl}
                        focusEditThumbCache={
                          (node.settings?.focusEditThumbCache as
                            Record<string, string> | undefined) || {}
                        }
                        promptReferenceItems={promptReferenceItems}
                      />
                    ) : !isCompactImageWidget || compactWidgetPromptOpen ? (
                      <div
                        className={`gen-prompt-panel-shell-placeholder pointer-events-none select-none ${
                          isDark ? "text-zinc-500" : "text-zinc-400"
                        }`}
                        style={{ height: 80, minHeight: 80 }}
                        aria-hidden
                      >
                        <div className="px-1 pt-1 text-sm leading-6">
                          {tUi("输入提示词...")}</div>
                      </div>
                    ) : null}
                  </div>
                </div>
                {node.type === "gen-video" && isSeedanceLikeMaterialsModel ? (
                  <input
                    ref={seedanceMaterialInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,video/mp4,video/quicktime,video/x-m4v,audio/mpeg,audio/wav,audio/mp4,audio/aac,audio/ogg,audio/x-flac,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                    className="hidden"
                    onChange={handleSeedanceMaterialFileChange}
                  />
                ) : null}

                {seedanceReplaceMenu ? (
                  <GenSeedanceReplaceMenu
                    menu={seedanceReplaceMenu}
                    isDark={isDark}
                    onClose={() => setSeedanceReplaceMenu(null)}
                    onReplace={(index) => {
                      seedanceReplaceIndexRef.current = index;
                      setSeedanceReplaceMenu(null);
                      setTimeout(
                        () => seedanceMaterialInputRef.current?.click(),
                        0,
                      );
                    }}
                  />
                ) : null}

                <GenSoraCharacterStrip
                  node={node}
                  isDark={isDark}
                  currentModel={currentModel}
                  characterLibrary={characterLibrary}
                  updateNode={updateNode}
                />

                {/* 常用提示词库：折叠时仅显示入口条；展开后占用上方提示词输入区，管理态由提示词区承载 */}
                {supportsPromptLibrary &&
                  !promptLibraryEditorOpen &&
                  localPromptLibraryCollapsed &&
                  !promptLibraryInToolbar && (
                    <div
                      data-node-header-toolbar
                      className={`mb-1 min-h-0 shrink-0 rounded-lg p-2 ${isDark ? "bg-transparent" : "bg-zinc-50"}`}
                    >
                      <button
                        type="button"
                        className="flex items-center gap-1 text-[11px] font-semibold"
                        onClick={() => setLocalPromptLibraryCollapsed(false)}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <span
                          className={isDark ? "text-white" : "text-zinc-700"}
                        >
                          {tUi("常用提示词库")}</span>
                        <ChevronRight
                          size={12}
                          className={isDark ? "text-white" : "text-zinc-500"}
                        />
                      </button>
                    </div>
                  )}
              </div>

              {showGenFullBottomToolbar ? (
                <GenFullBottomToolbarLazy
                  api={genFullToolbarApi}
                  chrome={genFullToolbarChrome}
                />
              ) : null}

              {/* 第三方 Comfly MJ 高级设置：挂在底栏下方 */}
              {isMidjourney && node.settings?.mjAdvancedOpen ? (
                <GenMjInstructionsPanel
                  node={node}
                  isDark={isDark}
                  edgeToEdge={isCompactFloatingPromptPanel}
                  thumbs={connectedReferenceStripSources
                    .filter((row) => row.mediaType === "image")
                    .map((row) => ({
                      key: String(row.refAssetId || row.imgSrc).trim(),
                      url: row.imgSrc,
                      thumbSrc: row.referenceThumbSrc || row.imgSrc,
                    }))}
                  updateNode={updateNode}
                />
              ) : null}
            </div>
            </PromptComposerPopup>
          </div>

          {/* 【新增】大图预览 Modal：点击黑色关闭、滚轮缩放、中键拖拽 */}
          {previewImageUrl && (
            <GenPreviewImageModal
              previewImageUrl={previewImageUrl}
              onClose={() => setPreviewImageUrl(null)}
            />
          )}

          {isFullRenderVariant && (
            <GenKlingOmniModelConnectionEffect
              node={node}
              currentModel={currentModel}
              connections={connections}
              nodes={nodes}
              setConnections={setConnections}
            />
          )}
          {(isFullRenderVariant || isCompactImageWidget) && (
            <GenVideoModelOverlayPanels
              node={node}
              isDark={isDark}
              isWan26={isWan26}
              isKlingOmni={isKlingOmni}
              isKlingV3={showsKlingSubjectUiModel(currentModel)}
              currentModel={currentModel}
              currentModelConfig={currentModelConfig}
              globalApiKey={globalApiKey}
              genUseAliyunOss={genUseAliyunOss}
              globalOssUploadEnabled={globalOssUploadEnabled}
              klingSubjectLibrary={klingSubjectLibrary}
              setKlingSubjectsOpen={setKlingSubjectsOpen}
              updateNode={updateNode}
              showKlingSubjectSelector={showKlingSubjectSelector}
              setShowKlingSubjectSelector={setShowKlingSubjectSelector}
              showKlingImageUploadPanel={showKlingImageUploadPanel}
              setShowKlingImageUploadPanel={setShowKlingImageUploadPanel}
              showAudioSegmentSelector={showAudioSegmentSelector}
              pendingAudioFile={pendingAudioFile}
              onAudioClose={() => {
                setShowAudioSegmentSelector(false);
                setPendingAudioFile(null);
                if (wan26AudioFileInputRef.current) {
                  wan26AudioFileInputRef.current.value = "";
                }
              }}
              onAudioConfirm={handleAudioSegmentConfirm}
              showVideoSegmentSelector={showVideoSegmentSelector}
              onVideoClose={() => {
                setShowVideoSegmentSelector(false);
                if (klingVideoFileInputRef.current) {
                  klingVideoFileInputRef.current.value = "";
                }
              }}
              onVideoSegmentConfirm={handleVideoSegmentConfirm}
            />
          )}
        </div>
      </div>
    );
  },
  areGenImageVideoNodeInlinePropsEqual as (
    prev: GenImageVideoNodeInlineProps,
    next: GenImageVideoNodeInlineProps,
  ) => boolean,
);
