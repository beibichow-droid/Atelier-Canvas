import type { ApiConfig } from '../config/api.types';
import { antigravityVariant, isAntigravityModel, withAntigravityModels } from '../config/antigravityModels';
import { GEMINI_WEB_MODELS, geminiWebMode } from '../config/geminiWebModels';
import { workspaceBrowserBridge } from '../app/workspaceBrowser/workspaceBrowserBridge';
import { generateGeminiWebText } from '../app/workspaceBrowser/geminiWebChat';
import { generateAntigravityText } from '../services/antigravityChat';
import { resolveOriginalImageBlobForGenApi } from './agentAliyunOssMedia';

/**
 * 为工具界面的看图/视觉模型列表补齐画布里的 Antigravity 和 Gemini 网页渠道模型。
 */
export function withToolVisionChatModels(
    models: ApiConfig[],
    selectedIds: (string | undefined)[] = [],
    options: { requireImages?: boolean } = {},
): ApiConfig[] {
    const merged = withAntigravityModels(models, ...selectedIds);
    const list: ApiConfig[] = options.requireImages
        ? merged.filter(item => item.chatCapabilities?.images !== false)
        : [...merged];
    if (workspaceBrowserBridge.native) {
        for (const web of GEMINI_WEB_MODELS) {
            if (!list.some(item => item.id === web.id)) list.push(web);
        }
    }
    return list;
}

/**
 * 按 ID 解析工具界面的看图模型配置，兼容 Antigravity（含档位变体）和 Gemini 网页模型。
 */
export function resolveToolVisionChatConfig(
    id: string | undefined,
    baseConfigs: ApiConfig[],
): ApiConfig | undefined {
    if (!id) return undefined;
    const direct = baseConfigs.find(item => item.id === id);
    if (direct) return direct;
    const ag = antigravityVariant(id)?.config;
    if (ag) return ag;
    if (workspaceBrowserBridge.native) {
        return GEMINI_WEB_MODELS.find(item => item.id === id);
    }
    return undefined;
}

/**
 * 当工具选择了画布的 Antigravity 或 Gemini 网页渠道模型时，走对应的桌面账号通道完成看图请求；
 * 非账号渠道返回 null，由调用方继续走常规 HTTP API。
 */
export async function requestCanvasAccountVision(
    config: ApiConfig,
    prompt: string,
    imageUrls: string[],
    signal?: AbortSignal,
    onDelta?: (text: string) => void,
): Promise<string | null> {
    const effectiveSignal = signal ?? new AbortController().signal;
    if (isAntigravityModel(config.id)) {
        effectiveSignal.throwIfAborted();
        return generateAntigravityText(
            config.id,
            prompt,
            effectiveSignal,
            onDelta ?? (() => {}),
            imageUrls.map(url => ({ type: 'image' as const, url })),
        );
    }
    const webMode = geminiWebMode(config.id);
    if (webMode) {
        effectiveSignal.throwIfAborted();
        return generateGeminiWebText({
            mode: webMode,
            effort: 'medium',
            prompt,
            signal: effectiveSignal,
            onText: onDelta ?? (() => {}),
            onStatus: () => {},
            references: () => Promise.all(imageUrls.map(url => resolveOriginalImageBlobForGenApi(url))),
        });
    }
    return null;
}
