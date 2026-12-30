import type { ApiConfig } from './api.types';
import { isOpenRouterModel } from './openRouterModels';
import { isOpenAiOfficialModel } from './openAiOfficialModels';
import { getGoogleOfficialChatConfig, isGoogleChatOfficialModel } from './googleOfficialModels';
import { isRunwareModel } from '../utils/runwareSoon';
import { isRunningHubModel } from '../utils/runningHubApi';
import { createCustomMediaProtocol, validateCustomMediaProtocol } from './customMediaProtocol';
import { GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM } from '../utils/gptImage2OfficialSize';
import { soonDirectChatProtocol } from '../utils/soonDirectChat';

// Only adapters that accept a configurable wire model ID are offered for copying.
const IMAGE_TEMPLATES = new Set(['gpt-image-1.5', 'gpt-image-2', 'gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare']);
const MEDIA_TEMPLATES = new Set([...IMAGE_TEMPLATES, 'sora-2', 'sora-2-pro']);
const CHAT_TEMPLATES = new Set(['gemini-3.1-pro']);
let customConfigs = new Map<string, ApiConfig>();

export function matchBuiltinMediaTemplate(modelName: string, type: string): string | undefined {
    const id = modelName.trim();
    return (type === 'Image' ? IMAGE_TEMPLATES.has(id) : type === 'Video' && ['sora-2', 'sora-2-pro'].includes(id)) ? id : undefined;
}

/** 仅修复旧目录导入留下的空白默认 HTTP 模板；手动编辑过的协议保持原样。 */
export function adaptLegacyProviderModel(config: ApiConfig): ApiConfig {
    if (!config.isCustom || !config.apiProviderId || config.autoMatchTemplate === false || config.templateId || !config.customProtocol) return config;
    const templateId = matchBuiltinMediaTemplate(config.modelName, config.type);
    if (config.resolutions?.length || config.durations?.length || (config.ratios && config.ratios.join(',') !== '1:1,16:9,9:16')) return config;
    // 旧视频 HTTP 与 Sora 网关协议不同，保留原配置供用户选择模板。
    if (!templateId || config.type !== 'Image' || JSON.stringify(config.customProtocol) !== JSON.stringify(createCustomMediaProtocol())) return config;
    return { ...config, templateId, customProtocol: undefined, ratios: undefined, resolutions: [], autoMatchTemplate: true };
}

export function syncCustomModelTemplates(configs: ApiConfig[]): void {
    customConfigs = new Map(configs.filter((c) => c.isCustom).map((c) => [c.id, c]));
}

export function getCustomModelConfig(id: string): ApiConfig | undefined {
    return customConfigs.get(id);
}

export function getEffectiveModelNativeChat(id: string | null | undefined): ApiConfig['nativeChat'] {
    const key = String(id || '').trim();
    if (!key) return undefined;
    return customConfigs.get(key)?.nativeChat ?? getGoogleOfficialChatConfig(key)?.nativeChat;
}

export function resolveCustomChatProtocol(config: (Pick<ApiConfig, 'isCustom' | 'type' | 'chatProtocol'> & { id?: string; url?: string; modelName?: string }) | undefined, fallback: 'chat' | 'responses'): 'chat' | 'responses' {
    if (isOpenAiOfficialModel(config?.id)) return 'responses';
    if (isGoogleChatOfficialModel(config?.id) || isOpenRouterModel(config?.id) || isRunwareModel(config?.id) || isRunningHubModel(config?.id)) return 'chat';
    return config?.isCustom && config.type === 'Chat' && config.chatProtocol
        ? config.chatProtocol : soonDirectChatProtocol(config?.url, config?.modelName, config?.id) ?? fallback;
}

export function canCopyModelTemplate(config: ApiConfig): boolean {
    if (config.isCustom && config.customProtocol && ['Image', 'Video'].includes(config.type)) return true;
    const id = config.templateId || config.id;
    return config.type === 'Chat' ? CHAT_TEMPLATES.has(id) : MEDIA_TEMPLATES.has(id);
}

export function resolveModelTemplateId(config: ApiConfig | undefined, fallback: string): string {
    if (config?.customProtocol) return config.id;
    return config?.isCustom && config.templateId && canCopyModelTemplate(config) ? config.templateId : fallback;
}

export function resolveModelUiTemplateId(config: ApiConfig | undefined, fallback: string): string {
    return config?.isCustom && config.canvasUiTemplateId !== undefined
        ? config.canvasUiTemplateId || fallback : resolveModelTemplateId(config, fallback);
}

/** 相近名称只建议 UI，不据此猜测远端的请求协议。 */
export function suggestCanvasUiTemplate(modelName: string, type: string, templates: ApiConfig[]): string | undefined {
    const normalize = (value: string) => value.toLowerCase().replace(/[\s_/.:-]+/g, '-');
    const name = `-${normalize(modelName)}-`;
    const candidates = templates.filter((c) => c.type === type && !c.isCustom).map((c) => ({ id: c.id,
        score: [c.id, c.modelName].reduce((score, value, index) => {
            const key = normalize(value);
            return key.length >= 6 && name.includes(`-${key}-`) ? Math.max(score, key.length * 2 + (index === 0 ? 1 : 0)) : score;
        }, 0) })).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
    return candidates.length && (candidates.length === 1 || candidates[0].score > candidates[1].score) ? candidates[0].id : undefined;
}

export function normalizeCustomModelBaseUrl(config: Pick<ApiConfig, 'isCustom' | 'type' | 'templateId' | 'customProtocol'> | undefined, url: string): string {
    const base = url.trim().replace(/\/+$/, '');
    if (!config?.isCustom || config.customProtocol || !config.templateId) return base;
    if (config.type === 'Chat') return base.replace(/\/v1$/, '');
    if (config.type === 'Video' && /^https?:\/\/api\.openai\.com(?::\d+)?(?:\/|$)/i.test(base)) {
        return /\/v1$/.test(base) ? base : `${base}/v1`;
    }
    return base.replace(/\/v[12]$/, '');
}

export function validateCustomModel(config: ApiConfig): string | null {
    for (const [name, value] of Object.entries(config.chatCapabilities || {})) {
        if (['tools', 'images', 'videos'].includes(name)) { if (typeof value !== 'boolean') return '工具及图片/视频能力必须为是或否'; }
        else if (!['contextWindow', 'maxOutputTokens'].includes(name) || !Number.isSafeInteger(value) || Number(value) < 1024 || Number(value) > 10_000_000) return '模型额度须为 1024 至 10000000 的整数';
    }
    if (config.chatCapabilities?.contextWindow && config.chatCapabilities.maxOutputTokens && config.chatCapabilities.maxOutputTokens >= config.chatCapabilities.contextWindow) return '输出额度必须小于上下文窗口';
    if (!config.provider.trim()) return '请填写显示名称';
    if (!config.modelName.trim()) return '请填写模型 ID';
    if (/[\r\n\t\0]/.test(config.modelName)) return '模型 ID 不能包含换行、制表符或空字符';
    if (!canCopyModelTemplate(config)) return '请选择支持的接口模板';
    if (config.nativeChat && (config.type !== 'Chat' || !['gemini', 'anthropic', 'azure'].includes(config.nativeChat.protocol))) return '请选择支持的原生对话协议';
    if (config.nativeChat?.apiVersion && !/^(v1|\d{4}-\d{2}-\d{2}(-preview)?)$/.test(config.nativeChat.apiVersion)) return 'Azure API 版本应为 v1 或日期版本';
    if (config.chatProtocol && (config.type !== 'Chat' || !['chat', 'responses'].includes(config.chatProtocol))) return '请选择支持的对话接口协议';
    if (!config.customProtocol && config.type !== 'Chat' && config.type !== (IMAGE_TEMPLATES.has(config.templateId || '') ? 'Image' : 'Video')) return '模型类别与模板不一致';
    try {
        const url = new URL(config.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
    } catch { return '接口地址须为 HTTP/HTTPS，且不含账号、密码、查询参数或片段'; }
    if (/[\r\n\0]/.test(config.key)) return 'API Key 不能包含换行或空字符';
    if (config.customProtocol) {
        if (config.templateId) return '通用接口不能同时绑定内置模板';
        if (config.type === 'Video' && config.customProtocol.base64Paths?.length) return '视频请使用结果 URL，不使用图片 Base64 字段';
        const error = validateCustomMediaProtocol(config.customProtocol);
        if (error) return error;
        if (config.ratios?.some((r) => typeof r !== 'string' || !r.trim() || /[\r\n\0]/.test(r))) return '比例选项不能为空或包含换行';
        if (config.durations?.some((d) => typeof d !== 'string' || !d.trim() || /[\r\n\0]/.test(d))) return '时长选项不能为空或包含换行';
        return null;
    }
    if (config.durations?.some((v) => !/^\d+(?:\.\d+)?s$/.test(v) || parseFloat(v) <= 0)) return '时长请使用 5s、10s 这样的格式';
    if (config.type === 'Video' && !config.durations?.length) return '至少填写一个时长';
    if (config.type === 'Video' && !config.resolutions?.length) return '至少选择一个分辨率';
    const resolutions: readonly string[] = config.type === 'Image' && config.templateId !== 'gpt-image-1.5'
        ? GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM
        : config.templateId === 'sora-2-pro' ? ['720P', '1080P'] : config.type === 'Video' ? ['720P'] : [];
    if (config.resolutions?.some((v) => !resolutions.some((option) => option.toLowerCase() === v.toLowerCase()))) return '分辨率超出当前接口模板支持范围';
    return null;
}

export function copyModelTemplate(source: ApiConfig, id: string): ApiConfig {
    if (!canCopyModelTemplate(source)) throw new Error('此模型暂不支持复制为接口模板');
    if (source.localComfy) return { ...source, id, provider: `${source.provider}（自定义）`, enabled: true };
    return {
        id, provider: `${source.provider}（自定义）`, modelName: source.modelName,
        type: source.type, templateId: source.templateId || source.id,
        key: '', url: source.url, followGlobalBaseUrl: false, isCustom: true, enabled: true,
        requestMode: source.requestMode || 'sync',
        ...(source.type === 'Chat' ? { chatProtocol: source.chatProtocol || 'chat', chatCapabilities: source.chatCapabilities ? { ...source.chatCapabilities } : undefined, nativeChat: source.nativeChat ? { ...source.nativeChat } : undefined } : {}),
        durations: source.durations ? [...source.durations] : undefined,
        resolutions: source.type === 'Video' ? (source.templateId || source.id) === 'sora-2-pro' ? ['720P', '1080P'] : ['720P'] : [],
    };
}
