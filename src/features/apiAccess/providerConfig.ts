import type { ApiConfig } from '../../config/api.types';
import { DEFAULT_API_CONFIGS, LOCAL_H3_DURATIONS } from '../../config/api.constants';
import { copyModelTemplate, matchBuiltinMediaTemplate } from '../../config/customModelTemplates';
import { createCustomMediaProtocol } from '../../config/customMediaProtocol';
import { allowsLocalNoAuth, isLoopbackApiUrl } from '../../utils/localApiAuth';
import { isDeletedApiKeyId } from '../../utils/savedApiKeys';
import { providerHeaderRecord, validateProviderHeaders, type ProviderHeader } from '../../config/providerHeaders';

export const API_PROVIDERS_STORAGE_KEY = 'qiaodoumayi_api_providers_v1';
export type ProviderKind = 'account' | 'openai' | 'responses' | 'custom' | 'new-api' | 'lmstudio' | 'ollama' | 'gemini' | 'anthropic' | 'azure-openai' | 'local-comfyui' | 'local-llama';
export type AccessModelType = 'Chat' | 'Image' | 'Video';
export interface AccessProvider {
    id: string;
    name: string;
    kind: ProviderKind;
    url: string;
    key: string;
    savedApiKeyId?: string;
    enabled: boolean;
    modelsPath: string;
    presetId?: string;
    icon?: string;
    apiVersion?: string;
    website?: string;
    localNoAuth?: boolean;
    /** 渠道级请求头，作用于继承该连接的模型；认证头仍由协议设置。 */
    headers?: ProviderHeader[];
}
export const PROVIDER_OPTIONS = [
    { value: 'openai', label: 'OpenAI' },
    { value: 'responses', label: 'OpenAI Responses' },
    { value: 'gemini', label: 'Gemini' },
    { value: 'anthropic', label: 'Anthropic' },
    { value: 'azure-openai', label: 'Azure OpenAI' },
    { value: 'new-api', label: 'New API' },
    { value: 'lmstudio', label: 'LM Studio' },
    { value: 'ollama', label: 'Ollama' },
    { value: 'custom', label: '自定义 HTTP' },
];
export const MODEL_TYPE_OPTIONS = [{ value: 'Chat', label: '对话' }, { value: 'Image', label: '绘画' }, { value: 'Video', label: '视频' }];

export function createProvider(): AccessProvider {
    return { id: `provider-${crypto.randomUUID()}`, name: '新服务商', kind: 'openai', url: '', key: '', enabled: true, modelsPath: '/v1/models' };
}

/** 生成时读取服务商当前密钥，避免模型配置里的 key 尚未跟随服务商草稿保存。 */
export function readStoredProvider(providerId: string): AccessProvider | undefined {
    const id = String(providerId || '').trim();
    if (!id || typeof localStorage === 'undefined') return undefined;
    try {
        const raw = localStorage.getItem(API_PROVIDERS_STORAGE_KEY);
        if (!raw) return undefined;
        const data = JSON.parse(raw);
        if (!Array.isArray(data)) return undefined;
        return data.find((item) => item && typeof item === 'object' && item.id === id);
    } catch {
        return undefined;
    }
}

/** 仅整理已知 API 端点，保留网关前缀与未知路径。 */
export function normalizeProviderBaseUrl(value: string): string {
    const input = value.trim();
    if (!input) throw new Error('请填写服务商 API 地址');
    if (/[\\\s]/.test(input)) throw new Error('API 地址不能包含空白或反斜杠');
    const base = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input) || /^(file|data|javascript):/i.test(input)
        ? input : `${/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(input) ? 'http' : 'https'}://${input}`);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error('请填写有效的 HTTP/HTTPS 接口地址，不包含密钥或查询参数');
    base.pathname = base.pathname.replace(/\/+$/, '').replace(/(\/(?:v1|v1beta))\/(?:chat\/completions|responses|images\/(?:generations|edits)|messages|models)$/, '$1');
    return base.href.replace(/\/+$/, '');
}

export function normalizeProvider(provider: AccessProvider): AccessProvider {
    if (provider.kind === 'local-llama') return { ...provider, name: provider.name.trim(), url: 'http://127.0.0.1:8080/v1', key: '', savedApiKeyId: undefined, localNoAuth: true };
    if (provider.kind === 'local-comfyui') return { ...provider, name: provider.name.trim(), url: 'http://127.0.0.1', key: '', savedApiKeyId: undefined };
    const headers = (provider.headers || []).map((header) => ({ name: String(header?.name || '').trim(), value: String(header?.value || '').trim() })).filter((header) => header.name || header.value);
    return { ...provider, name: provider.name.trim(), key: provider.key.trim(),
        savedApiKeyId: provider.key.trim() && isDeletedApiKeyId(provider.savedApiKeyId) ? undefined : provider.savedApiKeyId,
        headers: headers.length ? headers : undefined,
        url: provider.kind === 'account' ? provider.url : normalizeProviderBaseUrl(provider.url) };
}

export function providerModelsUrl(provider: AccessProvider): string {
    const base = new URL(normalizeProviderBaseUrl(provider.url));
    const path = provider.modelsPath.trim();
    if (!path.startsWith('/') || path.startsWith('//') || /[\\\s#]/.test(path) || path.split(/[/?]/).includes('..')) throw new Error('模型列表路径须为 /v1/models 这样的相对路径');
    const root = base.href.replace(/\/+$/, '');
    const overlap = ['/openai/v1', '/v1beta', '/v1'].find((prefix) => root.endsWith(prefix) && path.startsWith(`${prefix}/`));
    return `${overlap ? root.slice(0, -overlap.length) : root}${path}`;
}

export function validateProvider(provider: AccessProvider): string | null {
    if (!provider.name.trim()) return '请填写服务商名称';
    if (provider.kind === 'local-comfyui' || provider.kind === 'local-llama') return null;
    if (provider.kind === 'account') return ['preset-jimeng', 'preset-xyq'].includes(provider.presetId || '') ? null : '请选择支持的账号服务';
    if (!PROVIDER_OPTIONS.some((item) => item.value === provider.kind)) return '请选择支持的服务商类型';
    if (/[\r\n\0]/.test(provider.key)) return '密钥不能包含换行或空字符';
    const headerError = validateProviderHeaders(provider.headers);
    if (headerError) return headerError;
    if (provider.apiVersion && !/^(v1|\d{4}-\d{2}-\d{2}(?:-preview)?)$/.test(provider.apiVersion)) return 'API 版本须为 v1 或 YYYY-MM-DD（可带 -preview）';
    try {
        providerModelsUrl(provider);
        if (provider.localNoAuth && !isLoopbackApiUrl(normalizeProviderBaseUrl(provider.url))) return '免密钥仅支持 localhost、127.0.0.1 或 [::1] 本机地址';
        return null;
    } catch (error) { return (error as Error).message; }
}

/** 迁移只增加归属，不改变旧模型的身份、凭据、协议与全局继承规则。 */
export function migrateCustomProviders(configs: ApiConfig[], providers: AccessProvider[], makeId = () => `provider-${crypto.randomUUID()}`) {
    const nextProviders = [...providers];
    const groups = new Map<string, string>();
    let changed = false;
    const nextConfigs = configs.map((config) => {
        if (!config.isCustom || config.apiProviderId || !['Chat', 'Image', 'Video'].includes(config.type)) return config;
        const signature = JSON.stringify([config.url, config.key, config.savedApiKeyId, config.followGlobalBaseUrl]);
        let id = groups.get(signature);
        if (!id) {
            id = makeId(); groups.set(signature, id);
            let name = '已有接口';
            try { name = new URL(config.url).host; } catch { /* 保留原始配置供用户修正 */ }
            nextProviders.push({ id, name, kind: config.chatProtocol === 'responses' ? 'responses' : 'openai', url: config.url, key: config.key, savedApiKeyId: config.savedApiKeyId, enabled: true, modelsPath: '/v1/models' });
        }
        changed = true;
        return { ...config, apiProviderId: id, inheritProviderConnection: false };
    });
    return { providers: nextProviders, configs: nextConfigs, changed };
}

/** 将服务商默认值投影到已有 ApiConfig，所有生成入口继续消费原来的配置。 */
export function applyProvider(config: ApiConfig, provider: AccessProvider): ApiConfig {
    const next = { ...config, apiProviderId: provider.id };
    if (next.inheritProviderConnection !== false) {
        next.url = provider.url.trim().replace(/\/+$/, '');
        // 通用接口保留显式路径；继承带版本的服务商地址时只去掉重复前缀。
        if (next.url.endsWith('/v1') && next.customProtocol?.path.startsWith('/v1/')) next.url = next.url.slice(0, -3);
        next.key = provider.key.trim();
        next.savedApiKeyId = provider.savedApiKeyId;
        next.localNoAuth = allowsLocalNoAuth(provider);
        next.followGlobalBaseUrl = false;
        const requestHeaders = providerHeaderRecord(provider.headers);
        if (Object.keys(requestHeaders).length) next.requestHeaders = requestHeaders;
        else delete next.requestHeaders;
    } else delete next.requestHeaders;
    if (!provider.enabled) {
        next.providerPausedEnabled = next.providerPausedEnabled ?? next.enabled !== false;
        next.enabled = false;
    } else if (next.providerPausedEnabled !== undefined) {
        next.enabled = next.providerPausedEnabled;
        delete next.providerPausedEnabled;
    }
    return next;
}

export function createProviderModel(provider: AccessProvider, type: AccessModelType, modelName = '', templateId?: string): ApiConfig {
    if (provider.kind === 'account') throw new Error('账号服务请使用对应的画布入口');
    const autoMatchTemplate = !templateId;
    templateId ||= matchBuiltinMediaTemplate(modelName, type);
    const source = DEFAULT_API_CONFIGS.find((c) => c.id === (templateId && templateId !== 'http' ? templateId : (type === 'Chat' ? 'gemini-3.1-pro' : type === 'Image' ? 'gpt-image-1.5' : 'sora-2')))!;
    const config = copyModelTemplate(source, `custom-${crypto.randomUUID()}`);
    config.provider = modelName || `自定义${MODEL_TYPE_OPTIONS.find((o) => o.value === type)?.label}模型`;
    config.modelName = modelName;
    config.inheritProviderConnection = true;
    config.autoMatchTemplate = autoMatchTemplate;
    if (type === 'Chat') config.chatProtocol = provider.kind === 'responses' ? 'responses' : 'chat';
    if (type === 'Chat' && isLoopbackApiUrl(provider.url)) config.chatCapabilities = { contextWindow: 4096, maxOutputTokens: 1024, tools: false };
    if (type === 'Chat' && ['gemini', 'anthropic', 'azure-openai'].includes(provider.kind)) config.nativeChat = { protocol: provider.kind === 'azure-openai' ? 'azure' : provider.kind as 'gemini' | 'anthropic', apiVersion: provider.apiVersion || 'v1' };
    if (type !== 'Chat' && templateId === 'http') {
        config.templateId = undefined;
        config.customProtocol = { ...createCustomMediaProtocol(), ...(type === 'Video' ? { path: '/v1/videos', base64Paths: [] } : {}) };
        config.ratios = type === 'Video' ? ['16:9', '9:16'] : ['1:1', '16:9', '9:16'];
        config.resolutions = [];
    }
    return applyProvider(config, provider);
}

export function createLocalFluxModel(provider: AccessProvider): ApiConfig {
    return applyProvider({
        id: `custom-local-flux-${provider.id}`, provider: 'Flux 2 Klein（本地）', modelName: 'flux-2-klein-9b',
        type: 'Image', key: '', url: 'http://127.0.0.1', isCustom: true, enabled: true,
        inheritProviderConnection: true, followGlobalBaseUrl: false, autoMatchTemplate: false,
        localComfy: { providerId: provider.id, model: 'flux', version: 2 }, ratios: ['1:1', '4:3', '3:4', '16:9', '9:16'], resolutions: ['1K', '2K'],
        customProtocol: { version: 1, path: '/_canvas/local-comfy', format: 'json', auth: 'none', referenceMode: 'dataUrl',
            body: { prompt: '$prompt', images: '$images', mask: '$mask', ratio: '$ratio', resolution: '$resolution', seed: '$seed' },
            resultPaths: ['data.*.url'], errorPath: 'error.message' },
    }, provider);
}

export const LOCAL_IMAGE_MODELS = {
    'qwen-image-2.1': 'Qwen Image 2.1',
    'qwen-image-2.1-turbo': 'Qwen Image 2.1 Turbo',
    'moss-image': 'MOSS Image',
} as const;
export type LocalImageModelId = keyof typeof LOCAL_IMAGE_MODELS;

export function createLocalImageModel(provider: AccessProvider, model: LocalImageModelId): ApiConfig {
    const flux = createLocalFluxModel(provider);
    return { ...flux, id: `custom-local-${model}-${provider.id}`, provider: `${LOCAL_IMAGE_MODELS[model]}（本地）`, modelName: model,
        localComfy: { providerId: provider.id, model, version: 2 },
        ratios: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
    };
}

export function createLocalH3Model(provider: AccessProvider): ApiConfig {
    const flux = createLocalFluxModel(provider);
    return applyProvider({ ...flux, id: `custom-local-h3-${provider.id}`, provider: 'MiniMax H3（本地）', modelName: 'minimax-h3-local', type: 'Video',
        localComfy: { providerId: provider.id, model: 'h3', version: 2 },
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'], resolutions: ['480P', '720P', '1080P'],
        durations: [...LOCAL_H3_DURATIONS],
        customProtocol: { ...flux.customProtocol!, body: { prompt: '$prompt', images: '$images', ratio: '$ratio', resolution: '$resolution', duration: '$duration', seed: '$seed' } },
    }, provider);
}

export function createLocalQwenModel(provider: AccessProvider): ApiConfig {
    return applyProvider({ id: `custom-local-qwen-${provider.id}`, provider: 'Qwen 27B（本地）', modelName: 'qwen-local', type: 'Chat',
        key: '', url: 'http://127.0.0.1:8080/v1', isCustom: true, enabled: true, inheritProviderConnection: true, followGlobalBaseUrl: false,
        autoMatchTemplate: false, localNoAuth: true, localLlm: { providerId: provider.id }, chatProtocol: 'chat',
        chatCapabilities: { contextWindow: 4096, maxOutputTokens: 1024, tools: false },
    }, provider);
}
