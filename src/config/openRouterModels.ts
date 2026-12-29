import type { ApiConfig } from './api.types';
import extraCatalog from './openRouterExtraModels.json';

// 画布旧入口会补 /v1；共用 URL builder 也会补一次，实际请求仍为 /api/v1。
export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api';

export function isOpenRouterModel(id: string | null | undefined): boolean {
    return String(id || '').startsWith('openrouter:');
}

export function isOpenRouterUrl(url: string | null | undefined): boolean {
    try { return new URL(String(url || '')).hostname.toLowerCase() === 'openrouter.ai'; }
    catch { return false; }
}

export type OpenRouterEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
type CatalogModel = {
    id: string; label: string; family: string; contextWindow: number; maxOutputTokens?: number; parameters: string[]; free?: boolean;
    reasoning?: { mandatory?: boolean; default_enabled?: boolean; supported_efforts?: string[] | null; default_effort?: string; supports_max_tokens?: boolean };
};
const EXTRA_MODELS = extraCatalog.models as CatalogModel[];
const extraById = new Map(EXTRA_MODELS.map(model => [model.id, model]));
export function getOpenRouterModelInfo(model: string | null | undefined) {
    return extraById.get(String(model || '').replace(/^openrouter:/, ''));
}
export function isFreeOpenRouterModel(model: string | null | undefined) { return !!getOpenRouterModelInfo(model)?.free; }

/** 对齐 /api/v1/models 的 reasoning.supported_efforts / default_effort（2026-10-16）。 */
export function getOpenRouterReasoning(model: string | null | undefined): { efforts: OpenRouterEffort[]; defaultEffort?: OpenRouterEffort; mandatory: boolean; toggleOnly?: boolean } | undefined {
    const wireId = String(model || '').replace(/^openrouter:/, '');
    const extra = extraById.get(wireId);
    if (extra) {
        if (!extra.reasoning || !extra.parameters.includes('reasoning')) return undefined;
        const reasoning = extra.reasoning;
        const order: OpenRouterEffort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
        const efforts = reasoning.supported_efforts === null ? order.filter(value => value !== 'none' || !reasoning.mandatory)
            : reasoning.supported_efforts ? order.filter(value => reasoning.supported_efforts!.includes(value))
            : reasoning.mandatory ? [] : ['none', 'high'] as OpenRouterEffort[];
        return { efforts, mandatory: !!reasoning.mandatory, toggleOnly: reasoning.supported_efforts === undefined,
            defaultEffort: reasoning.default_effort as OpenRouterEffort | undefined || (reasoning.default_enabled === false ? 'none' : efforts.includes('medium') ? 'medium' : efforts[efforts.length - 1]) };
    }
    const additional = ADDITIONAL_MODELS.find(([id]) => id === wireId);
    if (additional) return { efforts: additional[3], defaultEffort: additional[4], mandatory: !additional[3].includes('none') };
    const slug = wireId.replace(/^google\//, '');
    if (!GOOGLE_MODELS.some(([id]) => id === slug)) return undefined;
    const canDisable = slug.startsWith('gemini-3.1-flash-lite') || slug === 'gemini-3-flash-preview';
    const minimal = canDisable || /^gemini-3\.[56]-/.test(slug);
    const efforts: OpenRouterEffort[] = [...(canDisable ? ['none' as const] : []), ...(minimal ? ['minimal' as const] : []), 'low', 'medium', 'high'];
    const defaultEffort: OpenRouterEffort = slug.includes('flash-lite') ? 'minimal' : 'medium';
    return { efforts, defaultEffort, mandatory: !canDisable };
}

export function normalizeOpenRouterEffort(model: string | null | undefined, effort: unknown): OpenRouterEffort | undefined {
    const capability = getOpenRouterReasoning(model);
    if (!capability) return undefined;
    if (capability.efforts.includes(effort as OpenRouterEffort)) return effort as OpenRouterEffort;
    if (effort === 'ultra' || effort === 'max' || effort === 'xhigh') return capability.efforts[capability.efforts.length - 1];
    return capability.defaultEffort;
}

/** 非思考模型不发送旧档位；只有开关的型号使用 enabled，避免伪造 effort。 */
export function applyOpenRouterRequestOptions(body: Record<string, unknown>, effort?: unknown): void {
    const model = String(body.model || '');
    const capability = getOpenRouterReasoning(model);
    const extra = extraById.get(model);
    if (effort && capability?.efforts.length) {
        const normalized = normalizeOpenRouterEffort(model, effort);
        body.reasoning = capability.toggleOnly ? { enabled: normalized !== 'none' } : { effort: normalized };
    }
    else if (effort && !extra && !capability) body.reasoning = { effort }; // 保留用户自定义 OpenRouter 型号的原有参数。
    if (!extra) return;
    for (const name of ['temperature', 'top_p', 'top_k', 'frequency_penalty', 'presence_penalty', 'seed', 'stop', 'response_format', 'tools', 'tool_choice', 'parallel_tool_calls', 'max_tokens', 'max_completion_tokens']) {
        if (!extra.parameters.includes(name)) delete body[name];
    }
    if (extra.maxOutputTokens) for (const name of ['max_tokens', 'max_completion_tokens']) {
        if (typeof body[name] === 'number') body[name] = Math.min(body[name] as number, extra.maxOutputTokens);
    }
}

// OpenRouter /api/v1/models：仅收录较新的 Google 文本输出模型，不含 Batch。
const GOOGLE_MODELS: [string, string, number, number][] = [
    ['gemini-4-hydrogen', 'Gemini 4 Hydrogen', 1048576, 65536],
    ['gemini-4-carbon', 'Gemini 4 Carbon', 1048576, 65536],
    ['gemini-4-argon', 'Gemini 4 Argon', 1048576, 65536],
    ['gemini-3.8-flash', 'Gemini 3.8 Flash', 1048576, 65536],
    ['gemini-3.7-flash', 'Gemini 3.7 Flash', 1048576, 65536],
    ['gemini-3.6-flash', 'Gemini 3.6 Flash', 1048576, 65536],
    ['gemini-3.5-flash', 'Gemini 3.5 Flash', 1048576, 65536],
    ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite', 1048576, 65536],
    ['gemini-3.1-pro-preview', 'Gemini 3.1 Pro Preview', 1048576, 65536],
    ['gemini-3.1-pro-preview-customtools', 'Gemini 3.1 Pro · Tools', 1048576, 65536],
    ['gemini-3.1-flash-lite', 'Gemini 3.1 Flash Lite', 1048576, 65536],
    ['gemini-3.1-flash-lite-preview', 'Gemini 3.1 Flash Lite Preview', 1048576, 65536],
    ['gemini-3-flash-preview', 'Gemini 3 Flash Preview', 1048576, 65536],
];

export const OPENROUTER_GOOGLE_CONFIGS: ApiConfig[] = GOOGLE_MODELS.map(([slug, label, contextWindow, maxOutputTokens]) => ({
    id: `openrouter:google/${slug}`,
    provider: `${label} · OpenRouter`,
    modelName: `google/${slug}`,
    type: 'Chat', key: '', url: OPENROUTER_BASE_URL, followGlobalBaseUrl: false,
    chatProtocol: 'chat', chatCapabilities: { contextWindow, maxOutputTokens, tools: true },
}));

const REQUIRED_EFFORTS: OpenRouterEffort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const OPTIONAL_EFFORTS: OpenRouterEffort[] = ['none', ...REQUIRED_EFFORTS];
// 2026-11-18 官方目录：仅近期正式文本输出型号，不收录测试、Batch、快照和专用 Codex。
const ADDITIONAL_MODELS: [string, string, string, OpenRouterEffort[], OpenRouterEffort][] = [
    // 2026-12-23 新增 Claude 5.6（必开自适应思考，默认 medium 档）。
    ['anthropic/claude-opus-5.6', 'Claude 5.6 Opus', 'Claude 5.6', REQUIRED_EFFORTS, 'medium'],
    ['anthropic/claude-sonnet-5.6', 'Claude 5.6 Sonnet', 'Claude 5.6', REQUIRED_EFFORTS, 'medium'],
    ['anthropic/claude-fable-5.2', 'Claude 5.2 Fable', 'Claude 5.2', REQUIRED_EFFORTS, 'high'],
    ['anthropic/claude-opus-5.5', 'Claude 5.5 Opus', 'Claude 5.5', REQUIRED_EFFORTS, 'high'],
    ['anthropic/claude-sonnet-5.5', 'Claude 5.5 Sonnet', 'Claude 5.5', REQUIRED_EFFORTS, 'high'],
    ['anthropic/claude-haiku-5.5', 'Claude 5.5 Haiku', 'Claude 5.5', OPTIONAL_EFFORTS, 'medium'],
    ['anthropic/claude-fable-5.1', 'Claude 5.1 Fable', 'Claude 5.1', REQUIRED_EFFORTS, 'high'],
    ['anthropic/claude-opus-5', 'Claude 5 Opus', 'Claude 5', OPTIONAL_EFFORTS, 'high'],
    ['anthropic/claude-sonnet-5', 'Claude 5 Sonnet', 'Claude 5', OPTIONAL_EFFORTS, 'high'],
    ['anthropic/claude-fable-5', 'Claude 5 Fable', 'Claude 5', REQUIRED_EFFORTS, 'high'],
    ['openai/gpt-6.2-sol', 'GPT 6.2 Sol', 'GPT 6.2', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6.2-sol-pro', 'GPT 6.2 Sol Pro', 'GPT 6.2', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6.2-astra', 'GPT 6.2 Astra', 'GPT 6.2', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6.2-astra-pro', 'GPT 6.2 Astra Pro', 'GPT 6.2', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6.1-terra', 'GPT 6.1 Terra', 'GPT 6.1', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-6.1-terra-pro', 'GPT 6.1 Terra Pro', 'GPT 6.1', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6.1-sol', 'GPT 6.1 Sol', 'GPT 6.1', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6.1-sol-pro', 'GPT 6.1 Sol Pro', 'GPT 6.1', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6-astra', 'GPT 6 Astra', 'GPT 6', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6-astra-pro', 'GPT 6 Astra Pro', 'GPT 6', REQUIRED_EFFORTS, 'medium'],
    ['openai/gpt-6-sol', 'GPT 6 Sol', 'GPT 6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-6-sol-pro', 'GPT 6 Sol Pro', 'GPT 6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-6-luna', 'GPT 6 Luna', 'GPT 6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-6-luna-pro', 'GPT 6 Luna Pro', 'GPT 6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.6-sol', 'GPT 5.6 Sol', 'GPT 5.6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.6-sol-pro', 'GPT 5.6 Sol Pro', 'GPT 5.6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.6-terra', 'GPT 5.6 Terra', 'GPT 5.6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.6-terra-pro', 'GPT 5.6 Terra Pro', 'GPT 5.6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.6-luna', 'GPT 5.6 Luna', 'GPT 5.6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.6-luna-pro', 'GPT 5.6 Luna Pro', 'GPT 5.6', OPTIONAL_EFFORTS, 'medium'],
    ['openai/gpt-5.5', 'GPT 5.5 Standard', 'GPT 5.5', ['none', 'low', 'medium', 'high', 'xhigh'], 'medium'],
    ['openai/gpt-5.5-pro', 'GPT 5.5 Pro', 'GPT 5.5', ['medium', 'high', 'xhigh'], 'medium'],
    ['openai/gpt-5.4', 'GPT 5.4 Standard', 'GPT 5.4', ['none', 'low', 'medium', 'high', 'xhigh'], 'medium'],
    ['openai/gpt-5.4-pro', 'GPT 5.4 Pro', 'GPT 5.4', ['medium', 'high', 'xhigh'], 'medium'],
    ['openai/gpt-5.4-mini', 'GPT 5.4 Mini', 'GPT 5.4', ['none', 'low', 'medium', 'high', 'xhigh'], 'medium'],
    ['x-ai/grok-4.7', 'Grok 4.7', 'Grok 4.7', ['low', 'medium', 'high', 'xhigh'], 'high'],
    ['x-ai/grok-4.6', 'Grok 4.6', 'Grok 4.6', ['low', 'medium', 'high', 'xhigh'], 'high'],
    ['x-ai/grok-4.5', 'Grok 4.5', 'Grok 4.5', ['low', 'medium', 'high'], 'high'],
];

export const OPENROUTER_CHAT_CONFIGS: ApiConfig[] = [...OPENROUTER_GOOGLE_CONFIGS, ...ADDITIONAL_MODELS.map(([modelName, label]): ApiConfig => ({
    id: `openrouter:${modelName}`, provider: `${label} · OpenRouter`, modelName,
    type: 'Chat', key: '', url: OPENROUTER_BASE_URL, followGlobalBaseUrl: false, chatProtocol: 'chat',
    chatCapabilities: { contextWindow: modelName.startsWith('anthropic/') ? 1000000 : modelName.startsWith('x-ai/') ? 500000 : /-(mini|nano)$/.test(modelName) ? 400000 : 1050000,
        maxOutputTokens: modelName.startsWith('x-ai/') ? 450000 : 128000, tools: true },
})), ...EXTRA_MODELS.map((model): ApiConfig => ({
    id: `openrouter:${model.id}`, provider: `${model.label}${model.free ? ' · 免费' : ''} · OpenRouter`, modelName: model.id,
    type: 'Chat', key: '', url: OPENROUTER_BASE_URL, followGlobalBaseUrl: false, chatProtocol: 'chat',
    chatCapabilities: { contextWindow: model.contextWindow, maxOutputTokens: model.maxOutputTokens, tools: model.parameters.includes('tools') },
}))];

/** 仅合并已收录的同版本 OpenRouter 模型；保留每个变体的原始配置和 ID。 */
export function groupOpenRouterModelVariants<T extends { id: string }>(models: T[]) {
    const rows: { id: string; label?: string; models: T[] }[] = [];
    for (const model of models) {
        const additional = ADDITIONAL_MODELS.find(([id]) => model.id === `openrouter:${id}`);
        const known = GOOGLE_MODELS.find(([slug]) => model.id === `openrouter:google/${slug}`);
        const family = known?.[0].match(/^gemini-(\d+(?:\.\d+)?)-/);
        const extra = getOpenRouterModelInfo(model.id);
        const label = additional?.[2] || (family ? `Gemini ${family[1]}` : extra?.family);
        const id = label ? `openrouter:${extra ? `${extra.id.split('/')[0]}/` : ''}${label}` : model.id;
        const existing = label && rows.find(row => row.id === id);
        if (existing) existing.models.push(model);
        else rows.push({ id, label, models: [model] });
    }
    return rows;
}
