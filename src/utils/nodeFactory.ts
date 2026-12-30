// 节点工厂函数
// 提取节点创建逻辑和默认尺寸配置

import type { CanvasNode } from '../types';
import { isMuseVideoModel, MUSE_VIDEO_VIP_DURATIONS } from './museVideo';
import { isSeedance26SoonModel, normalizeSeedance26SoonNodeSettings } from './seedance26Soon';
import { museVideoChannelGroup } from './soonVideoApi';
import { getModelSettings, getLastUsedModel, applyImageModelMemoryToNodeSettings, normalizeGptImage2AllNodeSettings, normalizeGptImage2NodeSettings } from './modelSettingsMemory';
import { isGptImage2ApiModel, isGptImage2OfficialFormatModel, isGptImage2TieredChannelModel, resolveGptImageFamilyApiQuality } from './gptImage2OfficialSize';
import { isAnyGptImageFalModel, normalizeAnyGptImageFalNodeSettings } from './gptImage2Fal';
import { normalizeNanoBanana2FalNodeSettings } from './nanoBanana2Fal';
import { normalizeGemini31FlashImageFalNodeSettings } from './nanoBanana2FlashFal';
import { normalizeGeminiNanoBanana21FalNodeSettings } from './nanoBanana21Fal';
import { normalizeNanoBanana3FalNodeSettings } from './nanoBanana3Fal';
import { normalizeGemini31FlashLiteImageFalNodeSettings } from './nanoBananaLiteFal';
import { normalizeNanoBananaFalNodeSettings } from './nanoBananaFal';
import { normalizeMuseImageFalNodeSettings } from './museImageFal';
import { isMaiImage25ProFalModel, normalizeMaiImage25ProFalNodeSettings } from './maiImage25ProFal';
import { isFibo2GenerateFalModel, normalizeFibo2GenerateFalNodeSettings } from './fibo2GenerateFal';
import { isQwenImage3FalModel, normalizeQwenImage3FalNodeSettings } from './qwenImage3Fal';
import { isMiniMaxH3ImageFalModel, normalizeMiniMaxH3ImageFalNodeSettings } from './minimaxH3ImageFal';
import { isKlingV4LongImageFalModel, normalizeKlingV4LongImageFalNodeSettings } from './klingV4LongImageFal';
import { isKlingV4ImageFalModel, normalizeKlingV4ImageFalNodeSettings } from './klingV4ImageFal';
import { isZImageTurboFalModel, normalizeZImageTurboFalNodeSettings } from './zImageTurboFal';
import { isMossImageFalModel, normalizeMossImageFalNodeSettings } from './mossImageFal';
import { isSeedream50LiteFalModel, normalizeSeedream50LiteFalNodeSettings } from './seedream50LiteFal';
import { isSeedream50ProFalModel, normalizeSeedream50ProFalNodeSettings } from './seedream50ProFal';
import { isSeedream55FalModel, normalizeSeedream55FalNodeSettings } from './seedream55Fal';
import { isGrokImagineImage20FalModel, normalizeGrokImagineImage20FalNodeSettings } from './grokImagineImage20Fal';
import { isGrokImagineImageFalModel, normalizeGrokImagineImageFalNodeSettings } from './grokImagineImageFal';
import { isBasicNanoBananaComflyModel, normalizeNanoBananaComflyNodeSettings } from '../config/api.constants';
import {
    isMiniMaxH3Model,
    isMiniMaxH3MaxFalModel,
    isWan30VideoFamily,
    isWan30ApiVideoModel,
    isWan30PrimeFalModel,
    isHappyWanComflyModel,
    METASO_HAPPYWAN_MODEL,
    isKling40VideoModel,
    isSeedAudioModel,
    isSeedance25SdolsModel,
    isSeedance26SdolsModel,
    isSeedance20FalModel,
    isSeedance20MiniFalModel,
    isSeedance20FastFalModel,
    isSeedance25FlashFalModel,
    isSeedance25FalModel,
    isSeedance26FalModel,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
} from '../config/api.constants';
import { normalizeMinimaxSpeechModelId, isMinimaxMusicModel, normalizeGenSpeechTaskMode } from './minimaxSpeech';
import { isGrokVoiceFalModel, normalizeGrokVoiceFalNodeSettings } from './grokVoiceFal';
import { isQwenAudio3TtsFalModel, normalizeQwenAudio3TtsFalNodeSettings } from './qwenAudio3TtsFal';
import { isHeygenVoiceFalModel, normalizeHeygenVoiceFalNodeSettings } from './heygenVoiceFal';
import { isGemini31FlashTtsFalModel, normalizeGemini31FlashTtsFalNodeSettings } from './gemini31FlashTtsFal';
import { isGemini38FlashTtsFalModel, normalizeGemini38FlashTtsFalNodeSettings } from './gemini38FlashTtsFal';
import { isMinimaxSpeechFalModel, normalizeMinimaxSpeechFalNodeSettings } from './minimaxSpeechFal';
import { isSeedAudioFalModel, normalizeSeedAudioFalNodeSettings } from './seedAudioFal';
import { isSeedAudio15FalModel, normalizeSeedAudio15FalNodeSettings } from './seedAudio15Fal';
import { isSeedAudioVideoTranslationFalModel, normalizeSeedAudioVtFalNodeSettings } from './seedAudioVideoTranslationFal';
import { isSeedAudioSoonModel, normalizeSeedAudioSoonNodeSettings } from './seedAudioSoon';
import { isElevenlabsMusicFalModel } from './elevenlabsMusicFal';
import { isMinimaxMusicFalModel } from './minimaxMusicFal';
import { resolveCanvasMusicModelId } from './audioNodeScene';
import { normalizeMiniMaxH3MaxFalNodeSettings } from './minimaxH3MaxFal';
import { normalizeWan30PrimeFalNodeSettings } from './wan30PrimeFal';
import { normalizeSeedance20FalNodeSettings } from './seedance20Fal';
import { normalizeSeedance20MiniFalNodeSettings } from './seedance20MiniFal';
import { normalizeSeedance20FastFalNodeSettings } from './seedance20FastFal';
import { normalizeSeedance25FlashFalNodeSettings } from './seedance25FlashFal';
import { normalizeSeedance25FalNodeSettings } from './seedance25Fal';
import { normalizeSeedance26FalNodeSettings } from './seedance26Fal';
import { isGoogleOmniOfficialModel } from '../config/googleOfficialModels';
import { isGeminiOmniFlashFalModel, isGeminiOmniFlashSoonModel, isKlingO3FalFamily, isFlux3VideoFalModel, isHappyHorseFalModel, isKlingV4FalModel, isViduQ3MixFalModel, isViduQ3VideoFalModel, isViduQ4FalModel } from '../config/api.constants';
import { normalizeGeminiOmniFlashFalNodeSettings } from './geminiOmniFlashFal';
import { normalizeGeminiOmniFlashSoonNodeSettings } from './geminiOmniFlashSoon';
import { normalizeKlingNative4kFalNodeSettings } from './klingNative4kFal';
import { normalizeHappyHorseFalNodeSettings } from './happyHorseFal';
import { isKling45Model, kling45Params } from './kling45Fal';
import { normalizeKlingV4FalNodeSettings } from './klingV4Fal';
import { normalizeViduQ3MixFalNodeSettings } from './viduQ3MixFal';
import { normalizeViduQ3FalNodeSettings } from './viduQ3Fal';
import { normalizeViduQ4FalNodeSettings } from './viduQ4Fal';
import { normalizeFlux3FalNodeSettings } from './flux3VideoFal';
import { normalizeVirtualTryOnNodeSettings } from './virtualTryOnFal';
import { normalizeIdV2vNodeSettings } from './idV2vFal';
import {
    calcCompactGenViewportDisplaySize,
    getCompactGenPreferredViewportRatio,
} from '../components/nodes/genImageVideo/utils/compactPreviewUtils';
import { defaultThreeDNodeSettings } from '../features/threeD/threeDModel';

/** 旧中文默认名：创建编号时与英文基名一并识别，避免并存「文本」与「Text」时编号回退 */
const NODE_TYPE_NAME_LEGACY_ALIASES: Record<string, readonly string[]> = {
    'input-image': ['上传', '文件'],
    'text-node': ['文本', '文字'],
    'gen-image': ['图片', '绘画', '生成图片'],
    'gen-video': ['视频', '生成视频'],
    'gen-3d': ['3D', '三维'],
    'world-3d': ['3D世界'],
    'three-d-studio': ['3D片场', '3D Studio'],
    'gen-music': ['音乐', '语音', 'Audio'],
    'gen-speech': ['语音', '音乐', 'Audio'],
    'custom-agent': ['自定义代理'],
    'shot-breakdown': ['逐步拉片'],
    'script-parse': ['脚本V2', '脚本 V2'],
    'image-tile': ['平铺'],
    'preview': ['预览节点', '预览'],
};

import { getNodeTypeName } from './nodeTypeNames';
export { getNodeTypeName } from './nodeTypeNames';

function matchNodeTypeNameNumber(name: string, baseNodeName: string, type: string): number {
    const aliases = [baseNodeName, ...(NODE_TYPE_NAME_LEGACY_ALIASES[type] || [])];
    for (const alias of aliases) {
        const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const numbered = name.match(new RegExp(`^${escaped}_(\\d+)$`, 'i'));
        if (numbered) return parseInt(numbered[1], 10);
        if (name.toLowerCase() === alias.toLowerCase()) return 0;
    }
    return -1;
}

// 获取节点默认尺寸
export function getNodeDefaultSize(type: string): { w: number; h: number } {
    switch (type) {
        case 'motion-control':
        case 'virtual-try-on':
        case 'video-relight':
            return { w: 250, h: 250 };
        case 'gen-video':
            return { w: 444, h: 250 };
        case 'gen-image':
            return { w: 250, h: 250 };
        case 'input-image':
            return { w: 250, h: 250 };
        case 'video-input':
            return { w: 360, h: 400 };
        case 'video-timeline':
            return { w: 700, h: 86 };
        case 'video-analyze':
            return { w: 400, h: 500 };
        case 'shot-breakdown':
            return { w: 380, h: 440 };
        case 'script-parse':
            return { w: 380, h: 440 };
        case 'storyboard-node':
            return { w: 600, h: 500 };
        case 'image-compare':
            return { w: 400, h: 350 };
        case 'image-tile':
            return { w: 360, h: 280 };
        case 'preview':
            return { w: 400, h: 420 };
        case 'text-node':
            return { w: 250, h: 250 };
        case 'novel-input':
            return { w: 400, h: 500 };
        case 'extract-characters-scenes':
            return { w: 400, h: 500 };
        case 'character-description':
        case 'scene-description':
            return { w: 400, h: 400 };
        case 'create-character':
        case 'create-scene':
            return { w: 350, h: 300 };
        case 'generate-character-video':
        case 'generate-scene-video':
            return { w: 400, h: 450 };
        case 'generate-character-image':
        case 'generate-scene-image':
            return { w: 400, h: 450 };
        case 'local-save':
            return { w: 320, h: 380 };
        case 'camera-movement':
            return { w: 340, h: 480 };
        case 'professional-camera':
            return { w: 320, h: 420 };
        case 'gen-music':
            return { w: 444, h: 250 };
        case 'gen-speech':
            return { w: 444, h: 250 };
        case 'custom-agent':
            return { w: 620, h: 800 };
        case 'canvas-node':
            return { w: 600, h: 500 };
        case 'rh-app':
            return { w: 340, h: 420 };
        case 'rh-comfy':
            return { w: 340, h: 420 };
        case 'jimeng-super-resolution':
            return { w: 250, h: 250 };
        case 'topaz-upscale':
            return { w: 250, h: 250 };
        case 'image-wash':
        case 'image-upscale':
        case 'fal-rembg':
            return { w: 250, h: 250 };
        case 'table-editor-node':
            return { w: 520, h: 420 };
        case 'storyboard-chart-node':
            return { w: 540, h: 480 };
        case 'doodle-canvas':
            return { w: 700, h: 300 }; // 更宽的矩形，确保工具栏有足够空间
        case 'director-3d':
            return { w: 260, h: 260 };
        case 'previs-stage':
            return { w: 560, h: 366 };
        case 'gen-3d':
            return { w: 375, h: 250 };
        case 'world-3d':
            return { w: 444, h: 250 };
        case 'three-d-studio':
            return { w: 300, h: 300 };
        case 'inpaint-crop':
            return { w: 340, h: 240 };
        case 'inpaint-stitch':
            return { w: 340, h: 380 };
        case 'global-perspective':
            return { w: 440, h: 400 };
        default:
            return { w: 260, h: 260 };
    }
}

// 创建新节点
export function createNode(
    id: string,
    type: string,
    x: number = 100,
    y: number = 100,
    nodeName?: string,
    defaultSettings?: Record<string, unknown>,
    existingNodes?: CanvasNode[]
): CanvasNode {
    const defaultSize = getNodeDefaultSize(type);
    const baseNodeName = getNodeTypeName(type);
    
    // 如果没有提供自定义名称，则自动生成带编号的名称
    let finalNodeName = nodeName || baseNodeName;
    
    if (!nodeName && existingNodes) {
        const AUDIO_NODE_TYPES = new Set(['gen-music', 'gen-speech']);
        const sameTypeNodes = AUDIO_NODE_TYPES.has(type)
            ? existingNodes.filter((node) => AUDIO_NODE_TYPES.has(node.type))
            : existingNodes.filter((node) => node.type === type);
        
        if (sameTypeNodes.length > 0) {
            // 查找已存在的编号（含旧中文默认名）
            const existingNumbers = sameTypeNodes
                .map(node => matchNodeTypeNameNumber(node.nodeName || '', baseNodeName, type))
                .filter(num => num >= 0);
            
            // 找到最大编号
            const maxNumber = existingNumbers.length > 0 ? Math.max(...existingNumbers) : -1;
            
            // 新节点的编号
            const newNumber = maxNumber + 1;
            
            // 如果已经有同类型节点，添加编号
            if (newNumber > 0) {
                finalNodeName = `${baseNodeName}_${newNumber}`;
            }
        }
    }
    
    // 初始化设置对象
    const settings: Record<string, unknown> = {};
    
    // 首先应用全局默认设置（如果提供）
    if (defaultSettings) {
        Object.assign(settings, defaultSettings);
    }
    
    // 然后应用特定类型的默认值（仅当全局默认未提供时）
    if ((type.includes('image') && type !== 'image-tile') || type === 'storyboard-chart-node') {
        const defaultModel = getLastUsedModel(type) || 'qwen-image-edit';
        if (!settings.model) settings.model = defaultModel;

        const modelMemory = getModelSettings(settings.model as string);
        // 生成图片节点：走完整记忆恢复（含 GPT Image 2 的 gptImage2*、质量、格式、异步等）
        // 本地桥接显式指定画幅时，不套用本地模型记忆里的 16:9 等，避免覆盖 ratio
        const agentExplicitRatio = defaultSettings?._agentExplicitRatio === true;
        const agentExplicitPrefs = defaultSettings?._agentExplicitGenPrefs === true || agentExplicitRatio;
        if (type === 'gen-image' && modelMemory && !agentExplicitPrefs) {
            applyImageModelMemoryToNodeSettings(settings.model as string, modelMemory, settings);
        } else if (modelMemory && !agentExplicitPrefs) {
            if (!settings.ratio && modelMemory.aspectRatio) settings.ratio = modelMemory.aspectRatio;
            if (!settings.resolution && modelMemory.resolution) settings.resolution = modelMemory.resolution;
            if (!settings.batchCount && modelMemory.imageCount) {
                settings.batchCount = modelMemory.imageCount;
                settings.batchSize = modelMemory.imageCount;
            }
        }

        if (!settings.ratio) settings.ratio = '1:1';
        if (!settings.resolution) {
            settings.resolution = isBasicNanoBananaComflyModel(settings.model as string) ? 'Auto' : '1K';
        }
        if (!settings.batchCount) settings.batchCount = 1;
        if (settings.batchSize == null) settings.batchSize = settings.batchCount;
        if (type === 'gen-image' && isGptImage2OfficialFormatModel(settings.model as string)) {
            normalizeGptImage2NodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'gpt-image-2-all') {
            normalizeGptImage2AllNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isGptImage2ApiModel(settings.model as string)) {
            settings.gptImageQuality = resolveGptImageFamilyApiQuality(
                settings.model as string,
                settings.gptImageQuality as string | undefined,
                modelMemory?.gptImageQuality,
            );
        }
        if (type === 'gen-image' && isAnyGptImageFalModel(settings.model as string)) {
            normalizeAnyGptImageFalNodeSettings(settings.model as string, settings as Record<string, unknown>);
        }
        // Agent 显式偏好：normalize 之后再写回，避免记忆默认 auto →「自适应 · 高」
        if (agentExplicitPrefs && defaultSettings) {
            if (defaultSettings.model) settings.model = defaultSettings.model;
            if (defaultSettings.gptImage2AspectRatio) {
                settings.gptImage2AspectRatio = defaultSettings.gptImage2AspectRatio;
            }
            if (
                defaultSettings.gptImage2Resolution &&
                String(defaultSettings.gptImage2Resolution).toLowerCase() !== 'auto'
            ) {
                settings.gptImage2Resolution = defaultSettings.gptImage2Resolution;
            }
            if (defaultSettings.ratio && String(defaultSettings.ratio).toLowerCase() !== 'auto') {
                settings.ratio = defaultSettings.ratio;
            }
            if (defaultSettings.resolution) settings.resolution = defaultSettings.resolution;
            if (type === 'gen-image' && isGptImage2OfficialFormatModel(settings.model as string)) {
                normalizeGptImage2NodeSettings(settings as Record<string, unknown>);
            }
        }
        if (type === 'gen-image' && settings.model === 'nano-banana-2-fal') {
            normalizeNanoBanana2FalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'gemini-3.1-flash-image-preview-fal') {
            normalizeGemini31FlashImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'gemini-nano-banana-2.1-fal') {
            normalizeGeminiNanoBanana21FalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'nano-banana-3-fal') {
            normalizeNanoBanana3FalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'gemini-3.1-flash-lite-image-fal') {
            normalizeGemini31FlashLiteImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'nano-banana-fal') {
            normalizeNanoBananaFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && settings.model === 'muse-image-fal') {
            normalizeMuseImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isMaiImage25ProFalModel(settings.model as string)) {
            normalizeMaiImage25ProFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isFibo2GenerateFalModel(settings.model as string)) {
            normalizeFibo2GenerateFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isQwenImage3FalModel(settings.model as string)) {
            normalizeQwenImage3FalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isMiniMaxH3ImageFalModel(settings.model as string)) {
            normalizeMiniMaxH3ImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isKlingV4LongImageFalModel(settings.model as string)) {
            normalizeKlingV4LongImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isKlingV4ImageFalModel(settings.model as string)) {
            normalizeKlingV4ImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isZImageTurboFalModel(settings.model as string)) {
            normalizeZImageTurboFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isMossImageFalModel(settings.model as string)) {
            normalizeMossImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isSeedream50LiteFalModel(settings.model as string)) {
            normalizeSeedream50LiteFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isSeedream50ProFalModel(settings.model as string)) {
            normalizeSeedream50ProFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isSeedream55FalModel(settings.model as string)) {
            normalizeSeedream55FalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isGrokImagineImage20FalModel(settings.model as string)) {
            normalizeGrokImagineImage20FalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isGrokImagineImageFalModel(settings.model as string)) {
            normalizeGrokImagineImageFalNodeSettings(settings as Record<string, unknown>);
        }
        if (type === 'gen-image' && isBasicNanoBananaComflyModel(settings.model as string)) {
            normalizeNanoBananaComflyNodeSettings(settings as Record<string, unknown>);
        }
        // 模型/Agent 显式指定的透明底，不能被节点设置记忆里的 auto/opaque 盖掉
        if (defaultSettings?.gptImageBackground) {
            settings.gptImageBackground = defaultSettings.gptImageBackground;
            if (String(defaultSettings.gptImageBackground).toLowerCase() === 'transparent') {
                settings.gptImageOutputFormat = defaultSettings.gptImageOutputFormat || 'png';
            }
        }
        if (defaultSettings?.seedreamBackground) {
            settings.seedreamBackground = defaultSettings.seedreamBackground;
        }
    }
    if (type === 'gen-image' || type === 'gen-video') {
        if (settings.compactImageWidget == null) settings.compactImageWidget = true;
        if (settings.isCollapsed == null) settings.isCollapsed = false;
    }

    if (type === 'gen-3d') {
        const threeDDefaults = defaultThreeDNodeSettings();
        for (const [key, value] of Object.entries(threeDDefaults)) {
            if (settings[key] == null) settings[key] = value;
        }
    }

    if (type === 'world-3d' && !settings.model) {
        settings.model = 'abot-world-0-fal';
    }
    
    if (type === 'text-node' && !settings.textNodeChatModel) {
        const lastChatModel = getLastUsedModel(type);
        if (lastChatModel) settings.textNodeChatModel = lastChatModel;
    }

    if (type === 'shot-breakdown') {
        if (!settings.chatModel) settings.chatModel = 'gemini-3-pro';
        if (!settings.shotBreakdownDims) {
            settings.shotBreakdownDims = { storyboard: true, cameraMoves: true, musicRef: true };
        }
        if (!settings.shotBreakdownStatus) settings.shotBreakdownStatus = 'idle';
    }

    if (type === 'script-parse') {
        if (!settings.chatModel) settings.chatModel = 'gemini-3-pro';
        if (settings.scriptParseShotCount == null) settings.scriptParseShotCount = 0;
        if (!settings.scriptParseStatus) settings.scriptParseStatus = 'idle';
        if (!settings.scriptParseStage) settings.scriptParseStage = 'confirm';
    }

    if (type === 'video-timeline') {
        settings.videoTimelineSources = [];
        settings.videoTimelineClips = [];
        settings.videoTimelinePixelsPerSecond = 12;
        settings.videoTimelineZoomVersion = 2;
        settings.videoTimelineCurrentTime = 0;
        settings.videoTimelinePreviewOpen = true;
        settings.videoTimelineMuted = true;
        settings.videoTimelineObjectFit = 'contain';
    }

    if ((type.includes('video') && type !== 'video-timeline' && type !== 'video-relight') || type === 'motion-control') {
        const defaultModel =
            type === 'motion-control'
                ? (getLastUsedModel(type) || 'kling-video-v2-6')
                : (getLastUsedModel(type) || 'sora-2');
        if (!settings.model) settings.model = defaultModel;
        
        // 尝试从记忆中读取该模型的设置
        const modelMemory = getModelSettings(settings.model as string);
        if (modelMemory) {
            if (!settings.ratio && modelMemory.aspectRatio) settings.ratio = modelMemory.aspectRatio;
            if (!settings.resolution && modelMemory.videoResolution) settings.resolution = modelMemory.videoResolution;
            if (!settings.duration && modelMemory.videoDuration) settings.duration = `${modelMemory.videoDuration}s`;
            if (modelMemory.seedanceVolcGenerateAudio != null) settings.seedanceVolcGenerateAudio = modelMemory.seedanceVolcGenerateAudio;
            if (modelMemory.seedanceVolcMcpWebSearch != null) settings.seedanceVolcMcpWebSearch = modelMemory.seedanceVolcMcpWebSearch;
            if (modelMemory.seedanceVolcIsUploadAsset != null) settings.seedanceVolcIsUploadAsset = modelMemory.seedanceVolcIsUploadAsset;
            if (modelMemory.seedanceVolcNsfw != null) settings.seedanceVolcNsfw = modelMemory.seedanceVolcNsfw;
            if (modelMemory.seedanceVolcCameraFixed != null) settings.seedanceVolcCameraFixed = modelMemory.seedanceVolcCameraFixed;
            if (modelMemory.seedanceGenerateAudio != null) settings.seedanceGenerateAudio = modelMemory.seedanceGenerateAudio;
            if (modelMemory.seedanceBitrateMode != null) settings.seedanceBitrateMode = modelMemory.seedanceBitrateMode;
            if (modelMemory.promptExpansionMode != null) settings.promptExpansionMode = modelMemory.promptExpansionMode;
            if (modelMemory.h3MaxFalTurbo != null) settings.h3MaxFalTurbo = modelMemory.h3MaxFalTurbo;
            if (modelMemory.h3MaxFalDirector != null) settings.h3MaxFalDirector = modelMemory.h3MaxFalDirector;
            if (modelMemory.h3MaxFalCameraControls != null) settings.h3MaxFalCameraControls = modelMemory.h3MaxFalCameraControls;
            if (modelMemory.h3MaxFalCameraTrajectory != null) settings.h3MaxFalCameraTrajectory = modelMemory.h3MaxFalCameraTrajectory;
            if (modelMemory.h3MaxFalLipSync != null) settings.h3MaxFalLipSync = modelMemory.h3MaxFalLipSync;
            if (modelMemory.h3MaxFalLipSyncTranscription != null) {
                settings.h3MaxFalLipSyncTranscription = modelMemory.h3MaxFalLipSyncTranscription;
            }
            if (modelMemory.h3MaxFalReframe != null) settings.h3MaxFalReframe = modelMemory.h3MaxFalReframe;
            if (modelMemory.h3MaxFalReferenceDirector != null) {
                settings.h3MaxFalReferenceDirector = modelMemory.h3MaxFalReferenceDirector;
            }
        }

        const mid = settings.model as string;
        if (isSeedance25SdolsModel(mid) || isSeedance26SdolsModel(mid)) {
            if (!settings.ratio) settings.ratio = 'Auto';
            if (!settings.resolution) settings.resolution = '720p';
            if (!settings.duration) settings.duration = '8s';
            if (settings.seedanceGenerateAudio == null) settings.seedanceGenerateAudio = true;
            if (!settings.seedanceOutputFormat) settings.seedanceOutputFormat = 'mp4';
        } else if (isSeedance20FalModel(mid)) {
            normalizeSeedance20FalNodeSettings(settings as Record<string, unknown>);
        } else if (isSeedance20MiniFalModel(mid)) {
            normalizeSeedance20MiniFalNodeSettings(settings as Record<string, unknown>);
        } else if (isSeedance20FastFalModel(mid)) {
            normalizeSeedance20FastFalNodeSettings(settings as Record<string, unknown>);
        } else if (isSeedance25FlashFalModel(mid)) {
            normalizeSeedance25FlashFalNodeSettings(settings as Record<string, unknown>);
        } else if (isSeedance25FalModel(mid)) {
            normalizeSeedance25FalNodeSettings(settings as Record<string, unknown>);
        } else if (isSeedance26FalModel(mid)) {
            normalizeSeedance26FalNodeSettings(settings as Record<string, unknown>);
        } else if (isMiniMaxH3Model(mid) || isMiniMaxH3MaxFalModel(mid)) {
            if (isMiniMaxH3MaxFalModel(mid)) {
                normalizeMiniMaxH3MaxFalNodeSettings(settings as Record<string, unknown>);
            } else {
                const nextDur = getDurationsForModel(mid);
                if (!settings.duration || !nextDur.includes(String(settings.duration))) {
                    settings.duration = nextDur.includes('5s') ? '5s' : nextDur[0] || '5s';
                }
                const nextRes = getResolutionsForModel(mid);
                if (!settings.resolution || !nextRes.includes(String(settings.resolution))) {
                    settings.resolution = nextRes[0] || '2K';
                }
            }
        } else if (isWan30VideoFamily(mid)) {
            if (!settings.ratio) settings.ratio = '16:9';
            if (!settings.duration) settings.duration = '5s';
            if (!settings.resolution) settings.resolution = '1080P';
            if (settings.wanAudio == null) settings.wanAudio = true;
            if (settings.promptExtend == null) settings.promptExtend = false;
            if (settings.wanWatermark == null) settings.wanWatermark = false;
            if (isWan30ApiVideoModel(mid) && settings.wan30Prime == null) {
                settings.wan30Prime = mid === 'wan-3.0-prime';
            }
            if (mid === 'wan-3.0-prime') {
                settings.model = 'wan-3.0';
                settings.wan30Prime = true;
            }
            if (isWan30PrimeFalModel(mid)) {
                normalizeWan30PrimeFalNodeSettings(settings as Record<string, unknown>);
            }
        } else if (mid === METASO_HAPPYWAN_MODEL.id) {
            settings.ratio ||= 'Auto';
            settings.duration ||= '5s';
            settings.resolution ||= '720p';
            settings.wanAudio ??= modelMemory?.wanAudio ?? true;
            settings.wanWatermark ??= modelMemory?.wanWatermark ?? false;
            settings.metasoGenerateTailFrame ??= modelMemory?.metasoGenerateTailFrame ?? false;
        } else if (isHappyWanComflyModel(mid)) {
            if (!settings.ratio) settings.ratio = '16:9';
            if (!settings.duration) settings.duration = '5s';
            if (!settings.resolution) settings.resolution = '720P';
            if (settings.promptExtend == null) settings.promptExtend = true;
            if (settings.wanWatermark == null) settings.wanWatermark = false;
        } else if (isSeedance26SoonModel(mid)) {
            normalizeSeedance26SoonNodeSettings(mid, settings);
        } else if (isKling40VideoModel(mid) || isMuseVideoModel(mid)) {
            const vip = isMuseVideoModel(mid) && museVideoChannelGroup(settings) === 'vip';
            if (!settings.ratio || (!vip && !getRatiosForModel(mid).includes(String(settings.ratio)))) settings.ratio = '16:9';
            if (!settings.duration || !(vip ? MUSE_VIDEO_VIP_DURATIONS : getDurationsForModel(mid)).includes(String(settings.duration))) settings.duration = isMuseVideoModel(mid) ? '10s' : '5s';
            if (!settings.resolution || !getResolutionsForModel(mid).includes(String(settings.resolution))) settings.resolution = getResolutionsForModel(mid)[0];
        } else if (
            mid === 'seedance-1.5-pro' ||
            mid === 'seedance-1.5-pro-api' ||
            mid === 'seedance-1-0-pro' ||
            mid === 'seedance-1-0-pro-api'
        ) {
            if (settings.seedanceVolcCameraFixed == null) settings.seedanceVolcCameraFixed = false;
            if (settings.seedanceGenerateAudio == null) settings.seedanceGenerateAudio = true;
        } else if (!modelMemory) {
            if (!settings.ratio) settings.ratio = '16:9';
            if (!settings.resolution) settings.resolution = '1080P';
        }
        if (isGeminiOmniFlashSoonModel(mid)) {
            normalizeGeminiOmniFlashSoonNodeSettings(settings as Record<string, unknown>);
        } else if (isGeminiOmniFlashFalModel(mid) || isGoogleOmniOfficialModel(mid)) {
            normalizeGeminiOmniFlashFalNodeSettings(settings as Record<string, unknown>, mid);
        }
        if (isKlingO3FalFamily(mid)) {
            normalizeKlingNative4kFalNodeSettings(settings as Record<string, unknown>, mid);
        }
        if (isHappyHorseFalModel(mid)) {
            normalizeHappyHorseFalNodeSettings(settings as Record<string, unknown>);
        }
        if (isKling45Model(mid)) Object.assign(settings, kling45Params(settings, mid));
        if (isKlingV4FalModel(mid)) {
            normalizeKlingV4FalNodeSettings(settings as Record<string, unknown>);
        }
        if (isViduQ3MixFalModel(mid)) {
            normalizeViduQ3MixFalNodeSettings(settings as Record<string, unknown>);
        }
        if (isViduQ3VideoFalModel(mid)) {
            normalizeViduQ3FalNodeSettings(settings as Record<string, unknown>, mid);
        }
        if (isViduQ4FalModel(mid)) {
            normalizeViduQ4FalNodeSettings(settings as Record<string, unknown>);
        }
        if (isFlux3VideoFalModel(mid)) {
            normalizeFlux3FalNodeSettings(settings as Record<string, unknown>);
        }
    }

    if (type === 'motion-control') {
        // 动作迁移节点：单独的 std/pro、声音与主体朝向开关
        if (!settings.klingMotionControlMode) settings.klingMotionControlMode = 'std';
        if (!settings.klingMotionControlCharacterOrientation) settings.klingMotionControlCharacterOrientation = 'image';
        if (settings.klingMotionControlWatermarkEnabled == null) settings.klingMotionControlWatermarkEnabled = false;
        if (!settings.klingVideoKeepSound) settings.klingVideoKeepSound = 'yes';
    }

    if (type === 'virtual-try-on') {
        normalizeVirtualTryOnNodeSettings(settings as Record<string, unknown>);
    }

    if (type === 'video-relight') {
        normalizeIdV2vNodeSettings(settings as Record<string, unknown>);
    }
    
    if (type === 'gen-music') {
        if (!settings.model) settings.model = resolveCanvasMusicModelId(getLastUsedModel(type) || 'suno-v6');
        else if (!isElevenlabsMusicFalModel(String(settings.model)) && !isMinimaxMusicFalModel(String(settings.model))) {
            settings.model = resolveCanvasMusicModelId(String(settings.model));
        }
        if (!settings.mode) settings.mode = 'inspiration';
        if (settings.musicComposerOpen == null) settings.musicComposerOpen = false;
        if (settings.musicPromptExpanded == null) settings.musicPromptExpanded = false;
        settings.audioScene = 'music';
    }

    if (type === 'gen-speech') {
        if (!settings.model || isMinimaxMusicModel(String(settings.model))) {
            settings.model = getLastUsedModel(type) || 'speech-2.6-hd';
            if (isMinimaxMusicModel(String(settings.model))) {
                settings.model = 'speech-2.6-hd';
            }
        }
        if (
            !isSeedAudioModel(String(settings.model))
            && !isSeedAudio15FalModel(String(settings.model))
            && !isSeedAudioVideoTranslationFalModel(String(settings.model))
            && !isSeedAudioSoonModel(String(settings.model))
            && !isGrokVoiceFalModel(String(settings.model))
            && !isQwenAudio3TtsFalModel(String(settings.model))
            && !isHeygenVoiceFalModel(String(settings.model))
            && !isGemini31FlashTtsFalModel(String(settings.model))
            && !isGemini38FlashTtsFalModel(String(settings.model))
            && !isMinimaxSpeechFalModel(String(settings.model))
        ) {
            settings.model = normalizeMinimaxSpeechModelId(String(settings.model));
        }
        if (isSeedAudio15FalModel(String(settings.model))) {
            normalizeSeedAudio15FalNodeSettings(settings);
        } else if (isSeedAudioSoonModel(String(settings.model))) {
            normalizeSeedAudioSoonNodeSettings(settings);
        } else if (isSeedAudioVideoTranslationFalModel(String(settings.model))) {
            normalizeSeedAudioVtFalNodeSettings(settings);
        } else if (isSeedAudioFalModel(String(settings.model))) {
            normalizeSeedAudioFalNodeSettings(settings);
        } else if (isGrokVoiceFalModel(String(settings.model))) {
            normalizeGrokVoiceFalNodeSettings(settings);
        } else if (isQwenAudio3TtsFalModel(String(settings.model))) {
            normalizeQwenAudio3TtsFalNodeSettings(settings);
        } else if (isHeygenVoiceFalModel(String(settings.model))) {
            normalizeHeygenVoiceFalNodeSettings(settings);
        } else if (isGemini31FlashTtsFalModel(String(settings.model))) {
            normalizeGemini31FlashTtsFalNodeSettings(settings);
        } else if (isGemini38FlashTtsFalModel(String(settings.model))) {
            normalizeGemini38FlashTtsFalNodeSettings(settings);
        } else if (isMinimaxSpeechFalModel(String(settings.model))) {
            normalizeMinimaxSpeechFalNodeSettings(settings);
        } else {
            if (!settings.voiceId) settings.voiceId = 'male-qn-qingse';
            settings.speechTaskMode = normalizeGenSpeechTaskMode(settings.speechTaskMode);
            if (settings.speechSpeed == null) settings.speechSpeed = 1;
            if (settings.speechVol == null) settings.speechVol = 1;
            if (settings.speechPitch == null) settings.speechPitch = 0;
        }
        if (settings.speechPromptOpen == null && settings.speechComposerOpen == null) {
            settings.speechComposerOpen = false;
        }
        if (settings.speechPromptExpanded == null) settings.speechPromptExpanded = false;
        if (settings.speechCloneVoiceId == null) settings.speechCloneVoiceId = '';
        settings.audioScene = isSeedAudioModel(String(settings.model)) ? 'sfx' : 'speech';
    }

    delete settings._agentExplicitRatio;
    delete settings._agentExplicitGenPrefs;

    // 绘画/视频：创建时按记忆比例定框（如 9:16 → 250×444），避免固定 1:1 / 16:9 空态
    let width = defaultSize.w;
    let height = defaultSize.h;
    if (type === 'gen-image' || type === 'gen-video') {
        const preferred = getCompactGenPreferredViewportRatio({
            type: type as CanvasNode['type'],
            settings,
        });
        if (preferred) {
            const sized = calcCompactGenViewportDisplaySize(preferred.w, preferred.h);
            width = sized.width;
            height = sized.height;
        }
    }

    return {
        id,
        type: type as CanvasNode['type'],
        x,
        y,
        width,
        height,
        content: '',
        prompt: '',
        settings: settings,
        nodeName: finalNodeName,
    };
}
