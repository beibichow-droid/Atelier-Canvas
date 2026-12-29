import { getCustomModelConfig } from '../config/customModelTemplates';
import type { ApiConfig } from '../config/api.types';
import { postAgentChatRequest } from './agentChatStream';
import {
    extractGeminiOfficialText,
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type GeminiChatApiFormat,
} from './geminiChatApi';
import { MOOD_PRESETS, applyMoodPoint, createMoodFace, relativeToPixelBBox, type MoodFace } from './moodAdjust';
import { resolveNodeApiKey } from './nodeApiKeyResolver';
import { getModelSettings } from './modelSettingsMemory';
import { PLATFORM_GROUP_AUTO } from './platformGroupTokens';
import { resolveReasoningEffortForModel, type ReasoningEffort } from './reasoningEffort';

export const MOOD_ANALYZE_STATUS = {
    idle: '',
    detecting: '识别人像中……',
    empty: '未识别到人物，请手动框选',
    error: '人像识别失败，请重试',
} as const;

const PRESET_NAMES = MOOD_PRESETS.map((item) => item.name).join('、');

export const MOOD_FACE_ANALYZE_PROMPT = `你是人像分析助手。请找出图中所有清晰可见的人脸，不要把背景路人算进去。

只返回 JSON：
{
  "faces": [
    { "name": "角色1", "bbox": { "x": 0.12, "y": 0.08, "w": 0.22, "h": 0.30 }, "emotion": "淡然自若" }
  ]
}

规则：
- bbox 是相对整图的 0-1 比例：x/y 为左上角，w/h 为宽高
- name 按从左到右、从上到下编成 角色1、角色2…
- emotion 必须从下列词里选最接近的一个：${PRESET_NAMES}
- 没有人脸时返回 {"faces":[]}
- 不要 markdown，不要解释`;

export type ParsedMoodAnalyzeFace = {
    name: string;
    bbox: { x: number; y: number; w: number; h: number };
    emotion: string;
};

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

export function parseMoodAnalyzeResult(content: string): ParsedMoodAnalyzeFace[] {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return [];
    const parsed = JSON.parse(jsonMatch[0]) as { faces?: unknown };
    if (!Array.isArray(parsed.faces)) return [];
    return parsed.faces.flatMap((item, index) => {
        if (!item || typeof item !== 'object') return [];
        const src = item as Record<string, unknown>;
        const box = src.bbox && typeof src.bbox === 'object' ? (src.bbox as Record<string, unknown>) : {};
        const x = clamp01(Number(box.x));
        const y = clamp01(Number(box.y));
        const w = clamp01(Number(box.w ?? box.width));
        const h = clamp01(Number(box.h ?? box.height));
        if (w < 0.02 || h < 0.02) return [];
        const emotion = typeof src.emotion === 'string' ? src.emotion.trim() : '';
        return [
            {
                name: typeof src.name === 'string' && src.name.trim() ? src.name.trim() : `角色${index + 1}`,
                bbox: { x, y, w, h },
                emotion,
            },
        ];
    });
}

export function moodFacesFromAnalyze(
    parsed: ParsedMoodAnalyzeFace[],
    imageWidth: number,
    imageHeight: number,
): MoodFace[] {
    return parsed.map((face, index) => {
        const preset = MOOD_PRESETS.find((item) => item.name === face.emotion);
        const point = preset ? applyMoodPoint(preset.x, preset.y) : applyMoodPoint(-0.1, -0.15);
        const next = createMoodFace(index + 1, {
            ...point,
            bbox: relativeToPixelBBox(face.bbox, imageWidth, imageHeight),
        });
        return { ...next, name: face.name };
    });
}

/** 分析只更新人脸框；已有角色的拨盘位置原样保留 */
export function mergeAnalyzedMoodFaces(existing: MoodFace[], analyzed: MoodFace[]): MoodFace[] {
    return analyzed.map((face, index) => {
        const prev = existing[index];
        if (!prev) return face;
        return {
            ...face,
            id: prev.id,
            name: prev.name,
            x: prev.x,
            y: prev.y,
            presetName: prev.presetName,
        };
    });
}

export async function resolveMoodAnalyzeImageUrl(src: string): Promise<string> {
    const url = src.trim();
    if (!url) throw new Error('没有可分析的图片');
    if (url.startsWith('data:')) return url;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`读取图片失败 (${res.status})`);
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(blob);
    });
}

export async function readImageSize(src: string): Promise<{ width: number; height: number }> {
    return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error('无法读取图片尺寸'));
        img.src = src;
    });
}

type BrowserFaceDetector = {
    detect(image: HTMLImageElement): Promise<Array<{ boundingBox: { x: number; y: number; width: number; height: number } }>>;
};

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('无法读取图片尺寸'));
        img.src = src;
    });
}

/** 端侧 Shape Detection；没有 API 或未检出时返回 null，交给 Chat 兜底 */
export async function detectMoodFacesLocal(
    imageUrl: string,
    signal?: AbortSignal,
): Promise<{ faces: MoodFace[]; imageWidth: number; imageHeight: number } | null> {
    const Detector = (window as Window & { FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => BrowserFaceDetector }).FaceDetector;
    if (!Detector) return null;
    const src = await resolveMoodAnalyzeImageUrl(imageUrl);
    const img = await loadHtmlImage(src);
    if (signal?.aborted) return null;
    try {
        const faces = await new Detector({ fastMode: true, maxDetectedFaces: 10 }).detect(img);
        if (!faces.length) return null;
        return {
            imageWidth: img.naturalWidth,
            imageHeight: img.naturalHeight,
            faces: faces.map((face, index) => {
                const preset = applyMoodPoint(-0.1, -0.15);
                return createMoodFace(index + 1, {
                    ...preset,
                    bbox: {
                        x: face.boundingBox.x,
                        y: face.boundingBox.y,
                        w: face.boundingBox.width,
                        h: face.boundingBox.height,
                    },
                });
            }),
        };
    } catch {
        return null;
    }
}

export function extractMoodAnalyzeContent(data: unknown, format: GeminiChatApiFormat = 'openai'): string {
    if (format === 'gemini-official') return extractGeminiOfficialText(data);
    const payload = data as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
        data?: { choices?: Array<{ message?: { content?: string } }>; content?: string };
        content?: string;
    };
    let content =
        payload.choices?.[0]?.message?.content ||
        payload.data?.choices?.[0]?.message?.content ||
        payload.content ||
        payload.data?.content ||
        '';
    if (Array.isArray(content)) {
        content = content
            .map((item) =>
                item && typeof item === 'object' && item.type === 'text' ? item.text || '' : typeof item === 'string' ? item : '',
            )
            .join('');
    }
    return typeof content === 'string' ? content : '';
}

export async function analyzeMoodFaces(options: {
    imageUrl: string;
    chatConfig: ApiConfig;
    globalApiKey: string;
    platformGroup?: string;
    reasoningEffort?: ReasoningEffort | string;
    geminiApiFormat?: string;
    signal?: AbortSignal;
}): Promise<{ faces: MoodFace[]; imageWidth: number; imageHeight: number }> {
    const { chatConfig, globalApiKey, signal } = options;
    const baseUrl = (chatConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
    const format: GeminiChatApiFormat =
        !getCustomModelConfig(chatConfig.id)?.nativeChat && isGeminiChatModel(chatConfig.id, chatConfig.modelName) &&
        normalizeGeminiApiFormat(options.geminiApiFormat) === 'gemini-official'
            ? 'gemini-official'
            : 'openai';
    const platformGroup =
        options.platformGroup || getModelSettings(chatConfig.id)?.platformGroup || PLATFORM_GROUP_AUTO;
    const apiKey = resolveNodeApiKey(chatConfig.key, globalApiKey, undefined, {
        platformGroup,
        modelId: chatConfig.id,
        modelName: chatConfig.modelName || chatConfig.id,
        baseUrl,
        modelSavedApiKeyId: chatConfig.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先配置 API Key');

    const imageUrl = await resolveMoodAnalyzeImageUrl(options.imageUrl);
    const size = await readImageSize(imageUrl);
    const reasoningEffort = resolveReasoningEffortForModel(
        chatConfig.id,
        options.reasoningEffort,
        chatConfig.modelName,
    );
    const response = await postAgentChatRequest({
        modelId: chatConfig.id,
        format,
        baseUrl,
        apiKey,
        modelName: chatConfig.modelName || chatConfig.id,
        messages: [
            {
                role: 'user',
                content: [
                    { type: 'text', text: MOOD_FACE_ANALYZE_PROMPT },
                    { type: 'image_url', image_url: { url: imageUrl } },
                ],
            },
        ],
        maxTokens: 2048,
        temperature: 0.2,
        stream: false,
        reasoningEffort,
        signal,
    });
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`人像识别失败 (${response.status}): ${text.slice(0, 180)}`);
    }
    const content = extractMoodAnalyzeContent(await response.json(), format);
    if (!content) throw new Error('模型未返回识别结果');
    const parsed = parseMoodAnalyzeResult(content);
    return {
        faces: moodFacesFromAnalyze(parsed, size.width, size.height),
        imageWidth: size.width,
        imageHeight: size.height,
    };
}
