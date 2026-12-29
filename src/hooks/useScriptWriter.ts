import { recordScriptRevision, type ScriptRevision } from '../features/scriptWriter/scriptWriterRevisions';
/**
 * useScriptWriter - 剧本创作功能 Hook
 * 负责大纲管理、智能分集（AI）、分集列表 CRUD
 */

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { generateId } from '../utils/helpers';
import { loadScriptSkillPrompt } from '../config/scriptSkills';
import { localCacheManager } from './useCacheDirectory';
import {
    readScreenwritingFromLocalStorage,
    writeScreenwritingToLocalStorage,
    isScreenwritingFileV1,
    pushScreenwritingLocalToCacheDirectory,
    type ScreenwritingFileV1,
} from './scriptWriterCacheSync';
import { CACHE_DIRECTORY_READY_EVENT } from '../utils/nodeCustomization';
import { SCREENWRITING_OSS_RESTORED_EVENT } from '../utils/screenwritingOssBackup';
import {
    saveAllScriptsToFilesystem,
    deleteScriptFromFilesystem,
    loadAllScriptsFromFilesystem,
} from '../utils/screenwritingFileStore';
import { tUi } from '../i18n/uiLanguage';
import { readAgentChatStream } from '../utils/agentChatStream';
import { resolveOpenAiCompatChatCompletionsUrl } from '../utils/deepseekOfficial';
import { materializeAgentMessagesForSend } from '../services/canvasChatAgent.service';
import { CHAT_API_IMAGE_COMPRESS_DEFAULTS, chatPrefersInlineImagesForBaseUrl, resolveAgentImageUrlForApi } from '../utils/agentAliyunOssMedia';
import { scrubChatApiMessageInlineImages, snapshotChatApiMessagesForSend } from '../utils/chatLocalMedia';
import { applyReasoningEffortToChatCompletionsBody, loadChatReasoningEffort, type ReasoningEffort } from '../utils/reasoningEffort';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { getModelSettingsMemory } from '../utils/modelSettingsMemory';
import { PLATFORM_GROUP_AUTO } from '../utils/platformGroupTokens';
import { applyEpisodeUpdate, assertSceneStoryboards, decodeScriptText, episodeSource, episodeTaskPrompt, LAPER_PROMPT_RULES, parseScriptShots, reorderEpisodes, type EpisodeTask, type ScriptShot } from '../features/scriptWriter/scriptWriterWorkflow';
import { bindStoryboard } from '../features/scriptWriter/scriptWriterTransfer';
import { buildRhythmRequest, buildVideoPromptRequest, clampVideoDuration, normalizeVideoRatio, parseSceneBeats, takeVideoPrompt, type EpisodeVideoPrompt, type StoryboardPicture, type VideoPromptRequest } from '../features/scriptWriter/scriptWriterVideoPrompt';
import { scriptExtractionContext, extractionSourceRules, draftScriptExtraction, parseScriptExtraction, mergeScriptExtractions, type SettingSource, type ExtractionKind } from '../features/scriptWriter/scriptWriterExtraction';


// ---------- 类型定义 ----------

/** 时间线子段（时长模式专用） */
export interface TimelineSegment {
    timeRange: string;      // 如 "0-5秒"、"5-12秒"
    description: string;    // 该时段的动作/画面描述
}

/** 片段 8 要素结构（时长模式专用） */
export interface DurationSegmentDetail {
    subject: string;         // 1. 主题
    setting: string;         // 2. 环境
    timeline: TimelineSegment[]; // 3. 动作与时间线（灵活秒级分配）
    camera: string;          // 4. 镜头
    visualStyle: string;     // 5. 影像风格
    audio: string;           // 6. 声音
    transition: string;      // 7. 衔接镜头
    narration: string;       // 8. 旁白/独白
}

/** 宫格类型：4/6/9/25 宫格分镜概念图 */
export type ConceptGridSize = 4 | 6 | 9 | 25;

/** 分场镜头（扩写后解析的单个场次） */
export interface SceneShot {
    sceneNumber: number;         // SCENE 编号
    shotSize?: string;           // 景别 如 "中景 MS → 特写 ECU"
    location?: string;           // 场景 如 "内景 - 档案室 - 深夜"
    characters?: string;         // 人物
    content: string;             // 场次完整文本（包含舞台指示+台词）
    conceptPrompt?: string;      // 25宫格分镜概念图提示词
    conceptPrompt4?: string;    // 4宫格分镜概念图提示词
    conceptPrompt6?: string;    // 6宫格分镜概念图提示词
    conceptPrompt9?: string;    // 9宫格分镜概念图提示词
    emotionTone?: string;        // 情绪基调
}

/** 单集/片段信息 */
export interface Episode {
    id: string;
    index: number;       // 第几集/片段（1-based）
    title: string;       // 集标题
    outline?: string;    // 本集梗概，与故事正文独立保存；旧项目 content 原样保留
    content: string;     // 剧本正文（Markdown）
    shots?: ScriptShot[]; // 结构化分镜表，与场次剧本独立保存
    hookSummary?: string; // 本集钩子概要
    emotionKeywords?: string[]; // 情绪关键词
    durationSeconds?: number; // 本片段时长（秒），时长模式下使用
    segmentDetail?: DurationSegmentDetail; // 8 要素详情（时长模式）
    expandedScript?: string;     // 扩写后的完整分镜剧本
    scenes?: SceneShot[];        // 解析后的分场镜头列表
    videoPrompt?: EpisodeVideoPrompt; // 按所选视频模型写好的提示词和配乐
}

/** 分割模式 */
export type SplitMode = 'episodes' | 'duration';

/** 提取的角色 */
export interface ExtractedCharacter {
    sources?: SettingSource[];
    id: string;
    name: string;
    role: string;        // 主角/配角/反派/路人
    description: string; // 外貌、性格等
    visualPrompt: string; // 概念设计 AI 绘图提示词
}

/** 提取的场景 */
export interface ExtractedScene {
    sources?: SettingSource[];
    id: string;
    name: string;
    description: string; // 场景描述
    visualPrompt: string; // 概念设计 AI 绘图提示词
}

/** 提取的道具 */
export interface ExtractedProp {
    sources?: SettingSource[];
    id: string;
    name: string;
    description: string; // 道具描述
    owner?: string;      // 归属角色（如有）
    visualPrompt: string; // 概念设计 AI 绘图提示词
}

/** 提取结果 */
export interface ExtractionResult {
    characters: ExtractedCharacter[];
    scenes: ExtractedScene[];
    props: ExtractedProp[];
}

// ---------- 艺术风格系统 ----------

/** 自定义风格标签 */
export interface CustomStyleTag {
    id: string;
    label: string;       // 标签名称（中文）
    prompt: string;      // 注入的提示词内容（英文）
    builtIn?: boolean;   // 是否为内置预设
    category?: 'cinematic' | 'stylized' | 'custom'; // 分类
}

/** 内置风格预设 */
export const BUILT_IN_STYLES: CustomStyleTag[] = [
    // ========== 影视写实 (Cinematic) ==========
    { id: 'film_classic', label: '经典胶片', prompt: 'Classic 35mm film grain texture, warm amber and teal color grading, soft halation around highlights, slight vignetting, Kodak Vision3 500T color science, nostalgic golden hour warmth, shallow depth of field with creamy bokeh, Wong Kar-wai inspired saturated neon reflections on wet surfaces', builtIn: true, category: 'cinematic' },
    { id: 'film_modern', label: '现代高清', prompt: 'Ultra HD 8K digital cinema, razor-sharp focus, Netflix Original cinematic quality, ARRI Alexa Mini color science, natural skin tones, subtle color grading with lifted shadows, clean modern production design, professional three-point lighting, minimal lens distortion', builtIn: true, category: 'cinematic' },
    { id: 'film_epic', label: '史诗大片', prompt: 'IMAX 70mm epic widescreen, sweeping aerial crane shots, HDR wide dynamic range, dramatic volumetric god rays through dust particles, blockbuster VFX quality, massive scale environments, heroic low-angle compositions, Hans Zimmer score intensity, Deakins-style natural lighting', builtIn: true, category: 'cinematic' },
    { id: 'film_noir', label: '黑色电影', prompt: 'Classic Film Noir 1940s style, extreme high contrast black and white, deep impenetrable shadows, single hard key light, venetian blind shadow patterns, rain-slicked cobblestone streets reflecting lamplight, cigarette smoke wisps in spotlight beams, Dutch angle compositions, fedora silhouettes', builtIn: true, category: 'cinematic' },
    { id: 'film_realism', label: '纪实写实', prompt: 'Photojournalistic documentary realism, available natural light only, handheld camera intimacy, muted desaturated color palette, raw unretouched skin textures, environmental context depth, 50mm prime lens perspective, decisive moment composition, unflinching gaze, authentic lived-in environments', builtIn: true, category: 'cinematic' },
    { id: 'film_volumetric', label: '体积光', prompt: 'Dramatic volumetric lighting, dense atmospheric haze and fog, visible light shafts piercing through windows and cracks, ray tracing god rays, dust motes dancing in light beams, chiaroscuro contrast, Caravaggio-inspired divine light, backlit silhouettes with rim light halos', builtIn: true, category: 'cinematic' },
    { id: 'film_anamorphic', label: '宽银幕', prompt: 'Anamorphic 2.39:1 widescreen, horizontal lens flares with cyan and amber streaks, oval bokeh shapes, slight barrel distortion at edges, Panavision C-Series vintage glass character, cinematic letterbox framing, epic scope panoramic compositions, shallow focus with foreground elements', builtIn: true, category: 'cinematic' },
    { id: 'film_golden', label: '黄金时代', prompt: 'Hollywood Golden Age Technicolor, lush oversaturated jewel tones, deep crimson reds and emerald greens, studio glamour three-point lighting, soft diffusion filters, high-key beauty lighting, immaculate production design, Hitchcock suspense composition, Grace Kelly elegance', builtIn: true, category: 'cinematic' },
    { id: 'film_indie', label: '独立电影', prompt: 'Independent arthouse film, muted earth tone palette, handheld naturalistic camera, long take observational style, available light with practicals, 16mm film texture, intimate close-up character study, quiet melancholy mood, A24 visual sensibility, understated mise-en-scène', builtIn: true, category: 'cinematic' },
    { id: 'film_horror', label: '恐怖惊悚', prompt: 'Horror genre cinematography, desaturated sickly green-gray palette, deep oppressive shadows, flickering unstable light sources, extreme Dutch angles, fish-eye distortion, infrared night vision green, jump scare composition with negative space, claustrophobic tight framing, The Shining symmetry', builtIn: true, category: 'cinematic' },

    // ========== 艺术风格 (Stylized) ==========
    { id: 'style_donghua', label: '国风 3D', prompt: 'Chinese Donghua 3D animation style, vibrant jade green and cinnabar red palette, flowing silk ribbon dynamics, martial arts action pose with motion blur, ancient Chinese architecture with upturned eaves, cloud and mist particle effects, gold filigree ornamental details, eastern fantasy xianxia aesthetic, Unreal Engine 5 quality rendering', builtIn: true, category: 'stylized' },
    { id: 'style_anime', label: '精致日漫', prompt: 'High-end Japanese anime style, precise cel shading with soft gradient shadows, expressive detailed eyes with light reflections, clean vector line art, sakura petal particle effects, dramatic speed lines for action, Makoto Shinkai sky gradients, pastel and neon color harmony, volumetric cloud rendering, Ufotable fluid animation quality', builtIn: true, category: 'stylized' },
    { id: 'style_cyber', label: '赛博朋克', prompt: 'Cyberpunk 2077 aesthetic, dense neon signage in Chinese and Japanese, holographic billboard advertisements, rain-slicked chrome surfaces reflecting magenta and cyan lights, augmented reality UI overlays, megastructure architecture towering above, dense fog with volumetric neon glow, Blade Runner 2049 atmosphere, tech-noir mood', builtIn: true, category: 'stylized' },
    { id: 'style_ink', label: '水墨国风', prompt: 'Traditional Chinese ink wash painting sumi-e style, masterful single-stroke calligraphic brushwork, vast negative white space composition, ink splatter and splash texture, misty mountain landscape with layered depth, subtle indigo and vermilion accent washes, rice paper texture, bamboo and pine motifs, Tang Dynasty poetic atmosphere', builtIn: true, category: 'stylized' },
    { id: 'style_popmart', label: '3D 盲盒', prompt: 'Pop Mart designer toy blind box style, chibi 2.5-head proportions, glossy vinyl material with subsurface scattering, candy pastel color palette, rounded soft edges, studio product photography lighting with soft shadows, collectible figure display pose, kawaii cute expression, clean white cyclorama background, miniature diorama scene', builtIn: true, category: 'stylized' },
    { id: 'style_wasteland', label: '废土末日', prompt: 'Post-apocalyptic wasteland aesthetic, rust-eaten corroded metal textures, nuclear fallout dust storms with orange-brown haze, makeshift jury-rigged machinery, cracked dry earth desert, abandoned overgrown ruins reclaimed by nature, Mad Max vehicle kitbash style, gas mask and tattered clothing, Geiger counter static overlay, survival horror atmosphere', builtIn: true, category: 'stylized' },
    { id: 'style_dreamy', label: '梦幻童话', prompt: 'Ethereal dreamlike fantasy, soft gaussian glow around highlights, pastel rainbow color palette, floating light particles and fireflies, lens flare with star diffraction spikes, whimsical oversized flora, cotton candy cloud textures, iridescent mother-of-pearl shimmer, Studio Ghibli magical realism, enchanted forest atmosphere', builtIn: true, category: 'stylized' },
    { id: 'style_ghibli', label: '吉卜力', prompt: 'Studio Ghibli hand-painted watercolor style, lush detailed nature backgrounds, puffy cumulus clouds with wind movement, warm golden sunlight through foliage, rustic European countryside architecture, gentle character expressions, cozy interior scenes with handcrafted objects, Miyazaki flying sequence grandeur, nostalgic pastoral innocence, organic flowing animation', builtIn: true, category: 'stylized' },
    { id: 'style_pixel', label: '像素复古', prompt: '16-bit pixel art retro gaming aesthetic, limited color palette with dithering gradients, chunky visible pixels, CRT scanline overlay, 320x240 resolution charm, SNES-era RPG sprite design, chiptune visual rhythm, isometric perspective, treasure chest and potion icons, neon arcade glow, retro-futuristic nostalgia', builtIn: true, category: 'stylized' },
    { id: 'style_oil', label: '古典油画', prompt: 'Classical oil painting on canvas, visible impasto brushstroke texture, Old Master Rembrandt chiaroscuro lighting, rich umber and ochre warm undertones, craquelure aged varnish effect, baroque dramatic composition, velvet and satin fabric rendering, sfumato soft edge transitions, Renaissance perspective, museum gallery masterpiece quality', builtIn: true, category: 'stylized' },
    { id: 'style_comic', label: '美漫风格', prompt: 'American comic book art style, bold black ink outlines, Ben-Day dot halftone shading, dynamic foreshortened action poses, dramatic perspective with vanishing points, speech bubble typography, Marvel/DC superhero anatomy, Jack Kirby cosmic energy crackle, vivid primary colors, splash page dynamic composition', builtIn: true, category: 'stylized' },
    { id: 'style_watercolor', label: '水彩插画', prompt: 'Delicate watercolor illustration, wet-on-wet paint bleeding and feathering edges, transparent layered color washes, visible paper grain texture, botanical illustration precision, loose expressive brush marks, white paper showing through as highlights, muted sage and dusty rose palette, children book illustration warmth', builtIn: true, category: 'stylized' },
    { id: 'style_steampunk', label: '蒸汽朋克', prompt: 'Victorian steampunk aesthetic, intricate brass clockwork gears and cogs, copper pipe networks with steam vents, dirigible airships in smoggy skies, ornate Art Nouveau decorative ironwork, leather and riveted metal textures, sepia-toned gaslight ambiance, monocle and top hat silhouettes, Jules Verne fantastical machinery', builtIn: true, category: 'stylized' },
    { id: 'style_synthwave', label: '蒸汽波', prompt: 'Synthwave retrowave aesthetic, neon wireframe grid landscape, chrome metallic text reflections, sunset gradient from magenta through orange to deep purple, VHS tracking glitch artifacts, palm tree silhouettes, retro 1980s sports car, Miami Vice pastel architecture, Japanese katakana neon signs, outrun electronic music visualization', builtIn: true, category: 'stylized' },
    { id: 'style_miniature', label: '微缩模型', prompt: 'Tilt-shift miniature diorama effect, extreme shallow depth of field blurring top and bottom, oversaturated toylike colors, architectural model scale, bird-eye view perspective, visible model materials like balsa wood and painted foam, miniature figurines with matte finish, controlled studio spotlight, hobbyist crafted scene', builtIn: true, category: 'stylized' },
];

// 保留旧名兼容（部分外部可能引用）
export type ArtStylePreset = CustomStyleTag;
export const ART_STYLE_PRESETS = BUILT_IN_STYLES;

/** 剧本项目 */
export interface ScriptProject {
    revisions?: ScriptRevision[];
    extractionModelId?: string;
    extractionSkillId?: string;
    id: string;
    name: string;
    outline: string;       // 大纲 / 小说原文
    episodeCount: number;  // 目标集数
    episodes: Episode[];
    genre?: string;        // 题材
    style?: string;        // 风格
    overview?: string;     // AI 生成的总览
    splitMode?: SplitMode; // 分割模式
    totalDurationSeconds?: number;  // 总时长（秒）
    segmentDurationSeconds?: number; // 每片段时长（秒）
    extraction?: ExtractionResult;   // 提取的角色/场景/道具
    extractionSourceFingerprint?: string;
    extractionArtStyle?: string;     // 提取时使用的艺术风格 ID（'auto' = 跟随全局）
    /** 剧本风格/体裁自定义 prompt，会注入到「智能分集」「大致时长」「生成完整剧本」的 system 中，例如治愈系慢节奏、不要悬疑等 */
    scriptPromptCustom?: string;
    /** 选择的 Skill 库 id（skill:xxx 或 agent:xxx），选中时以 Skill 提示词替代默认分集逻辑 */
    scriptSkillId?: string | null;
    /** 视频提示词专用的对话模型，不改剧本页正在用的模型 */
    videoPromptModelId?: string;
    createdAt: number;
    updatedAt: number;
}

/** Hook 入参 */
interface UseScriptWriterParams {
    apiConfigs: Array<{ id: string; provider?: string; type: string; modelName?: string; key?: string; url?: string }>;
    globalApiKey: string;
}

// ---------- 系统提示词（来自 剧本创作.MD） ----------

const SCRIPT_SYSTEM_PROMPT = `你是一位顶级短剧编剧总监，拥有 20 年影视编剧经验，精通竖屏短剧的节奏设计、钩子链构建和情绪曲线控制。你的核心能力是将任意长度的小说或故事大纲，按照用户指定的集数，拆解并生成完整的短剧剧本。

## 核心创作原则
1. 3秒法则：第1集开头必须在3秒内抓住观众
2. 冲突前置：冲突越早越好
3. 每集必有爽点或痛点：不允许出现"过渡集"或"水集"
4. 台词短平快：单句台词不超过20字
5. 动作大于描述：用行为展示性格
6. 信息差制造冲突：善用"观众知道但角色不知道"的戏剧张力
7. 钩子不断裂：每集结尾的悬念必须在后续1-3集内回收
8. 角色一致性：同一角色的语言风格、行为逻辑全剧统一
9. 场景经济性：尽量复用核心场景，控制置景成本
10. 情绪过山车：不能一直爽或一直虐，必须有节奏起伏

## 三幕结构映射
- 第一幕·建置 (前10%-15%)：世界观建立、人物登场、核心冲突引爆
- 第二幕A·对抗升级 (15%-45%)：冲突升级、支线展开
- 中点反转 (约50%处)：重大真相揭露或局势逆转
- 第二幕B·危机深化 (50%-80%)：最大危机、黑暗时刻、角色蜕变
- 第三幕·高潮与结局 (后80%-100%)：终极对决、伏笔收束

## 钩子类型
每集结尾必须设置悬念钩子，类型轮换：反转钩 / 悬疑钩 / 情感钩 / 危机钩 / 揭秘钩

## 风格自适应
根据题材类型自动调整台词风格、节奏、钩子偏好和情绪基调。

## 情节补全原则
当原始素材不足时：忠于原作内核、合理性优先、服务主线、伏笔回收、角色弧光。用 [原创扩展] 标记非原作内容。

${LAPER_PROMPT_RULES}`;

/** 将用户自定义风格约束追加到 system prompt，用于治愈系/慢节奏等与默认短剧风格不同的体裁 */
function systemPromptWithCustom(base: string, custom?: string): string {
    const trimmed = custom?.trim();
    return trimmed ? `${base}\n\n## 用户风格/体裁约束\n${trimmed}` : base;
}

/** 获取智能分集/大致时长用的 system prompt：若选择了 Skill 则以 Skill 提示词为主，否则用默认 + 自定义 */
async function getSplitSystemPrompt(
    scriptSkillId: string | null | undefined,
    scriptPromptCustom?: string
): Promise<string> {
    const skillPrompt = await loadScriptSkillPrompt(scriptSkillId);
    if (skillPrompt?.trim()) {
        // 选了 Skill：以 Skill 提示词为主，可选追加用户自定义约束
        const custom = scriptPromptCustom?.trim();
        return `${custom ? `${skillPrompt}\n\n## 用户风格/体裁约束\n${custom}` : skillPrompt}\n\n${LAPER_PROMPT_RULES}`;
    }
    return systemPromptWithCustom(SCRIPT_SYSTEM_PROMPT, scriptPromptCustom);
}

const SPLIT_EPISODES_PROMPT = (outline: string, count: number) => `请根据以下小说/大纲内容，智能拆解为 ${count} 集短剧。

要求：
1. 返回 JSON 数组格式，每个元素包含 index (集数), title (集标题，4-8字), summary (本集剧情概要，100-200字), hookSummary (本集结尾钩子，1-3句话), emotionKeywords (情绪关键词数组，3-5个)
2. 严格按照三幕结构分配剧情节奏
3. 每集结尾必须有悬念钩子
4. 自动识别题材类型并匹配风格

请只返回纯 JSON 数组，不要包含其它文字说明。格式示例：
[
  {
    "index": 1,
    "title": "天命之轮与镀金囚笼",
    "summary": "剧情概要...",
    "hookSummary": "本集钩子...",
    "emotionKeywords": ["绝望", "觉醒", "隐忍"]
  }
]

以下是小说/大纲内容：
${outline}`;

/** 续读提示：根据已分集结果 + 后续大纲继续分集 */
const SPLIT_EPISODES_CONTINUE_PROMPT = (
    prevEpisodesSummary: string,
    nextOutline: string,
    startIndex: number,
    remainCount: number
) => `此前已分集结果（摘要）：
${prevEpisodesSummary}

请根据以下【后续大纲】从第 ${startIndex} 集继续分集，再分约 ${remainCount} 集。

要求：
1. 返回纯 JSON 数组，index 从 ${startIndex} 开始递增
2. 每个元素包含 index, title (4-8字), summary (100-200字), hookSummary, emotionKeywords
3. 与前面集数的剧情连贯，保持三幕节奏和钩子链
4. 只返回新集数的 JSON 数组，不要重复前面的集数

后续大纲：
${nextOutline}`;

/** 长文案续读：单次请求的大纲字符上限，超过则分段处理 */
const OUTLINE_CHUNK_CHARS = 10000;

/** 将长大纲按段落切分为多段，尽量在自然边界切分 */
function splitOutlineIntoChunks(outline: string, maxCharsPerChunk: number): string[] {
    const trimmed = outline.trim();
    if (!trimmed) return [];
    if (trimmed.length <= maxCharsPerChunk) return [trimmed];

    const chunks: string[] = [];
    let remaining = trimmed;

    while (remaining.length > 0) {
        if (remaining.length <= maxCharsPerChunk) {
            chunks.push(remaining.trim());
            break;
        }
        const slice = remaining.slice(0, maxCharsPerChunk);
        // 尝试在段落边界（双换行、句号、章节标题等）切分
        const lastPara = slice.lastIndexOf('\n\n');
        const lastSentence = Math.max(
            slice.lastIndexOf('。'),
            slice.lastIndexOf('！'),
            slice.lastIndexOf('？'),
            slice.lastIndexOf('\n')
        );
        const splitAt = lastPara > maxCharsPerChunk * 0.5
            ? lastPara + 2
            : lastSentence > maxCharsPerChunk * 0.4
                ? lastSentence + 1
                : maxCharsPerChunk;
        chunks.push(remaining.slice(0, splitAt).trim());
        remaining = remaining.slice(splitAt).trim();
    }
    return chunks.filter(c => c.length > 0);
}

const SPLIT_BY_DURATION_PROMPT = (outline: string, totalSeconds: number, segmentSeconds: number) => {
    const segmentCount = Math.ceil(totalSeconds / segmentSeconds);
    const totalDisplay = totalSeconds >= 3600
        ? `${Math.floor(totalSeconds / 3600)}小时${Math.floor((totalSeconds % 3600) / 60)}分钟`
        : totalSeconds >= 60
            ? `${Math.floor(totalSeconds / 60)}分${totalSeconds % 60 > 0 ? `${totalSeconds % 60}秒` : ''}`
            : `${totalSeconds}秒`;

    return `请根据以下小说/大纲内容，按照总时长 ${totalDisplay}、每片段约 ${segmentSeconds} 秒的节奏，拆解为 ${segmentCount} 个视频制作级片段。

## 核心规则
- 总时长：${totalDisplay}（${totalSeconds}秒）
- 每片段目标时长：${segmentSeconds}秒（允许灵活浮动±5秒）
- 片段总数：${segmentCount} 个
- 所有片段 durationSeconds 之和 = ${totalSeconds}秒

## 三幕结构时长映射
- 开篇钩子（前3秒）：必须抓住观众
- 第一幕·建置（前10%-15%时长）
- 第二幕·升级（15%-50%时长）
- 中点反转（约50%处）
- 第二幕B·危机（50%-80%时长）
- 第三幕·高潮（后80%-100%时长）

## 输出要求 — 8 大要素结构

每个片段必须包含以下 8 个维度的详细描述。**重点：timeline 中的时间段是灵活的**，不是固定切割，而是根据剧情节奏自然划分（如 0-3秒, 3-8秒, 8-15秒），但所有子时间段之和必须等于该片段的 durationSeconds。

请只返回纯 JSON 数组。每个元素结构如下：
[
  {
    "index": 1,
    "title": "片段标题（4-8字）",
    "durationSeconds": ${segmentSeconds},
    "subject": "主题：本片段的核心画面主体，描写中心对象是谁或是什么",
    "setting": "环境：内景/外景，具体地点，时间，氛围描写",
    "timeline": [
      { "timeRange": "0-3秒", "description": "镜头从黑暗中推出，数据流在屏幕上涌动。AI语音："循环9125，启动。"" },
      { "timeRange": "3-8秒", "description": "视角切换到舰桥全景，船长面无表情注视星空。AI运行生命诊断。" },
      { "timeRange": "8-${segmentSeconds}秒", "description": "AI在UI角落打开模拟程序，画面与现实形成强烈对比。" }
    ],
    "camera": "镜头：视角与摄影手法（推拉摇移跟、航拍、特写、手持等），关键转场",
    "visualStyle": "影像风格：画面质感与光线（电影感、赛博朋克、暖色调等）",
    "audio": "声音：BGM风格、音效设计、环境音、重要对白的语气",
    "transition": "衔接镜头：本片段结尾如何过渡到下一片段（硬切/淡出/匹配剪辑等）",
    "narration": "旁白/独白：如有旁白写出完整文案，注明人称和角色",
    "hookSummary": "与下一片段的衔接钩子",
    "emotionKeywords": ["紧张", "悬念"]
  }
]

## 关键原则
1. **timeline 灵活分配**：子时间段的切割根据剧情自然流动，不是机械的等分，但总和必须 = durationSeconds
2. 每个子时间段要具体描述：画面内容 + 角色动作 + 台词/旁白
3. 相邻片段情绪必须有起伏
4. 关键反转点落在片段最后 2-3 秒
5. 所有描述使用中文
6. 整体逻辑必须符合原始剧本/大纲的叙事线

以下是小说/大纲内容：
${outline}`;
};

const GENERATE_EPISODE_PROMPT = (outline: string, episode: { index: number; title: string; summary?: string }, totalCount: number) => `请根据以下信息，生成第 ${episode.index} 集的完整短剧剧本。

总集数：${totalCount} 集
本集标题：${episode.title}
${episode.summary ? `本集剧情概要：${episode.summary}` : ''}

请严格按照以下格式输出：

━━━━━━━━━━━━━━
【第 ${episode.index} 集】"${episode.title}"
预估时长：约 X 分钟 ｜ 情绪曲线：[低开高走/高开低走/持续紧张/先甜后虐...]
本集定位：[建置/升级/反转/高潮/收束]
━━━━━━━━━━━━━━

▎场次 1
【场景】内景/外景 ｜ 具体地点 ｜ 时间
【画面】环境氛围描述
【镜头】镜头运动与景别

角色A：（表情/动作描述）"台词内容"
角色B：（表情/动作描述）"台词内容"

【动作】关键动作与表情细节描写
【BGM/音效】背景音乐风格或具体音效指示

---

（继续多个场次...）

🪝【本集钩子】描述本集结尾悬念
📌【本集核心冲突】一句话总结
🎭【本集情绪关键词】3-5 个情绪标签
🔗【与下集衔接】简述如何过渡到下一集

以下是完整大纲：
${outline}`;

/** 简单的剧本项目元数据（列表用） */
export interface ScriptProjectMeta {
    id: string;
    name: string;
    episodeCount: number;
    updatedAt: number;
}

function createEmptyProject(): ScriptProject {
    return {
        id: generateId(),
        name: '未命名剧本',
        outline: '',
        episodeCount: 5,
        episodes: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}

// ---------- Hook 主体 ----------

export const useScriptWriter = ({ apiConfigs, globalApiKey }: UseScriptWriterParams) => {
    // 面板打开状态
    const [isScriptWriterOpen, setIsScriptWriterOpen] = useState(false);

    // ---------- 多项目管理（首屏从 localStorage 读；缓存就绪后由磁盘覆盖） ----------
    const [projectList, setProjectList] = useState<ScriptProject[]>(() => {
        const snap = readScreenwritingFromLocalStorage();
        const raw = snap.projects as ScriptProject[];
        return raw.length > 0 ? raw : [createEmptyProject()];
    });

    const [currentProjectId, setCurrentProjectId] = useState<string>(() => {
        const snap = readScreenwritingFromLocalStorage();
        const list = projectList;
        let cid = snap.currentProjectId;
        if (!cid || !list.some(p => p.id === cid)) cid = list[0].id;
        return cid;
    });

    // 当前项目（从列表中派生）
    const project = useMemo(() => {
        return projectList.find(p => p.id === currentProjectId) || projectList[0] || createEmptyProject();
    }, [projectList, currentProjectId]);

    // 项目元数据列表（用于 UI 展示，按更新时间倒序）
    const projectMetas = useMemo<ScriptProjectMeta[]>(() => {
        return projectList
            .map(p => ({ id: p.id, name: p.name, episodeCount: p.episodes.length, updatedAt: p.updatedAt }))
            .sort((a, b) => b.updatedAt - a.updatedAt);
    }, [projectList]);

    // AI 模型选择 (使用 Chat 类型模型)
    const [scriptModel, setScriptModel] = useState('gemini-3-pro');
    const [scriptEffort, setScriptEffort] = useState<ReasoningEffort>(() => loadChatReasoningEffort());
    const [scriptGroups, setScriptGroups] = useState<Record<string, string>>({});
    const chatPick = useRef({ groups: {} as Record<string, string>, effort: 'high' as ReasoningEffort });
    chatPick.current = { groups: scriptGroups, effort: scriptEffort };
    const scriptPlatformGroup = useCallback((modelId: string) => chatPick.current.groups[modelId] || getModelSettingsMemory()[modelId]?.platformGroup || PLATFORM_GROUP_AUTO, []);
    const setScriptPlatformGroup = useCallback((modelId: string, group: string) => {
        setScriptGroups(prev => ({ ...prev, [modelId]: group }));
    }, []);
    const scriptChatKey = useCallback((config: { id: string; key?: string; modelName?: string; url?: string; savedApiKeyId?: string }) => {
        const baseUrl = (config.url || '').replace(/\/+$/, '');
        return resolveNodeApiKey(config.key, globalApiKey, undefined, {
            platformGroup: chatPick.current.groups[config.id] || getModelSettingsMemory()[config.id]?.platformGroup || PLATFORM_GROUP_AUTO,
            modelId: config.id, modelName: config.modelName, baseUrl, modelSavedApiKeyId: config.savedApiKeyId,
        });
    }, [globalApiKey]);
    const scriptChatBody = useCallback((config: { id: string; modelName?: string; url?: string }, body: Record<string, unknown>, effort?: ReasoningEffort) => (
        applyReasoningEffortToChatCompletionsBody({ ...body, model: body.model || config.modelName || 'gemini-3-pro-preview' }, effort ?? chatPick.current.effort, { modelId: config.id, baseUrl: (config.url || '').replace(/\/+$/, '') })
    ), []);

    // 生成状态
    const [isSplitting, setIsSplitting] = useState(false);
    const [isGeneratingEpisode, setIsGeneratingEpisode] = useState<string | null>(null);
    const [episodeTask, setEpisodeTask] = useState<EpisodeTask | null>(null);
    const [generationProgress, setGenerationProgress] = useState('');
    const [generationThought, setGenerationThought] = useState('');
    const [splitProgress, setSplitProgress] = useState('');
    const abortRef = useRef<AbortController | null>(null);
    useEffect(() => () => abortRef.current?.abort(), []);

    useEffect(() => { setGenerationProgress(''); setGenerationThought(''); }, [currentProjectId]);

    // 当前选中的集（用于编辑）
    const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(null);

    // 当前活跃的 Tab
    const [activeTab, setActiveTab] = useState<'script' | 'shots' | 'settings'>('script');

    // 获取 Chat 类型的模型配置（提前定义，供后续使用）
    const chatModels = useMemo(() => {
        return apiConfigs.filter(c => c.type === 'Chat');
    }, [apiConfigs]);

    useEffect(() => {
        if (chatModels.length && !chatModels.some(model => model.id === scriptModel)) setScriptModel(chatModels[0].id);
    }, [chatModels, scriptModel]);

    // ---------- 自定义风格管理 ----------
    const [customStyles, setCustomStyles] = useState<CustomStyleTag[]>(() => {
        const snap = readScreenwritingFromLocalStorage();
        return (Array.isArray(snap.customStyles) ? snap.customStyles : []) as CustomStyleTag[];
    });

    // 所有可用风格 = 内置 + 自定义
    const allStyles = useMemo(() => [...BUILT_IN_STYLES, ...customStyles], [customStyles]);

    const addCustomStyle = useCallback((label: string, prompt: string) => {
        const newStyle: CustomStyleTag = {
            id: `custom_${generateId()}`,
            label,
            prompt,
            builtIn: false,
            category: 'custom',
        };
        setCustomStyles(prev => [...prev, newStyle]);
        return newStyle;
    }, []);

    const removeCustomStyle = useCallback((id: string) => {
        setCustomStyles(prev => prev.filter(s => s.id !== id));
    }, []);

    const updateCustomStyle = useCallback((id: string, label: string, prompt: string) => {
        setCustomStyles(prev => prev.map(s => s.id === id ? { ...s, label, prompt } : s));
    }, []);

    // ---------- AI 生成风格提示词 ----------
    const [isGeneratingStyle, setIsGeneratingStyle] = useState(false);

    const generateStyleWithAI = useCallback(async (userMessage: string): Promise<{ label: string; prompt: string } | null> => {
        const config = apiConfigs.find(c => c.id === scriptModel) || chatModels[0];
        if (!config) return null;

        const apiKey = scriptChatKey(config);
        const baseUrl = (config.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        if (!apiKey) return null;

        setIsGeneratingStyle(true);
        try {
            const response = await fetch(`${resolveOpenAiCompatChatCompletionsUrl(baseUrl)}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(scriptChatBody(config, {
                    model: config.modelName || 'gemini-3-pro-preview',
                    messages: [
                        {
                            role: 'system',
                            content: `你是一位专业的AI绘图风格顾问。用户会描述他们想要的视觉风格，你需要返回一个JSON对象：
{
  "label": "简短的中文风格名称（2-4个字）",
  "prompt": "英文风格提示词，用于AI绘图，包含风格、光线、色调、质感等关键词，用逗号分隔，40-80个英文单词"
}

只返回JSON，不要其他文字。`
                        },
                        { role: 'user', content: userMessage }
                    ],
                    stream: false,
                    max_tokens: 500,
                })),
            });
            if (!response.ok) return null;
            const data = await response.json();
            const text = data.choices?.[0]?.message?.content || '';
            const match = text.match(/\{[\s\S]*\}/);
            if (match) {
                const parsed = JSON.parse(match[0]);
                return { label: parsed.label || '自定义', prompt: parsed.prompt || '' };
            }
            return null;
        } catch {
            return null;
        } finally {
            setIsGeneratingStyle(false);
        }
    }, [apiConfigs, scriptModel, chatModels, globalApiKey]);

    const hydratedFromDiskRef = useRef(false);

    const applyScreenwritingSnapshot = useCallback((disk: ScreenwritingFileV1) => {
        const projects = disk.projects as ScriptProject[];
        const list = projects.length > 0 ? projects : [createEmptyProject()];
        let cid = disk.currentProjectId;
        if (!cid || !list.some(p => p.id === cid)) cid = list[0].id;
        const styles = (Array.isArray(disk.customStyles) ? disk.customStyles : []) as CustomStyleTag[];
        setProjectList(list);
        setCurrentProjectId(cid);
        setCustomStyles(styles);
        writeScreenwritingToLocalStorage({
            version: 1,
            currentProjectId: cid,
            projects: list,
            customStyles: styles,
        });
    }, []);

    const persistScreenwriting = useCallback((payload: ScreenwritingFileV1) => {
        writeScreenwritingToLocalStorage(payload);
        if (localCacheManager.isAvailable()) {
            void localCacheManager.saveScreenwritingState(payload);
            void saveAllScriptsToFilesystem(payload.projects, payload.currentProjectId, payload.customStyles);
        }
    }, []);
    const latestSnapshot = useRef<ScreenwritingFileV1>({ version: 1, currentProjectId, projects: projectList, customStyles });
    latestSnapshot.current = { version: 1, currentProjectId, projects: projectList, customStyles };
    useEffect(() => {
        const timer = setTimeout(() => persistScreenwriting(latestSnapshot.current), 600);
        return () => clearTimeout(timer);
    }, [projectList, currentProjectId, customStyles, persistScreenwriting]);
    useEffect(() => {
        const flush = () => persistScreenwriting(latestSnapshot.current);
        window.addEventListener('pagehide', flush);
        return () => { window.removeEventListener('pagehide', flush); flush(); };
    }, [persistScreenwriting]);

    // 缓存目录就绪后：优先从 Screenwriting/screenwriting_state.json 恢复；无文件则把当前 localStorage 推入磁盘
    useEffect(() => {
        let cancelled = false;

        const hydrateFromCacheDirectory = async () => {
            if (!localCacheManager.isAvailable() || cancelled) return;
            try {
                const perScript = await loadAllScriptsFromFilesystem();
                if (cancelled) return;
                if (perScript != null && isScreenwritingFileV1(perScript)) {
                    if (!hydratedFromDiskRef.current) {
                        hydratedFromDiskRef.current = true;
                        applyScreenwritingSnapshot(perScript);
                    }
                    return;
                }
                const disk = await localCacheManager.loadScreenwritingState();
                if (cancelled) return;
                if (disk != null && isScreenwritingFileV1(disk)) {
                    if (!hydratedFromDiskRef.current) {
                        hydratedFromDiskRef.current = true;
                        applyScreenwritingSnapshot(disk);
                        await saveAllScriptsToFilesystem(
                            disk.projects,
                            disk.currentProjectId,
                            disk.customStyles
                        );
                    }
                    return;
                }
                await pushScreenwritingLocalToCacheDirectory();
            } catch (e) {
                console.warn('[ScriptWriter] Screenwriting 缓存恢复失败:', e);
            }
        };

        const onCacheReady = () => {
            void hydrateFromCacheDirectory();
        };

        void (async () => {
            const start = Date.now();
            while (!cancelled && Date.now() - start < 8000) {
                if (localCacheManager.isAvailable()) {
                    await hydrateFromCacheDirectory();
                    return;
                }
                await new Promise(r => setTimeout(r, 200));
            }
        })();

        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, onCacheReady);
        return () => {
            cancelled = true;
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, onCacheReady);
        };
    }, [applyScreenwritingSnapshot]);

    // 从 OSS 恢复后刷新内存状态
    useEffect(() => {
        const onRestored = (ev: Event) => {
            const detail = (ev as CustomEvent<ScreenwritingFileV1>).detail;
            if (detail && isScreenwritingFileV1(detail)) {
                hydratedFromDiskRef.current = true;
                applyScreenwritingSnapshot(detail);
                return;
            }
            const snap = readScreenwritingFromLocalStorage();
            if (isScreenwritingFileV1(snap)) {
                hydratedFromDiskRef.current = true;
                applyScreenwritingSnapshot(snap);
            }
        };
        window.addEventListener(SCREENWRITING_OSS_RESTORED_EVENT, onRestored);
        return () => window.removeEventListener(SCREENWRITING_OSS_RESTORED_EVENT, onRestored);
    }, [applyScreenwritingSnapshot]);

    // ---------- 更新当前项目的辅助函数 ----------
    const updateCurrentProject = useCallback((updater: (prev: ScriptProject) => ScriptProject) => {
        setProjectList(prev => prev.map(p => p.id === currentProjectId ? updater(p) : p));
    }, [currentProjectId]);

    const recordRevision = useCallback((label: string) => {
        updateCurrentProject(previous => recordScriptRevision(previous, label, generateId));
    }, [updateCurrentProject]);

    // ---------- 大纲管理 ----------

    const setOutline = useCallback((text: string) => {
        updateCurrentProject(prev => ({ ...prev, outline: text, updatedAt: Date.now() }));
    }, [updateCurrentProject]);

    const setEpisodeCount = useCallback((count: number) => {
        updateCurrentProject(prev => ({ ...prev, episodeCount: Math.max(1, Math.min(100, count)), updatedAt: Date.now() }));
    }, [updateCurrentProject]);

    const setProjectName = useCallback((name: string) => {
        updateCurrentProject(prev => ({ ...prev, name, updatedAt: Date.now() }));
    }, [updateCurrentProject]);

    const setScriptPromptCustom = useCallback((text: string) => {
        updateCurrentProject(prev => ({ ...prev, scriptPromptCustom: text, updatedAt: Date.now() }));
    }, [updateCurrentProject]);

    const setScriptSkillId = useCallback((id: string | null) => {
        updateCurrentProject(prev => ({ ...prev, scriptSkillId: id || undefined, updatedAt: Date.now() }));
    }, [updateCurrentProject]);

    // ---------- 分集管理 ----------

    const addEpisode = useCallback(() => {
        if (abortRef.current) return;
        const id = generateId();
        updateCurrentProject(prev => {
            const newIndex = prev.episodes.filter(ep => !ep.segmentDetail).length + 1;
            const ep: Episode = {
                id,
                index: newIndex,
                title: `第${newIndex}集`,
                content: '',
                outline: '',
            };
            return { ...prev, episodes: [...prev.episodes, ep], updatedAt: Date.now() };
        });
        setSelectedEpisodeId(id);
    }, [updateCurrentProject]);

    const removeEpisode = useCallback((episodeId: string) => {
        if (abortRef.current) return;
        updateCurrentProject(prev => {
            prev = recordScriptRevision(prev, '删除分集前', generateId);
            const filtered = prev.episodes.filter(e => e.id !== episodeId);
            let episodeIndex = 0, segmentIndex = 0;
            const reindexed = filtered.map(e => ({ ...e, index: e.segmentDetail ? ++segmentIndex : ++episodeIndex }));
            return { ...prev, episodes: reindexed, updatedAt: Date.now() };
        });
        setSelectedEpisodeId(id => id === episodeId ? null : id);
    }, [updateCurrentProject]);

    const updateEpisode = useCallback((episodeId: string, updates: Partial<Episode>) => {
        updateCurrentProject(prev => ({
            ...prev,
            episodes: prev.episodes.map(e => e.id === episodeId ? applyEpisodeUpdate(e, updates) : e),
            updatedAt: Date.now(),
        }));
    }, [updateCurrentProject]);

    const moveEpisode = useCallback((id: string, direction: -1 | 1) => {
        if (abortRef.current) return;
        updateCurrentProject(prev => ({ ...prev, episodes: reorderEpisodes(prev.episodes, id, direction), updatedAt: Date.now() }));
    }, [updateCurrentProject]);

    const createDirectEpisode = useCallback(() => {
        if (abortRef.current || !project.outline.trim()) return;
        const id = generateId();
        updateCurrentProject(prev => ({ ...recordScriptRevision(prev, '单集直通前', generateId),
            episodes: [...prev.episodes, { id, index: prev.episodes.filter(ep => !ep.segmentDetail).length + 1,
                title: `第${prev.episodes.filter(ep => !ep.segmentDetail).length + 1}集`, outline: '', content: prev.outline }], updatedAt: Date.now() }));
        setSelectedEpisodeId(id);
        setGenerationProgress('已保存为新的一集');
    }, [project.outline, updateCurrentProject]);

    // ---------- 导入 TXT ----------

    const importTxt = useCallback(() => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.txt,.md,.text';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            try {
                const text = decodeScriptText(new Uint8Array(await file.arrayBuffer()));
                updateCurrentProject(prev => ({ ...prev, outline: text, updatedAt: Date.now() }));
            } catch { alert(tUi('导入失败，请检查文件编码；原大纲已保留')); }
        };
        input.click();
    }, [updateCurrentProject]);

    // ---------- AI 智能分集 ----------

    /** 执行单次 API 调用并流式读取，支持重试（防止长文案读取断开） */
    const fetchAndStreamSplit = useCallback(async (
        userContent: string,
        signal: AbortSignal | undefined,
        retries = 2
    ): Promise<string> => {
        const config = apiConfigs.find(c => c.id === scriptModel) || chatModels[0];
        const apiKey = scriptChatKey(config!);
        const baseUrl = (config!.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        let lastErr: unknown;
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const response = await fetch(`${resolveOpenAiCompatChatCompletionsUrl(baseUrl)}`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(scriptChatBody(config!, {
                        model: config!.modelName || 'gemini-3-pro-preview',
                        messages: [
                            { role: 'system', content: await getSplitSystemPrompt(project.scriptSkillId, project.scriptPromptCustom) },
                            { role: 'user', content: userContent },
                        ],
                        stream: true,
                        max_tokens: 40000,
                    })),
                    signal,
                });
                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(errText || `API 错误: ${response.status}`);
                }
                let truncated = false;
                const fullContent = await readAgentChatStream({ response, format: 'openai', onDelta: () => {}, onTruncated: value => { truncated ||= value; } });
                signal?.throwIfAborted();
                if (truncated || !fullContent.trim()) throw new Error('模型输出不完整，原有内容已保留');
                return fullContent;
            } catch (e: unknown) {
                lastErr = e;
                if ((e as Error).name === 'AbortError') throw e;
                if (attempt < retries) {
                    setSplitProgress(`读取中断，${2 + attempt} 秒后重试 (${attempt + 1}/${retries})...`);
                    await new Promise(r => setTimeout(r, 2000 + attempt * 1000));
                }
            }
        }
        throw lastErr;
    }, [apiConfigs, scriptModel, chatModels, globalApiKey, project.scriptSkillId, project.scriptPromptCustom]);

    const smartSplitEpisodes = useCallback(async (explicitCount?: number) => {
        if (abortRef.current) return;
        if (!project.outline.trim()) {
            alert(tUi("请先输入大纲内容"));
            return;
        }

        const targetCount = explicitCount || project.episodeCount;

        const config = apiConfigs.find(c => c.id === scriptModel) || chatModels[0];
        if (!config) {
            alert(tUi("请先配置 Chat 类型的 AI 模型"));
            return;
        }

        const apiKey = scriptChatKey(config);
        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }

        setIsSplitting(true);
        const controller = new AbortController();
        recordRevision('生成前');
        abortRef.current = controller;

        try {
            const outline = project.outline;
            const useChunked = outline.length > OUTLINE_CHUNK_CHARS;
            const chunks = useChunked ? splitOutlineIntoChunks(outline, OUTLINE_CHUNK_CHARS) : [outline];

            setSplitProgress(useChunked
                ? `长文案续读模式：共 ${chunks.length} 段，正在处理第 1 段...`
                : `正在按 ${targetCount} 集分析大纲...`
            );

            const allEpisodes: Episode[] = [];
            let prevEpisodesSummary = '';

            for (let i = 0; i < chunks.length; i++) {
                controller.signal.throwIfAborted();

                const isFirst = i === 0;
                const remainChunks = chunks.length - i;
                const remainCount = Math.max(1, Math.ceil((targetCount - allEpisodes.length) / remainChunks));

                const userContent = isFirst
                    ? SPLIT_EPISODES_PROMPT(chunks[i], remainCount)
                    : SPLIT_EPISODES_CONTINUE_PROMPT(
                        prevEpisodesSummary,
                        chunks[i],
                        allEpisodes.length + 1,
                        remainCount
                    );

                if (chunks.length > 1) {
                    setSplitProgress(`续读：第 ${i + 1}/${chunks.length} 段，AI 正在拆解剧情...`);
                } else {
                    setSplitProgress('AI 正在拆解剧情...');
                }

                const fullContent = await fetchAndStreamSplit(userContent, controller.signal);

                setSplitProgress('正在解析分集结果...');
                let jsonStr = fullContent;
                const jsonMatch = fullContent.match(/\[[\s\S]*\]/);
                if (jsonMatch) jsonStr = jsonMatch[0];

                const parsed = JSON.parse(jsonStr) as Array<{
                    index: number;
                    title: string;
                    summary?: string;
                    hookSummary?: string;
                    emotionKeywords?: string[];
                }>;

                const startIndex = allEpisodes.length + 1;
                const newEpisodes: Episode[] = parsed.map((item, idx) => ({
                    id: generateId(),
                    index: item.index || startIndex + idx,
                    title: item.title || `第${startIndex + idx}集`,
                    outline: item.summary || '',
                    content: '',
                    hookSummary: item.hookSummary,
                    emotionKeywords: item.emotionKeywords,
                }));

                allEpisodes.push(...newEpisodes);

                // 为续读准备摘要：取最后几集概要
                const tail = newEpisodes.slice(-3);
                prevEpisodesSummary = tail.map(e =>
                    `第${e.index}集《${e.title}》：${(e.outline || '').slice(0, 80)}...`
                ).join('\n');
            }

            controller.signal.throwIfAborted();
            if (!allEpisodes.length) throw new Error('模型返回的分集为空，原有内容已保留');
            updateCurrentProject(prev => {
                const durationEpisodes = prev.episodes.filter(ep => ep.segmentDetail);
                const merged = [...durationEpisodes, ...allEpisodes];
                return {
                    ...prev,
                    episodes: merged,
                    episodeCount: targetCount,
                    splitMode: 'episodes',
                    updatedAt: Date.now(),
                };
            });

            recordRevision('智能分集');
            setSplitProgress('分集完成！');
        } catch (err: unknown) {
            if ((err as Error).name === 'AbortError') {
                setSplitProgress('已取消');
            } else {
                console.error('[ScriptWriter] 智能分集失败:', err);
                setSplitProgress(`分集失败: ${(err as Error).message}`);
            }
        } finally {
            setIsSplitting(false);
            abortRef.current = null;
            setTimeout(() => setSplitProgress(''), 3000);
        }
    }, [recordRevision, project.outline, project.episodeCount, project.scriptSkillId, project.scriptPromptCustom, apiConfigs, scriptModel, chatModels, globalApiKey, updateCurrentProject, fetchAndStreamSplit]);

    // ---------- AI 按时长分段 ----------

    const smartSplitByDuration = useCallback(async (totalSeconds: number, segmentSeconds: number) => {
        if (abortRef.current) return;
        if (!project.outline.trim()) {
            alert(tUi("请先输入大纲内容"));
            return;
        }
        if (totalSeconds < 30) {
            alert(tUi("总时长不能少于 30 秒"));
            return;
        }
        if (segmentSeconds < 5) {
            alert(tUi("片段时长不能少于 5 秒"));
            return;
        }

        const config = apiConfigs.find(c => c.id === scriptModel) || chatModels[0];
        if (!config) {
            alert(tUi("请先配置 Chat 类型的 AI 模型"));
            return;
        }

        const apiKey = scriptChatKey(config);
        const baseUrl = (config.url || 'https://ai.comfly.chat').replace(/\/+$/, '');

        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }

        const segmentCount = Math.ceil(totalSeconds / segmentSeconds);
        setIsSplitting(true);
        setSplitProgress(`正在按时长分段（共 ${segmentCount} 个片段）...`);

        const controller = new AbortController();
        recordRevision('生成前');
        abortRef.current = controller;

        try {
            const response = await fetch(`${resolveOpenAiCompatChatCompletionsUrl(baseUrl)}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(scriptChatBody(config, {
                    model: config.modelName || 'gemini-3-pro-preview',
                    messages: [
                        { role: 'system', content: await getSplitSystemPrompt(project.scriptSkillId, project.scriptPromptCustom) },
                        { role: 'user', content: SPLIT_BY_DURATION_PROMPT(project.outline, totalSeconds, segmentSeconds) },
                    ],
                    stream: true,
                    max_tokens: 40000,
                })),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(errText || `API 错误: ${response.status}`);
            }

            const reader = response.body?.getReader();
            const decoder = new TextDecoder('utf-8');
            let fullContent = '';
            let buffer = '';

            if (reader) {
                setSplitProgress('AI 正在按时长节奏拆解...');

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed || trimmed === 'data: [DONE]') continue;
                        if (trimmed.startsWith('data: ')) {
                            try {
                                const jsonStr = trimmed.slice(6);
                                if (jsonStr === '[DONE]') continue;
                                const chunk = JSON.parse(jsonStr);
                                const delta = chunk.choices?.[0]?.delta?.content
                                    || chunk.choices?.[0]?.text
                                    || chunk.delta?.content
                                    || chunk.content
                                    || '';
                                if (delta) fullContent += delta;
                            } catch {}
                        }
                    }
                }
            } else {
                const data = await response.json();
                fullContent = data.choices?.[0]?.message?.content || '';
            }

            // 解析 8 要素结构
            setSplitProgress('正在解析分段结果...');
            let jsonStr = fullContent;
            const jsonMatch = fullContent.match(/\[[\s\S]*\]/);
            if (jsonMatch) jsonStr = jsonMatch[0];

            const parsed = JSON.parse(jsonStr) as Array<{
                index: number;
                title: string;
                durationSeconds?: number;
                subject?: string;
                setting?: string;
                timeline?: Array<{ timeRange: string; description: string }>;
                camera?: string;
                visualStyle?: string;
                audio?: string;
                transition?: string;
                narration?: string;
                hookSummary?: string;
                emotionKeywords?: string[];
                summary?: string; // fallback
            }>;

            const episodes: Episode[] = parsed.map((item, i) => {
                // 构建 8 要素详情
                const segmentDetail: DurationSegmentDetail = {
                    subject: item.subject || '',
                    setting: item.setting || '',
                    timeline: (item.timeline || []).map(t => ({
                        timeRange: t.timeRange || '',
                        description: t.description || '',
                    })),
                    camera: item.camera || '',
                    visualStyle: item.visualStyle || '',
                    audio: item.audio || '',
                    transition: item.transition || '',
                    narration: item.narration || '',
                };

                // 生成可读的 content（Markdown 格式），用于直接展示和导出
                const timelineText = segmentDetail.timeline
                    .map(t => `  * **${t.timeRange}** ${t.description}`)
                    .join('\n');

                const contentMd = [
                    `### 片段 ${item.index || i + 1}: ${item.title || `片段${i + 1}`} (${item.durationSeconds || segmentSeconds}秒)`,
                    '',
                    `**1. 主题（Subject）**`,
                    segmentDetail.subject,
                    '',
                    `**2. 环境（Setting）**`,
                    segmentDetail.setting,
                    '',
                    `**3. 动作与时间线（Action / Timeline）**`,
                    timelineText,
                    '',
                    `**4. 镜头（Camera）**`,
                    segmentDetail.camera,
                    '',
                    `**5. 影像风格（Visual Style）**`,
                    segmentDetail.visualStyle,
                    '',
                    `**6. 声音（Audio）**`,
                    segmentDetail.audio,
                    '',
                    `**7. 衔接镜头（Transition）**`,
                    segmentDetail.transition,
                    '',
                    `**8. 旁白/独白（Narration）**`,
                    segmentDetail.narration || '（无）',
                ].join('\n');

                return {
                    id: generateId(),
                    index: item.index || i + 1,
                    title: item.title || `片段${i + 1}`,
                    content: contentMd,
                    hookSummary: item.hookSummary,
                    emotionKeywords: item.emotionKeywords,
                    durationSeconds: item.durationSeconds || segmentSeconds,
                    segmentDetail,
                };
            });

            // 只替换时长片段（有 segmentDetail 的），保留长剧分集
            updateCurrentProject(prev => {
                const longEpisodes = prev.episodes.filter(ep => !ep.segmentDetail);
                const merged = [...longEpisodes, ...episodes];
                return {
                    ...prev,
                    episodes: merged,
                    episodeCount: merged.length,
                    splitMode: 'duration' as SplitMode,
                    totalDurationSeconds: totalSeconds,
                    segmentDurationSeconds: segmentSeconds,
                    updatedAt: Date.now(),
                };
            });

            recordRevision('按时长拆分');
            setSplitProgress('时长分段完成！');
        } catch (err: unknown) {
            if ((err as Error).name === 'AbortError') {
                setSplitProgress('已取消');
            } else {
                console.error('[ScriptWriter] 时长分段失败:', err);
                setSplitProgress(`分段失败: ${(err as Error).message}`);
            }
        } finally {
            setIsSplitting(false);
            abortRef.current = null;
            setTimeout(() => setSplitProgress(''), 3000);
        }
    }, [recordRevision, project.outline, project.scriptSkillId, project.scriptPromptCustom, apiConfigs, scriptModel, chatModels, globalApiKey, updateCurrentProject]);

    // ---------- AI 生成/扩写单集剧本 ----------

    const generateEpisodeContent = useCallback(async (episodeId: string, task: EpisodeTask, options: { count?: number; append?: boolean; style?: string } = {}) => {
        if (abortRef.current) return;
        const episode = project.episodes.find(e => e.id === episodeId);
        if (!episode || !(episodeSource(episode) || (task === 'shots' && episode.expandedScript?.trim()))) {
            setGenerationProgress('请先填写本集梗概或正文');
            return;
        }
        const config = apiConfigs.find(c => c.id === scriptModel) || chatModels[0];
        if (!config) { setGenerationProgress('请先配置 Chat 类型的 AI 模型'); return; }
        const apiKey = scriptChatKey(config);
        if (!apiKey) { setGenerationProgress('请先配置 API Key'); return; }
        const controller = new AbortController();
        abortRef.current = controller;
        setIsGeneratingEpisode(episodeId);
        setEpisodeTask(task);
        const label = { story: '扩写故事', script: '生成场次剧本', shots: '生成分镜表' }[task];
        setGenerationProgress(label + '中…');
        recordRevision('生成前');
        try {
            const skill = await loadScriptSkillPrompt(project.scriptSkillId);
            const roster = (project.extraction?.characters || []).map(item => item.name);
            const system = `${systemPromptWithCustom((episode.segmentDetail ? SCRIPT_SYSTEM_PROMPT : '你是专业影视编剧。遵循用户任务的输出格式，忠实于原作人物关系、视角、剧情和台词。') + (skill ? '\n【创作 Skill】\n' + skill : ''), project.scriptPromptCustom)}\n${LAPER_PROMPT_RULES}`;
            const user = episode.segmentDetail && task === 'script'
                ? GENERATE_EPISODE_PROMPT(project.outline, episode, project.episodes.length)
                : episodeTaskPrompt(task, project.outline, episode, { ...options, roster });
            const ask = async (content: string) => {
                const response = await fetch(resolveOpenAiCompatChatCompletionsUrl((config.url || 'https://ai.comfly.chat').replace(/\/+$/, '')), {
                    method: 'POST', headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
                    body: JSON.stringify(scriptChatBody(config, { model: config.modelName || 'gemini-3-pro-preview', messages: [{ role: 'system', content: system }, { role: 'user', content }], stream: true, max_tokens: 40000 })), signal: controller.signal,
                });
                if (!response.ok) throw new Error((await response.text()) || 'API 错误: ' + response.status);
                let truncated = false;
                const text = await readAgentChatStream({ response, format: 'openai',
                    onDelta: chunk => { if (!controller.signal.aborted) setGenerationProgress(label + '中 · 已接收 ' + chunk.length + ' 字'); },
                    onTruncated: value => { truncated ||= value; },
                });
                controller.signal.throwIfAborted();
                if (!text.trim() || truncated) throw new Error('模型输出为空或被截断，原有内容已保留');
                return text;
            };
            let result = await ask(user);
            const previous = options.append ? episode.shots : [];
            if (task === 'shots' || (task === 'script' && !episode.segmentDetail)) {
                try { task === 'shots' ? parseScriptShots(result, previous, roster) : assertSceneStoryboards(result, roster); }
                catch (error) {
                    setGenerationProgress('内容分镜未通过约束，正在按提示重写…');
                    result = await ask(`${user}\n\n【上次输出未通过，只返回修正后的全文】\n${error instanceof Error ? error.message : String(error)}`);
                }
            }
            if (task === 'script' && !episode.segmentDetail) assertSceneStoryboards(result, roster);
            const updates: Partial<Episode> = task === 'shots'
                ? { shots: parseScriptShots(result, previous, roster) }
                : task === 'story' || episode.segmentDetail ? { content: result } : { expandedScript: result };
            updateEpisode(episodeId, updates);
            recordRevision(label);
            setGenerationProgress(label + '完成');
        } catch (error) {
            setGenerationProgress(controller.signal.aborted ? '已取消，原有内容已保留' : label + '失败：' + (error instanceof Error ? error.message : String(error)));
        } finally {
            setIsGeneratingEpisode(null);
            setEpisodeTask(null);
            abortRef.current = null;
        }
    }, [project.outline, project.episodes, project.extraction, project.scriptSkillId, project.scriptPromptCustom, apiConfigs, scriptModel, chatModels, globalApiKey, recordRevision, updateEpisode]);

    const generateEpisodeScript = useCallback((id: string) => generateEpisodeContent(id, 'script'), [generateEpisodeContent]);
    const generateEpisodeStory = useCallback((id: string) => generateEpisodeContent(id, 'story'), [generateEpisodeContent]);
    const generateEpisodeShots = useCallback((id: string, count: number, append: boolean, style?: string) => {
        const stylePrompt = allStyles.find(item => item.id === style)?.prompt;
        return generateEpisodeContent(id, 'shots', { count: Math.max(1, Math.min(60, Math.floor(count) || 8)), append, style: stylePrompt });
    }, [generateEpisodeContent, allStyles]);

    const generateVideoPrompt = useCallback(async (episodeId: string, request: VideoPromptRequest, pictures: StoryboardPicture[] = []) => {
        if (abortRef.current) return;
        const episode = project.episodes.find(item => item.id === episodeId);
        if (!episode?.scenes?.length) {
            setGenerationProgress('先完成分镜图，再写视频提示词');
            return;
        }
        const config = apiConfigs.find(item => item.id === (project.videoPromptModelId || scriptModel)) || chatModels[0];
        if (!config) { setGenerationProgress('请先配置 Chat 类型的 AI 模型'); return; }
        const apiKey = scriptChatKey(config);
        if (!apiKey) { setGenerationProgress('请先配置 API Key'); return; }
        const chosen = { model: request.model, durationSeconds: clampVideoDuration(request.model, request.durationSeconds), ratio: normalizeVideoRatio(request.ratio) };
        const controller = new AbortController();
        abortRef.current = controller;
        setIsGeneratingEpisode(episodeId);
        setGenerationThought('');
        setGenerationProgress(pictures.length ? '正在看分镜图和剧本节奏…' : '正在按剧本估时长…');
        recordRevision('生成前');
        try {
            const baseUrl = (config.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
            const ask = async (messages: Array<{ role: string; content: unknown }>, label: string, limit: number) => {
                const prepared = await materializeAgentMessagesForSend(messages as never, { baseUrl, apiKey });
                const sent = snapshotChatApiMessagesForSend(prepared);
                const body = JSON.stringify(scriptChatBody(config, { model: config.modelName || 'gemini-3-pro-preview', messages: sent, stream: true, max_tokens: limit }));
                scrubChatApiMessageInlineImages(sent);
                const response = await fetch(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                    method: 'POST', headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
                    body,
                    signal: controller.signal,
                });
                if (!response.ok) throw new Error((await response.text()) || 'API 错误: ' + response.status);
                let thought = '';
                let truncated = false;
                const text = await readAgentChatStream({ response, format: 'openai',
                    onDelta: chunk => { if (!controller.signal.aborted) setGenerationProgress(label + ' · 已接收 ' + chunk.length + ' 字'); },
                    onReasoningText: value => { thought = value; if (!controller.signal.aborted) setGenerationThought(value); },
                    onTruncated: value => { truncated ||= value; },
                });
                controller.signal.throwIfAborted();
                const answer = text.trim() || thought.trim();
                if (!answer) throw new Error(truncated ? '模型输出被截断，原有内容已保留' : '模型输出为空，原有内容已保留');
                return answer;
            };
            const sceneNumbers = (episode.scenes || []).map(scene => scene.sceneNumber);
            const seen: number[] = [];
            const vision: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [];
            let imageAsBase64 = chatPrefersInlineImagesForBaseUrl(baseUrl);
            try { imageAsBase64 = imageAsBase64 || localStorage.getItem('qiaodoumayi_chat_oss_image_base64') === 'true'; } catch { /* 读不到开关时，官渠仍走临时 base64。 */ }
            const shots = pictures.slice(0, 12);
            for (let index = 0; index < shots.length; index += 1) {
                const picture = shots[index];
                controller.signal.throwIfAborted();
                if (imageAsBase64) setGenerationProgress(`正在准备分镜图 ${index + 1}/${shots.length}`);
                try {
                    const url = await resolveAgentImageUrlForApi(picture.url, { useOss: true, ...CHAT_API_IMAGE_COMPRESS_DEFAULTS, purpose: 'chat', apiKey, baseUrl, assetId: picture.assetId, imageAsBase64 });
                    vision.push({ type: 'text', text: `下面这张是 S${picture.sceneNumber} 的分镜成图。先看画面里的人物、衣服、道具和场景，再决定这一场要多少秒。不要套固定秒数。` });
                    vision.push({ type: 'image_url', image_url: { url } });
                    seen.push(picture.sceneNumber);
                } catch { /* 这张图读不到时，这一场只按剧本和分镜剧本估。 */ }
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            const rhythmRequest = buildRhythmRequest({ model: chosen.model, ceilingSeconds: chosen.durationSeconds, episode, extraction: project.extraction, seen });
            const readBeats = async (extra = '') => parseSceneBeats(await ask([
                { role: 'system', content: rhythmRequest.system },
                { role: 'user', content: vision.length ? [{ type: 'text', text: rhythmRequest.user + extra }, ...vision] : rhythmRequest.user + extra },
            ], '正在看画面和剧本', 32000), sceneNumbers, chosen.durationSeconds);
            const beats = await readBeats() || await readBeats('\n\n【上次缺场或格式不对，只重写节奏节。秒数仍要按这次看见的画面和对白重算。】');
            if (!beats) throw new Error('没能从画面和剧本里读出每场时长，请再生成一次');
            for (const part of vision) {
                if (part.type === 'image_url') part.image_url.url = '';
            }
            const rhythm = beats.map(beat => `S${beat.sceneNumber} ${beat.seconds}秒 ${beat.linkNext ? '接' : '切'}${beat.note ? ` ${beat.note}` : ''}`).join('\n');
            const built = buildVideoPromptRequest({ ...chosen, outline: project.outline, episode, extraction: project.extraction, style: allStyles.find(item => item.id === project.extractionArtStyle)?.prompt || '', beats });
            let result = await ask([{ role: 'system', content: built.system }, { role: 'user', content: built.user }], '正在写视频提示词', 40000);
            let parsed;
            try { parsed = takeVideoPrompt(result, built.plan); }
            catch (error) {
                setGenerationProgress('视频提示词格式未通过，正在重写…');
                result = await ask([{ role: 'system', content: built.system }, { role: 'user', content: `${built.user}\n\n【上次输出未通过，只重写三节全文】\n${error instanceof Error ? error.message : String(error)}` }], '正在写视频提示词', 40000);
                parsed = takeVideoPrompt(result, built.plan);
            }
            const videoPrompt = { ...chosen, ...parsed, beats, rhythm, createdAt: Date.now() };
            updateEpisode(episodeId, { videoPrompt });
            recordRevision('视频提示词');
            setGenerationThought('');
            setGenerationProgress('视频提示词已写好，确认后可手动发送到画布');
            return { episodeId, index: episode.index, title: episode.title, videoPrompt };
        } catch (error) {
            setGenerationProgress(controller.signal.aborted ? '已取消，原有内容已保留' : '视频提示词失败：' + (error instanceof Error ? error.message : String(error)));
        } finally {
            setIsGeneratingEpisode(null);
            abortRef.current = null;
        }
    }, [project.outline, project.episodes, project.extraction, project.extractionArtStyle, project.videoPromptModelId, allStyles, apiConfigs, scriptModel, chatModels, recordRevision, updateEpisode, scriptChatKey, scriptChatBody]);

    // ---------- AI 生成场次概念图提示词 ----------

    const [isGeneratingConcept, setIsGeneratingConcept] = useState<string | null>(null); // 当前正在生成的 "episodeId__sceneNumber__gridSize"

    const getGridPromptConfig = (gridSize: ConceptGridSize) => {
        const configs: Record<ConceptGridSize, { gridLabel: string; structure: string; wordRange: string }> = {
            4: { gridLabel: '4宫格（2×2）', structure: '4格结构：开场·空间 → 推进·主体 → 冲突·张力 → 收束·氛围', wordRange: '150-350字' },
            6: { gridLabel: '6宫格（2×3）', structure: '6格结构：开场 → 环境纵深 → 主体登场 → 情绪推进 → 高潮 → 收束', wordRange: '250-450字' },
            9: { gridLabel: '9宫格（3×3）', structure: '9格结构：三行叙事——开场·空间建立；推进·主体与冲突；收束·氛围凝结', wordRange: '300-600字' },
            25: { gridLabel: '25宫格（5×5）', structure: '5行结构：开场·空间建立 → 推进·环境纵深 → 聚焦·主体登场 → 深入·情绪张力 → 收束·氛围凝结', wordRange: '400-800字' },
        };
        return configs[gridSize];
    };

    const generateSceneConceptArt = useCallback(async (episodeId: string, sceneNumber: number, artStyleId?: string, gridSize: ConceptGridSize = 25) => {
        const episode = project.episodes.find(e => e.id === episodeId);
        if (!episode || !episode.scenes) return;
        const scene = episode.scenes.find(s => s.sceneNumber === sceneNumber);
        if (!scene) return;

        const config = apiConfigs.find(c => c.id === scriptModel) || chatModels[0];
        if (!config) {
            alert(tUi("请先配置 Chat 类型的 AI 模型"));
            return;
        }
        const apiKey = scriptChatKey(config);
        const baseUrl = (config.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }

        const genKey = `${episodeId}__${sceneNumber}__${gridSize}`;
        recordRevision('生成前');
        setIsGeneratingConcept(genKey);
        const controller = new AbortController();
        abortRef.current = controller;

        const gridConfig = getGridPromptConfig(gridSize);
        const styleInstruction = (artStyleId && artStyleId !== 'auto') ? (() => {
            const styleObj = allStyles.find(s => s.id === artStyleId);
            return styleObj
                ? `\n\n**用户选择的概念图风格**：${styleObj.label}\n风格提示词：${styleObj.prompt}\n请在生成提示词时融入此风格特征，替代默认的纯黑白灰铅笔风格。将风格要素自然融入${gridSize}格叙事描述中。`
                : '';
        })() : '';

        const systemPrompt = `你是一位专业的影视分镜概念图提示词生成专家。你需要将剧本场次描述转化为${gridConfig.gridLabel}分镜概念图提示词。${artStyleId && artStyleId !== 'auto' ? '' : '默认风格为纯黑白灰铅笔素描草图风格。'}

核心要求：
1. 每个场次生成一条完整提示词，为一个连贯的自然段落
2. ${gridConfig.structure}
3. 将影视景别术语转化为视觉描述
4. 将音效/对白转化为视觉语言
5. 提示词${gridConfig.wordRange}（中文）
6. 格与格之间用中文分号「；」连接

输出严格JSON格式：
{
  "emotionTone": "情绪基调关键词",
  "conceptPrompt": "完整的${gridConfig.gridLabel}提示词（一个连贯段落）"
}

只返回JSON，不要其他文字。
${LAPER_PROMPT_RULES}
conceptPrompt 必须先写这一场已经确定的场景空镜、角色肖像、道具静物，再写本镜动作。不要换人换景换道具。`;

        const userPrompt = `请为以下场次生成${gridConfig.gridLabel}分镜概念图提示词：

**场次**: SCENE ${scene.sceneNumber}
**景别**: ${scene.shotSize || '未指定'}
**场景**: ${scene.location || '未指定'}
**人物**: ${scene.characters || '无'}

**场次详细内容**:
${scene.content}

**所属集数背景**:
集标题: ${episode.title}
集概述: ${(episode.content || '').substring(0, 1000)}${styleInstruction}

已绑定设定，按上一镜、场景、角色、道具使用，不要换人换景换道具：
${bindStoryboard(scene, project.extraction, episode.scenes?.filter(item => item.sceneNumber < scene.sceneNumber).at(-1)).prompt}`;

        try {
            const response = await fetch(`${resolveOpenAiCompatChatCompletionsUrl(baseUrl)}`, {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(scriptChatBody(config, {
                    model: config.modelName || 'gemini-3-pro-preview',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt },
                    ],
                    stream: false,
                    max_tokens: 4000,
                })),
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(errText || `API 错误: ${response.status}`);
            }

            const data = await response.json();
            const text = data.choices?.[0]?.message?.content || '';
            const jsonMatch = text.match(/\{[\s\S]*\}/);

            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]);
                const conceptPrompt = parsed.conceptPrompt || '';
                const emotionTone = parsed.emotionTone || '';

                const updateField = gridSize === 25 ? { conceptPrompt, emotionTone }
                    : gridSize === 4 ? { conceptPrompt4: conceptPrompt, emotionTone }
                    : gridSize === 6 ? { conceptPrompt6: conceptPrompt, emotionTone }
                    : { conceptPrompt9: conceptPrompt, emotionTone };

                const updatedScenes = episode.scenes.map(s =>
                    s.sceneNumber === sceneNumber ? { ...s, ...updateField } : s
                );
                updateEpisode(episodeId, { scenes: updatedScenes });
                recordRevision('场次概念图');
            }
        } catch (err: unknown) {
            console.error('[ScriptWriter] 生成场次概念图失败:', err);
        } finally {
            setIsGeneratingConcept(null);
            abortRef.current = null;
        }
    }, [recordRevision, project.episodes, project.extraction, apiConfigs, scriptModel, chatModels, globalApiKey, updateEpisode, allStyles]);

    // ---------- AI 提取角色/场景/道具 ----------

    const [isExtracting, setIsExtracting] = useState(false);
    const [extractProgress, setExtractProgress] = useState('');

    const runExtraction = useCallback(async (artStyleId?: string, only?: ExtractionKind, targetName?: string) => {
        if (abortRef.current) return;
        const context = scriptExtractionContext(project);
        if (!context.sources.length) {
            alert(tUi("请先在剧本页写入正文或大纲"));
            return;
        }

        // 提取使用的模型：优先使用项目级提取专用模型，其次回退到剧本编写模型
        const extractionModelId = (project as any).extractionModelId as string | undefined;
        const effectiveModelId = extractionModelId || scriptModel;
        const config = apiConfigs.find(c => c.id === effectiveModelId) || chatModels[0];
        if (!config) {
            alert(tUi("请先配置 Chat 类型的 AI 模型"));
            return;
        }

        const apiKey = scriptChatKey(config);
        const baseUrl = (config.url || 'https://ai.comfly.chat').replace(/\/+$/, '');

        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }

        const effectiveStyleId = artStyleId || project.extractionArtStyle || 'auto';

        // 保存选中的风格到项目
        updateCurrentProject(prev => ({ ...prev, extractionArtStyle: effectiveStyleId, updatedAt: Date.now() }));

        setIsExtracting(true);
        setExtractProgress('正在读取关联剧本...');

        const controller = new AbortController();
        recordRevision('生成前');
        abortRef.current = controller;

        let seeded = false;
        try {
            // 读取用户为「提取」场景选择的 Skill 身份（来自全局 Skill 库）
            const skillContent = await loadScriptSkillPrompt((project as any).extractionSkillId);
            const extractionSkillPrompt = skillContent ? `【身份设定 Skill】\n${skillContent}\n\n` : '';

            const results: ExtractionResult[] = [];
            if (!only) {
                const draft = draftScriptExtraction(context.sources);
                const count = draft.characters.length + draft.scenes.length + draft.props.length;
                if (count) {
                    const current = (latestSnapshot.current.projects as ScriptProject[]).find(p => p.id === project.id);
                    if (current && scriptExtractionContext(current).fingerprint === context.fingerprint) {
                        const listed = mergeScriptExtractions(current.extraction, [draft], generateId);
                        updateCurrentProject(prev => scriptExtractionContext(prev).fingerprint === context.fingerprint ? { ...prev, extraction: listed, updatedAt: Date.now() } : prev);
                        seeded = true;
                        setExtractProgress(`已列出 ${listed.characters.length} 个角色 · ${listed.scenes.length} 个场景 · ${listed.props.length} 个道具，正在写生图提示词`);
                    }
                }
            }
            const systemPrompt = `${extractionSkillPrompt}重新阅读剧本，提取角色、场景和道具，并为每一条写 visualPrompt。只返回 JSON，不要解释。
每个角色：name、role（主角/配角/反派/路人）、一句中文 description、一句 visualPrompt。
每个场景：name、一句中文 description、一句 visualPrompt。场景只写地点，去掉内、外、日、夜。
每个道具：name、owner、一句中文 description、一句 visualPrompt。
对白括号里的男声、女声、画外音不是新角色。description 不要写「剧本中的人物」或「剧本中的场景」。
${LAPER_PROMPT_RULES}
${extractionSourceRules}
${only ? `本次只提取 ${only} 中的「${targetName}」，其他类型返回空数组；未出现时不要编造。` : '不要编造原文没有的名字。名单不对就删掉，漏了就补上。'}`;
            for (const [index, batch] of context.batches.entries()) {
                controller.signal.throwIfAborted();
                const userContent = `重新分析下面剧本，提取角色、场景和道具。每条写一句 description 和一句 visualPrompt，并给出 sources。不要只重复已有占位描述。\n\n${batch.map(source => `【sourceId: ${source.id} | ${source.label}】\n${source.text}`).join('\n\n')}`;
                const messages: Array<{ role: string; content: string }> = [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }];
                let thought = '';
                let kept = false;
                const paint = () => {
                    if (controller.signal.aborted) return;
                    const lines = thought.trim().split('\n').map(line => line.trim()).filter(Boolean).slice(-6);
                    setExtractProgress([`正在补描述 ${index + 1}/${context.batches.length}`, ...lines].join('\n'));
                };
                paint();
                for (let round = 0; round < 3; round++) {
                    controller.signal.throwIfAborted();
                    let response: Response;
                    try {
                    response = await fetch(`${resolveOpenAiCompatChatCompletionsUrl(baseUrl)}`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify(scriptChatBody(config, {
                            model: config.modelName || 'gemini-3-pro-preview', messages, stream: true, max_tokens: 8000,
                        }, 'none')),
                        signal: controller.signal,
                    });
                    if (!response.ok) throw new Error((await response.text()) || `API 错误: ${response.status}`);
                    let truncated = false;
                    const aiContent = await readAgentChatStream({
                        response, format: 'openai', logPrefix: '[ScriptWriter]',
                        onDelta: () => {},
                        onReasoningText: text => { thought = text; paint(); },
                        onTruncated: value => { truncated ||= value; },
                    });
                    controller.signal.throwIfAborted();
                    let parsed: ExtractionResult;
                    const looksCut = truncated || (aiContent.includes('{') && !/\}\s*$/.test(aiContent));
                    try {
                        parsed = parseScriptExtraction(aiContent, batch, only);
                        truncated = false;
                    } catch (error) {
                        if (!looksCut) throw error;
                        truncated = true;
                        try { parsed = parseScriptExtraction(aiContent, batch, only, true); }
                        catch { if (kept) break; throw new Error('模型输出被截断，原有设定已保留，请重试'); }
                    }
                    const names = [...parsed.characters, ...parsed.scenes, ...parsed.props].map(item => item.name);
                    if (!names.length) {
                        if (kept) break;
                        throw new Error(truncated ? '模型输出被截断，原有设定已保留，请重试' : '未找到可关联的设定，原有内容已保留');
                    }
                    results.push(parsed);
                    kept = true;
                    if (!truncated) break;
                    thought = '';
                    messages.splice(1, messages.length, { role: 'user', content: `${userContent}\n\n已经提取，不要重复：${names.join('、')}\n请只返回剩余设定，格式相同。` });
                    } catch (error) {
                        if (!kept || (error as Error).name === 'AbortError') throw error;
                        break;
                    }
                }
            }
            if (!results.some(result => Object.values(result).some(items => items.length))) {
                if (seeded) {
                    setExtractProgress('已从剧本列出名字');
                    return;
                }
                throw new Error('未找到可关联的设定，原有内容已保留');
            }
            const current = (latestSnapshot.current.projects as ScriptProject[]).find(p => p.id === project.id);
            if (!current || scriptExtractionContext(current).fingerprint !== context.fingerprint) {
                throw new Error('分析期间剧本已修改，请重新分析；原有设定已保留');
            }
            const result = mergeScriptExtractions(current.extraction, results, generateId, only);
            updateCurrentProject(prev => {
                if (scriptExtractionContext(prev).fingerprint !== context.fingerprint) return prev;
                return { ...prev, extraction: result,
                    extractionSourceFingerprint: only ? prev.extractionSourceFingerprint : context.fingerprint,
                    updatedAt: Date.now() };
            });
            recordRevision(only ? '补充设定' : '分析剧本设定');
            setExtractProgress(`分析完成：${result.characters.length} 个角色 · ${result.scenes.length} 个场景 · ${result.props.length} 个道具`);
        } catch (err: unknown) {
            if ((err as Error).name === 'AbortError') {
                setExtractProgress('已取消');
            } else if (seeded) {
                console.error('[ScriptWriter] 提取失败:', err);
                setExtractProgress(`名字已列出，重新分析没写上：${(err as Error).message}`);
            } else {
                console.error('[ScriptWriter] 提取失败:', err);
                setExtractProgress(`提取失败: ${(err as Error).message}`);
            }
        } finally {
            setIsExtracting(false);
            if (abortRef.current === controller) abortRef.current = null;
        }
    }, [recordRevision, project, apiConfigs, scriptModel, chatModels, globalApiKey, updateCurrentProject]);

    useEffect(() => { setExtractProgress(''); }, [project.id]);
    const extractCharactersScenesProps = useCallback((artStyleId?: string) => runExtraction(artStyleId), [runExtraction]);
    const extractCharactersScenesPropsManual = useCallback((artStyleId: string | undefined, type: 'character' | 'scene' | 'prop', name: string) => {
        if (!name.trim()) return;
        return runExtraction(artStyleId, ({ character: 'characters', scene: 'scenes', prop: 'props' } as const)[type], name.trim());
    }, [runExtraction]);

    // ---------- 取消 ----------

    const cancelGeneration = useCallback(() => {
        abortRef.current?.abort();
    }, []);

    // ---------- 项目管理 ----------

    /** 新建剧本：创建空项目并切换到它 */
    const newProject = useCallback(() => {
        if (abortRef.current) return;
        const fresh = createEmptyProject();
        setProjectList(prev => [fresh, ...prev]);
        setCurrentProjectId(fresh.id);
        setSelectedEpisodeId(null);
    }, []);

    const newProjectFromRevision = useCallback((revision: ScriptRevision) => {
        if (abortRef.current) return;
        const fresh = { ...createEmptyProject(), ...revision.content, name: `${revision.content.name} · 副本` };
        setProjectList(previous => [fresh, ...previous]);
        setCurrentProjectId(fresh.id);
        setSelectedEpisodeId(null);
    }, []);

    /** 切换到指定项目 */
    const switchProject = useCallback((projectId: string) => {
        if (abortRef.current) return;
        setCurrentProjectId(projectId);
        setSelectedEpisodeId(null);
    }, []);

    /** 删除指定项目；若删除的是当前项目，自动切换 */
    const deleteProject = useCallback((projectId: string) => {
        if (abortRef.current) return;
        void deleteScriptFromFilesystem(projectId);
        setProjectList(prev => {
            const filtered = prev.filter(p => p.id !== projectId);
            // 如果删完了，新建一个空的
            if (filtered.length === 0) {
                const fresh = createEmptyProject();
                setCurrentProjectId(fresh.id);
                return [fresh];
            }
            // 如果删的是当前项目，切到第一个
            if (projectId === currentProjectId) {
                setCurrentProjectId(filtered[0].id);
            }
            return filtered;
        });
        setSelectedEpisodeId(null);
    }, [currentProjectId]);

    return {
        // 面板
        isScriptWriterOpen,
        setIsScriptWriterOpen,
        activeTab,
        setActiveTab,

        // 项目管理
        project,
        projectMetas,
        currentProjectId,
        setProjectName,
        newProject,
        newProjectFromRevision,
        switchProject,
        deleteProject,

        // 大纲
        setOutline,
        setScriptPromptCustom,
        setScriptSkillId,
        setEpisodeCount,
        importTxt,

        // 分集
        moveEpisode,
        createDirectEpisode,
        addEpisode,
        removeEpisode,
        updateEpisode,
        selectedEpisodeId,
        setSelectedEpisodeId,

        // AI
        scriptModel,
        setScriptModel,
        scriptEffort,
        setScriptEffort,
        scriptPlatformGroup,
        setScriptPlatformGroup,
        chatModels,
        smartSplitEpisodes,
        smartSplitByDuration,
        generateEpisodeScript,
        generateEpisodeStory,
        generateEpisodeShots,
        generateVideoPrompt,
        episodeTask,
        generationProgress,
        generationThought,
        cancelGeneration,
        isSplitting,
        isGeneratingEpisode,
        splitProgress,

        // 场次概念图
        generateSceneConceptArt,
        isGeneratingConcept,

        // 提取角色/场景/道具
        extractCharactersScenesProps,
        extractCharactersScenesPropsManual,
        isExtracting,
        extractProgress,

        // 提取专用模型 / Skill 身份
        videoPromptModelId: project.videoPromptModelId,
        setVideoPromptModelId: (modelId: string) => {
            updateCurrentProject(prev => ({ ...prev, videoPromptModelId: modelId, updatedAt: Date.now() }));
        },
        extractionModelId: (project as any).extractionModelId as string | undefined,
        setExtractionModelId: (modelId: string) => {
            updateCurrentProject(prev => ({ ...prev, extractionModelId: modelId, updatedAt: Date.now() }));
        },
        extractionSkillId: (project as any).extractionSkillId as string | undefined,
        setExtractionSkillId: (skillId: string | null) => {
            updateCurrentProject(prev => ({ ...prev, extractionSkillId: skillId || undefined, updatedAt: Date.now() }));
        },

        // 自定义风格管理
        allStyles,
        customStyles,
        addCustomStyle,
        removeCustomStyle,
        updateCustomStyle,
        generateStyleWithAI,
        isGeneratingStyle,
    };
};
