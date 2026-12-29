import rawPresets from './providerPresets.json';
import logoFiles from './providerLogoFiles.json';
import transparentLogoFiles from './providerTransparentLogoFiles.json';
import { createProvider, type AccessProvider, type ProviderKind } from './providerConfig';
import { isLoopbackApiUrl } from '../../utils/localApiAuth';

export interface ProviderPreset {
    id: string; name: string; type: string; baseUrl: string; category: string; icon?: string;
    description?: string;
    baseUrlOptions?: { value: string; label?: string; region?: string }[];
    endpointConfigs?: Record<string, { baseUrl?: string; inheritDefaultBaseUrl?: boolean }>;
    operationDefaults?: { chat?: { endpointType?: string } };
    endpoints?: Record<string, string>;
    websites: { official?: string; docs?: string; apiKey?: string };
}
// 只使用参考资料的配置数据与品牌图标，不执行其脚本或后端代码。
export const PROVIDER_PRESETS = (rawPresets as unknown as ProviderPreset[]).filter((p) => p.id !== 'preset-soullens');
const assets = import.meta.glob('./logos/*.{png,svg,webp}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const PROVIDER_LOGOS = Object.fromEntries(Object.entries({ ...logoFiles, ...transparentLogoFiles }).filter(([key]) => key !== 'soullens').map(([key, file]) => [key, assets[`./logos/${file}`]]));

export function presetRestriction(preset?: ProviderPreset): string | undefined {
    if (!preset) return;
    if (preset.type === 'account' && !['preset-jimeng', 'preset-xyq'].includes(preset.id)) return '这是账号登录服务，不能使用 API Key 接入；请使用画布已有的账号接入入口。';
    if (preset.id === 'preset-comfyui') return '这是 Comfy 平台专用接口，需要工作流与专用适配，不能当作通用模型接口。';
}

export function providerFromPreset(preset: ProviderPreset): AccessProvider {
    const endpoint = preset.operationDefaults?.chat?.endpointType;
    const kind: ProviderKind = preset.type === 'account' ? 'account' : ['gemini', 'anthropic', 'azure-openai', 'new-api', 'lmstudio', 'ollama'].includes(preset.type) ? preset.type as ProviderKind : endpoint === 'openai-chat-completions' ? 'openai' : endpoint === 'openai-responses' || preset.type === 'openai-response' ? 'responses' : 'openai';
    const config = preset.endpointConfigs?.[kind === 'responses' ? 'openai-responses' : 'openai-chat-completions'];
    const url = (kind === 'account' ? '' : config?.baseUrl || preset.baseUrl).replace(/\/+$/, '');
    // 服务商自带版本或 API 路径时，目录与模型请求都相对该路径。
    const modelsPath = kind === 'gemini' ? '/v1beta/models' : kind === 'azure-openai' ? '/openai/v1/models' : /\/(v\d+|v\d+\/openai|inference|maas)$/.test(url) ? '/models' : '/v1/models';
    return { ...createProvider(), presetId: preset.id, website: preset.websites.official, icon: preset.icon || preset.id.replace('preset-', '').replace('minimax-global', 'minimax'), name: preset.name, kind, url, modelsPath, localNoAuth: ['ollama', 'lmstudio'].includes(kind) && isLoopbackApiUrl(url) };
}
