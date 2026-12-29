import type { ApiConfig } from '../config/api.types';
import type { FocusEditAnalysis, FocusEditLevel, FocusEditLevelData } from '../types/focusEdit';
import { bboxToBox2d, normalizeBox2d } from '../types/focusEdit';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { generateId } from '../utils/helpers';

export const FOCUS_EDIT_DEFAULT_MODEL_ID = 'gemini-3.1-pro';
export const FOCUS_EDIT_DEFAULT_PLATFORM_GROUP = 'gemini优质';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function buildFocusEditThreeLevelPrompt(clickX: number, clickY: number): string {
    const xPct = (clickX * 100).toFixed(1);
    const yPct = (clickY * 100).toFixed(1);
    return `你是一个专业的图像视觉分析助手。用户点击了图片坐标 (${xPct}%, ${yPct}%) 附近。

请针对该点击位置，返回**三个层级**的分析（均为中文）：

1. **detail（细节）**：点击处最具体、最小的可见元素（如：口红、紫色护肩、数字300）
2. **part（局部）**：包含该细节的功能部件或角色局部（如：黑猫、银发剑士角色）
3. **overall（整体）**：该细节所属的整体对象或画面主体区域（如：Q版角色群体、游戏宣传图主体）

每个层级都需要：
- label_name：简短名称（2-10字）
- label_desc：详细描述外观、颜色、材质、位置
- box_2d：[x1, y1, x2, y2] 紧密框住该层级所指对象，坐标 0-1

返回 JSON：
{
  "levels": {
    "detail": { "label_name": "...", "label_desc": "...", "box_2d": [0.1, 0.2, 0.3, 0.4] },
    "part": { "label_name": "...", "label_desc": "...", "box_2d": [...] },
    "overall": { "label_name": "...", "label_desc": "...", "box_2d": [...] }
  }
}

只返回 JSON，不要其他文字。`;
}

function boxAroundPoint(x: number, y: number, radius = 0.1): [number, number, number, number] {
    return [
        clamp01(x - radius),
        clamp01(y - radius),
        clamp01(x + radius),
        clamp01(y + radius),
    ];
}

/** localhost / *.localhost / 127.0.0.1 等仅本机可达的 http(s) 地址（如 Tauri convertFileSrc），远端 API 无法下载 */
function isLocalOnlyHttpUrl(url: string): boolean {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return (
            host === 'localhost' ||
            host.endsWith('.localhost') ||
            host === '127.0.0.1' ||
            host === '::1' ||
            host === '[::1]'
        );
    } catch {
        return false;
    }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = reader.result;
            if (typeof result === 'string' && result.startsWith('data:')) resolve(result);
            else reject(new Error('无法转换 blob 为 data URL'));
        };
        reader.onerror = () => reject(new Error('读取 blob 失败'));
        reader.readAsDataURL(blob);
    });
}

async function resolveImageDataUrl(imageUrl: string, mimeType = 'image/png'): Promise<string> {
    const source = String(imageUrl || '').trim();
    if (!source) throw new Error('图片内容为空');
    if (source.startsWith('data:')) return source;
    if (/^https?:\/\//i.test(source) && !isLocalOnlyHttpUrl(source)) return source;
    if (source.startsWith('blob:') || /^https?:\/\//i.test(source) || source.startsWith('asset:')) {
        // blob: 或本地协议地址（asset.localhost 等）：在 WebView 内读取后转 data URL 再发送
        const response = await fetch(source);
        if (!response.ok) throw new Error('本地缓存图片读取失败，请重试');
        const blob = await response.blob();
        return await blobToDataUrl(blob);
    }
    return `data:${mimeType};base64,${source}`;
}

function pickChatConfig(apiConfigs: ApiConfig[], preferredModelId?: string): ApiConfig | undefined {
    const chatModels = apiConfigs.filter((c) => c.type === 'Chat');
    const preferred = String(preferredModelId || '').trim();
    if (preferred) {
        const matched =
            chatModels.find((c) => c.id === preferred) ||
            chatModels.find((c) => c.modelName === preferred) ||
            chatModels.find((c) => String(c.modelName || '').includes(preferred));
        if (matched) return matched;
    }
    return (
        chatModels.find((c) => c.id === FOCUS_EDIT_DEFAULT_MODEL_ID) ||
        chatModels.find(
            (c) =>
                c.modelName === 'gemini-3.1-pro-preview' ||
                String(c.modelName || '').includes('gemini-3.1-pro'),
        ) ||
        chatModels[0]
    );
}

function parseLevelData(
    raw: unknown,
    fallbackName: string,
    fallbackBox: [number, number, number, number],
): FocusEditLevelData {
    if (!raw || typeof raw !== 'object') {
        return { label_name: fallbackName, label_desc: fallbackName, box_2d: fallbackBox };
    }
    const item = raw as Record<string, unknown>;
    let box2d = normalizeBox2d(item.box_2d);
    if (!box2d && item.bbox && typeof item.bbox === 'object') {
        const b = item.bbox as { x?: number; y?: number; width?: number; height?: number };
        if (Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.width) && Number.isFinite(b.height)) {
            box2d = bboxToBox2d({
                x: Number(b.x),
                y: Number(b.y),
                width: Number(b.width),
                height: Number(b.height),
            });
        }
    }
    return {
        label_name: String(item.label_name || item.text || fallbackName).trim() || fallbackName,
        label_desc: String(item.label_desc || item.description || item.label_name || fallbackName).trim() || fallbackName,
        box_2d: box2d || fallbackBox,
    };
}

const FOCUS_EDIT_VISION_TIMEOUT_MS = 45000;

async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs = FOCUS_EDIT_VISION_TIMEOUT_MS,
): Promise<Response> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
            throw new Error('细节分析超时，请重试');
        }
        throw e;
    } finally {
        window.clearTimeout(timer);
    }
}

async function callFocusEditVision(args: {
    imageUrl: string;
    prompt: string;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    modelId?: string;
    platformGroup?: string;
}): Promise<Record<string, unknown>> {
    const chatConfig = pickChatConfig(args.apiConfigs, args.modelId);
    if (!chatConfig) throw new Error('请先配置 Chat 模型');

    const platformGroup = args.platformGroup?.trim() || FOCUS_EDIT_DEFAULT_PLATFORM_GROUP;
    const baseUrl = (chatConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
    const apiKey = resolveNodeApiKey(chatConfig.key, args.globalApiKey, undefined, {
        platformGroup,
        modelId: chatConfig.id,
        modelName: chatConfig.modelName || chatConfig.id,
        baseUrl,
        modelSavedApiKeyId: chatConfig.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先配置 API Key');

    const dataUrl = await resolveImageDataUrl(args.imageUrl);

    const response = await fetchWithTimeout(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: chatConfig.modelName,
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: args.prompt },
                        { type: 'image_url', image_url: { url: dataUrl } },
                    ],
                },
            ],
            max_tokens: 8000,
            temperature: 0.2,
            response_format: { type: 'json_object' },
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`元素识别失败 (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('LLM 未返回识别结果');

    const jsonMatch = String(content).match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('无法解析识别结果');
    return JSON.parse(jsonMatch[0]) as Record<string, unknown>;
}

/** 点击位置三层级分析：细节 / 局部 / 整体 */
export async function recognizeFocusEditDetailAtPoint(args: {
    imageUrl: string;
    sourceNodeId: string;
    clickX: number;
    clickY: number;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    modelId?: string;
    platformGroup?: string;
}): Promise<FocusEditAnalysis> {
    const cx = clamp01(args.clickX);
    const cy = clamp01(args.clickY);
    const detailBox = boxAroundPoint(cx, cy, 0.08);
    const partBox = boxAroundPoint(cx, cy, 0.18);
    const overallBox = boxAroundPoint(cx, cy, 0.32);

    const result = await callFocusEditVision({
        imageUrl: args.imageUrl,
        prompt: buildFocusEditThreeLevelPrompt(cx, cy),
        apiConfigs: args.apiConfigs,
        globalApiKey: args.globalApiKey,
        modelId: args.modelId,
        platformGroup: args.platformGroup,
    });

    const levelsRaw = (result.levels as Record<string, unknown>) || {};
    const markId = generateId();

    const levels: Record<FocusEditLevel, FocusEditLevelData> = {
        detail: parseLevelData(levelsRaw.detail, '细节', detailBox),
        part: parseLevelData(levelsRaw.part, '局部', partBox),
        overall: parseLevelData(levelsRaw.overall, '整体', overallBox),
    };

    return {
        _markId: markId,
        nodeId: args.sourceNodeId,
        clickX: cx,
        clickY: cy,
        activeLevel: 'detail',
        levels,
    };
}
