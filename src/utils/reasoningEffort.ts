/**
 * GPT 5.6 Terra / Luna / Sol、GPT 6 Astra / Luna / Sol、GPT 6.1 Sol：Responses API reasoning.effort
 * 官网：none | minimal | low | medium | high | xhigh | max（无 ultra）
 * 菜单：轻度 / 中 / 高 / 极高 / 最大
 *
 * DeepSeek 官方：Chat Completions 用 thinking.type 开关思考；开启后再写
 * reasoning_effort（low / high / max）。关闭只发 thinking.disabled，
 * 不发 reasoning_effort:none。Responses 写 reasoning.effort（含 none）。
 *
 * MiMo 官方：Chat Completions 写 thinking.type enabled/disabled，
 * 纯文本 content 走 string；思考态不传 temperature / reasoning_effort。
 * 联网思考额外带官方 tools.web_search。
 *
 * Gemini 3.7 / 3.8 Flash、Gemini 4 Argon：同一套思考等级菜单，但按档位改写发送 model
 * （底模-thinking-low|medium|high）。关闭发底模，不写 reasoning.effort。
 * Gemini 4 Carbon 暂不提供思考档。
 *
 * Gemini 3.1 / 3.5：同一套型号菜单，按档位改写发送 model
 * （Pro/Flash 或 Lite），不写 reasoning.effort。
 *
 * Claude Opus 5.5：自适应思考常开，通过 effort 控制深度。
 * Claude 4.8 / Fable 5.1 / Sonnet 5.5 / Haiku 5.5：现有渠道的思考别名开关，改写发送 model
 * （底模 或 底模-thinking），不写 reasoning.effort。
 */

import {
    applyDeepSeekOfficialChatMode,
    isDeepSeekOfficialChatModel,
    isDeepSeekOfficialUrl,
    resolveDeepSeekOfficialReasoningEffort,
} from './deepseekOfficial';
import { applyMimoOfficialChatMode, isMimoOfficialChatModel, isMimoOfficialUrl } from './mimoOfficial';
import { isOpenRouterModel, isOpenRouterUrl, getOpenRouterReasoning, normalizeOpenRouterEffort, applyOpenRouterRequestOptions } from '../config/openRouterModels';
import { isOpenAiOfficialModel, getOpenAiOfficialEfforts, type OpenAiOfficialEffort } from '../config/openAiOfficialModels';
import {
    getGoogleOfficialChatEfforts,
    getGoogleOfficialDefaultChatEffort,
    isGoogleChatOfficialModel,
    isGoogleOfficialUrl,
    type GoogleOfficialChatEffort,
} from '../config/googleOfficialModels';
import { getRunwareModel, schemaOptions } from '../config/runwareModels';
import { isRunwareModel } from './runwareSoon';
import { isRunningHubModel } from './runningHubApi';
import { getRunningHubLlmModel } from '../config/runningHubLlm';
import { isSoonStudioOpenRouterSend, resolveOpenRouterRequestModelName, resolveOpenRouterSoonRequestGroup } from './openRouterSoon';
import { sharedEndpointId } from '../config/endpointConnections';

import { GEMINI_WEB_EFFORTS, geminiWebMode } from '../config/geminiWebModels';

export const REASONING_EFFORT_VALUES = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORT_VALUES)[number] | 'none' | 'minimal' | 'ultra' | 'persistent';

export const DEFAULT_REASONING_EFFORT: ReasoningEffort = 'high';

/** 普通 Chat 输出额度 */
export const DEFAULT_CHAT_MAX_TOKENS = 16000;
/** 思考模型留给正文的额度，避免 thinking 把 maxOutputTokens 吃光 */
export const THINKING_ANSWER_RESERVE_TOKENS = 16000;

const GEMINI_OFFICIAL_THINKING_BUDGET = {
    low: 2048,
    medium: 8192,
    high: 16384,
} as const;

export const CHAT_REASONING_EFFORT_LS_KEY = 'qiaodoumayi_chat_reasoning_effort';

const GPT_REASONING_MODEL_IDS = new Set([
    'gpt-5.6-terra',
    'gpt-5.6-luna',
    'gpt-5.6-sol',
    'gpt-6-astra',
    'gpt-6-luna',
    'gpt-6-sol',
    'gpt-6.1-sol',
    'gpt-6.1-terra',
    'gpt-6.2-sol',
    'gpt-6.2-astra',
    'gpt-6.3-astra',
]);

const GPT_REASONING_MODEL_NAME_RE = /gpt-5\.6-(terra|luna|sol)|gpt-6\.1-(sol|terra)|gpt-6-(astra|luna|sol)/i;

const DEEPSEEK_OFFICIAL_SEND_MODEL_NAMES = new Set([
    'deepseek-flash',
]);

const GEMINI_FLASH_THINKING_MODEL_IDS = new Set([
    'gemini-3.7-flash',
    'gemini-3.8-flash',
    'gemini-4-argon',
]);

/** Flash / Argon 思考别名，含 google/ 前缀与已拼好的 -thinking-* */
const GEMINI_FLASH_THINKING_MODEL_RE =
    /(?:^|\/)(gemini-3\.[78]-flash|gemini-4-argon)(?:-thinking-(low|medium|high))?$/i;

const CLAUDE_THINKING_TOGGLE_MODEL_IDS = new Set([
    'claude-opus-4-8',
    'claude-opus-4-8-thinking',
    'claude-fable-5-1',
    'claude-fable-5-1-thinking',
    'claude-sonnet-5-5',
    'claude-sonnet-5-5-thinking',
    'claude-sonnet-5-6',
    'claude-sonnet-5-6-thinking',
    'claude-haiku-5-5',
    'claude-haiku-5-5-thinking',
]);

/** 旧渠道思考别名，含已拼好的 -thinking */
const CLAUDE_THINKING_TOGGLE_MODEL_RE =
    /(?:^|\/)(claude-opus-4-8|claude-fable-5-1|claude-sonnet-5-[56]|claude-haiku-5-5)(?:-thinking)?$/i;

export function usesClaudeAdaptiveThinking(modelId?: string | null, modelName?: string | null): boolean {
    return [modelId, modelName].some(value => /(?:^|\/)claude-(?:opus-5-[56]|fable-5-2)(?:-thinking)?$/i.test(String(value || '').trim()));
}

const GEMINI_31_VARIANT_MODEL_IDS = new Set([
    'gemini-3.1-pro',
    'gemini-3.1-flash-lite-preview',
]);

const GEMINI_35_VARIANT_MODEL_IDS = new Set([
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
]);

/** gemini-3.1-pro-preview / gemini-3.1-flash-lite-preview，含 google/ 前缀 */
const GEMINI_31_VARIANT_MODEL_RE =
    /(?:^|\/)gemini-3\.1-(?:pro(?:-preview)?|flash-lite(?:-preview)?)$/i;

/** gemini-3.5-flash / gemini-3.5-flash-lite，含 google/ 前缀 */
const GEMINI_35_VARIANT_MODEL_RE = /(?:^|\/)gemini-3\.5-flash(?:-lite)?$/i;

/** 已从列表隐藏、改由思考/型号开关切换的旧 Chat 模型 id */
const MERGED_CHAT_MODEL_SELECTION: Record<string, { id: string; effort: ReasoningEffort }> = {
    'claude-opus-4-8-thinking': { id: 'claude-opus-4-8', effort: 'high' },
    'claude-opus-5-5-thinking': { id: 'claude-opus-5-5', effort: 'high' },
    'claude-sonnet-5-5-thinking': { id: 'claude-sonnet-5-5', effort: 'high' },
    'claude-sonnet-5-6-thinking': { id: 'claude-sonnet-5-6', effort: 'high' },
    'claude-haiku-5-5-thinking': { id: 'claude-haiku-5-5', effort: 'high' },
    'gemini-3.1-flash-lite-preview': { id: 'gemini-3.1-pro', effort: 'low' },
    'gemini-3.5-flash-lite': { id: 'gemini-3.5-flash', effort: 'low' },
};

export type GeminiThinkingEffort = 'low' | 'medium' | 'high';

export type ReasoningEffortOption = {
    value: ReasoningEffort;
    label: string;
    description?: string;
};

/** 菜单档位对应 reasoning.effort：low / medium / high / xhigh / max */
export const REASONING_EFFORT_OPTIONS: ReasoningEffortOption[] = [
    { value: 'low', label: '轻度' },
    { value: 'medium', label: '中' },
    { value: 'high', label: '高' },
    { value: 'xhigh', label: '极高' },
    { value: 'max', label: '最大' },
];

/** DeepSeek 官方：none 关闭思考；low / high / max */
export const DEEPSEEK_REASONING_EFFORT_OPTIONS: ReasoningEffortOption[] = [
    { value: 'none', label: '关闭' },
    { value: 'low', label: '轻度' },
    { value: 'high', label: '高' },
    { value: 'max', label: '最大' },
];

/** Gemini Flash / Argon：关闭发底模；轻度 / 中 / 高改写 -thinking-* */
export const GEMINI_THINKING_EFFORT_OPTIONS: ReasoningEffortOption[] = [
    { value: 'none', label: '关闭' },
    { value: 'low', label: '轻度' },
    { value: 'medium', label: '中' },
    { value: 'high', label: '高' },
];

/** Claude：关闭发底模，思考发 -thinking */
export const CLAUDE_THINKING_TOGGLE_OPTIONS: ReasoningEffortOption[] = [
    { value: 'low', label: '关闭' },
    { value: 'high', label: '思考' },
];

/** MiMo 官渠：关闭 / 思考 / 联网思考（官方 web_search） */
export const MIMO_THINKING_TOGGLE_OPTIONS: ReasoningEffortOption[] = [
    { value: 'none', label: '关闭' },
    { value: 'high', label: '思考' },
    { value: 'xhigh', label: '联网思考' },
];

/** Gemini 3.1：Pro 发底模，Lite 发 flash-lite */
export const GEMINI_31_VARIANT_OPTIONS: ReasoningEffortOption[] = [
    { value: 'high', label: 'Pro' },
    { value: 'low', label: 'Lite' },
];

/** Gemini 3.5：Flash 发底模，Lite 发 flash-lite */
export const GEMINI_35_VARIANT_OPTIONS: ReasoningEffortOption[] = [
    { value: 'high', label: 'Flash' },
    { value: 'low', label: 'Lite' },
];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
    return typeof value === 'string' && (REASONING_EFFORT_VALUES as readonly string[]).includes(value);
}

export function normalizeReasoningEffort(value: unknown): ReasoningEffort {
    if (value === 'none' || value === 'minimal') return value;
    return isReasoningEffort(value) ? value : DEFAULT_REASONING_EFFORT;
}

function matchGeminiFlashThinkingModel(value: string): RegExpMatchArray | null {
    return String(value || '').trim().match(GEMINI_FLASH_THINKING_MODEL_RE);
}

function matchClaudeThinkingToggleModel(value: string): RegExpMatchArray | null {
    return String(value || '').trim().match(CLAUDE_THINKING_TOGGLE_MODEL_RE);
}

function matchGemini31VariantModel(value: string): boolean {
    return GEMINI_31_VARIANT_MODEL_RE.test(String(value || '').trim());
}

function matchGemini35VariantModel(value: string): boolean {
    return GEMINI_35_VARIANT_MODEL_RE.test(String(value || '').trim());
}

function modelKeyInSet(
    ids: Set<string>,
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    return (id.length > 0 && ids.has(id)) || (name.length > 0 && ids.has(name));
}

/** 旧列表里的 Lite / thinking 变体 → 合并后的底模 + 档位 */
export function resolveMergedChatModelSelection(modelId: string | undefined | null): {
    id: string;
    effort?: ReasoningEffort;
} {
    const id = String(modelId || '').trim();
    return MERGED_CHAT_MODEL_SELECTION[id] || { id };
}

export function usesGemini31VariantSendModel(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    if (isGoogleChatOfficialModel(modelId)) return false;
    if (modelKeyInSet(GEMINI_31_VARIANT_MODEL_IDS, modelId, modelName)) return true;
    return matchGemini31VariantModel(String(modelId || '')) || matchGemini31VariantModel(String(modelName || ''));
}

export function usesGemini35VariantSendModel(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    if (isGoogleChatOfficialModel(modelId)) return false;
    if (modelKeyInSet(GEMINI_35_VARIANT_MODEL_IDS, modelId, modelName)) return true;
    return matchGemini35VariantModel(String(modelId || '')) || matchGemini35VariantModel(String(modelName || ''));
}

/** Gemini 3.1 / 3.5：型号开关改写发送 model */
export function usesGeminiVariantSendModel(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    return usesGemini31VariantSendModel(modelId, modelName) || usesGemini35VariantSendModel(modelId, modelName);
}

/** Gemini 3.7 / 3.8 Flash、Gemini 4 Argon：思考等级改写发送 model，不走 reasoning.effort 字段 */
export function usesGeminiThinkingSendModel(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    if (isGoogleChatOfficialModel(modelId)) return false;
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    if (GEMINI_FLASH_THINKING_MODEL_IDS.has(id) || GEMINI_FLASH_THINKING_MODEL_IDS.has(name)) {
        return true;
    }
    return Boolean(matchGeminiFlashThinkingModel(id) || matchGeminiFlashThinkingModel(name));
}

/** Claude 4.8 / Fable 5.1 / Sonnet 5.5 / Haiku 5.5：思考开关改写发送 model */
export function usesClaudeThinkingSendModel(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    if (CLAUDE_THINKING_TOGGLE_MODEL_IDS.has(id) || CLAUDE_THINKING_TOGGLE_MODEL_IDS.has(name)) {
        return true;
    }
    return Boolean(matchClaudeThinkingToggleModel(id) || matchClaudeThinkingToggleModel(name));
}

/** 按 model 别名发送思考档位 / 型号，不写 reasoning.effort */
export function usesThinkingSendModel(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    return (
        usesGeminiThinkingSendModel(modelId, modelName) ||
        usesClaudeThinkingSendModel(modelId, modelName) ||
        usesGeminiVariantSendModel(modelId, modelName)
    );
}

export function usesDeepSeekOfficialThinking(
    modelId?: string | null,
    modelName?: string | null,
    baseUrl?: string | null,
): boolean {
    if (isDeepSeekOfficialChatModel(modelId)) return true;
    if (isDeepSeekOfficialUrl(baseUrl)) return true;
    const name = String(modelName || '').trim().toLowerCase();
    return DEEPSEEK_OFFICIAL_SEND_MODEL_NAMES.has(name);
}

export function usesMimoOfficialThinking(
    modelId?: string | null,
    modelName?: string | null,
    baseUrl?: string | null,
): boolean {
    if (isOpenRouterModel(modelId) || isOpenRouterUrl(baseUrl)) return false;
    if (isMimoOfficialChatModel(modelId)) return true;
    if (isMimoOfficialUrl(baseUrl)) return true;
    const name = String(modelName || '').trim().toLowerCase();
    return name.includes('mimo-v2.');
}

function isSoonGemini38NoBaseModel(
    modelId?: string | null,
    modelName?: string | null,
    baseUrl?: string | null,
): boolean {
    if (isOpenRouterModel(modelId) || isRunwareModel(modelId) || isRunningHubModel(modelId)) {
        return false;
    }
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    const isGemini38 = id === 'gemini-3.8-flash' || /(?:^|\/)gemini-3\.8-flash(?:-thinking-(?:low|medium|high))?$/i.test(name);
    if (!isGemini38) return false;
    let resolvedUrl = String(baseUrl || '').trim();
    if (!resolvedUrl) {
        try {
            resolvedUrl = localStorage.getItem('qiaodoumayi_global_base_url') || '';
        } catch {
            resolvedUrl = '';
        }
    }
    return sharedEndpointId(resolvedUrl) === 'soonstudio';
}

export function getReasoningEffortOptionsForModel(
    modelId?: string | null,
    modelName?: string | null,
    baseUrl?: string | null,
): ReasoningEffortOption[] {
    if (geminiWebMode(modelId)) return geminiWebMode(modelId) === 'auto' ? [] : GEMINI_WEB_EFFORTS;
    if (isOpenAiOfficialModel(modelId)) return getOpenAiOfficialEfforts(modelId).map(value => ({ value,
        label: ({ none: '关闭', low: '轻度', medium: '中', high: '高', xhigh: '极高', max: '最大' })[value] }));
    if (isGoogleChatOfficialModel(modelId)) return getGoogleOfficialChatEfforts(modelId, modelName).map(value => ({
        value,
        label: ({ minimal: '极轻', low: '轻度', medium: '中', high: '高', xhigh: '极高' })[value],
    }));
    if (isRunningHubModel(modelId)) return getRunningHubLlmModel(modelId)?.reasoning ? REASONING_EFFORT_OPTIONS : [];
    if (isRunwareModel(modelId)) return schemaOptions(getRunwareModel(modelId)?.request.properties.settings?.properties?.thinkingLevel)
        .filter(value => value !== 'adaptive').map(value => String(value).toLowerCase() === 'off' ? 'none' : String(value).toLowerCase())
        .map(value => ({ value: value as ReasoningEffort, label: ({ none: '关闭', minimal: '极轻', low: '轻度', medium: '中', high: '高', xhigh: '极高', max: '最大' } as Record<string, string>)[value] || value }));
    if (isOpenRouterModel(modelId)) return (getOpenRouterReasoning(modelId)?.efforts || []).map(value => ({ value,
        label: value === 'none' ? '关闭' : getOpenRouterReasoning(modelId)?.toggleOnly ? '开启' : value === 'minimal' ? '极轻' : value === 'low' ? '轻度' : value === 'medium' ? '中' : value === 'high' ? '高' : value === 'xhigh' ? '极高' : '最大' }));
    if (usesClaudeAdaptiveThinking(modelId, modelName)) return REASONING_EFFORT_OPTIONS;
    if (usesClaudeThinkingSendModel(modelId, modelName)) return CLAUDE_THINKING_TOGGLE_OPTIONS;
    if (usesGemini31VariantSendModel(modelId, modelName)) return GEMINI_31_VARIANT_OPTIONS;
    if (usesGemini35VariantSendModel(modelId, modelName)) return GEMINI_35_VARIANT_OPTIONS;
    if (usesGeminiThinkingSendModel(modelId, modelName)) {
        return isSoonGemini38NoBaseModel(modelId, modelName, baseUrl)
            ? GEMINI_THINKING_EFFORT_OPTIONS.filter((opt) => opt.value !== 'none')
            : GEMINI_THINKING_EFFORT_OPTIONS;
    }
    if (usesDeepSeekOfficialThinking(modelId, modelName)) return DEEPSEEK_REASONING_EFFORT_OPTIONS;
    if (usesMimoOfficialThinking(modelId, modelName)) return MIMO_THINKING_TOGGLE_OPTIONS;
    return REASONING_EFFORT_OPTIONS;
}

export function normalizeReasoningEffortForModel(
    modelId: string | undefined | null,
    value: unknown,
    modelName?: string | null,
    baseUrl?: string | null,
): ReasoningEffort {
    if (geminiWebMode(modelId)) return value === 'medium' || value === 'high' ? value : 'low';
    if (isOpenAiOfficialModel(modelId)) {
        const efforts = getOpenAiOfficialEfforts(modelId);
        if (efforts.includes(value as OpenAiOfficialEffort)) return value as OpenAiOfficialEffort;
        if (value === 'none' || value === 'minimal' || value === 'low') return efforts[0] || 'medium';
        if (value === 'max' || value === 'ultra') return efforts.at(-1) || 'high';
        return 'high';
    }
    if (isGoogleChatOfficialModel(modelId)) {
        const efforts = getGoogleOfficialChatEfforts(modelId, modelName);
        const defaultEffort = getGoogleOfficialDefaultChatEffort(modelId, modelName);
        if (efforts.includes(value as GoogleOfficialChatEffort)) return value as GoogleOfficialChatEffort;
        if (value === 'none' || value === 'minimal') return efforts[0] || defaultEffort;
        if (value === 'low') return efforts.includes('low') ? 'low' : (efforts[0] || defaultEffort);
        if (value === 'medium') return efforts.includes('medium') ? 'medium' : defaultEffort;
        if (value === 'xhigh' || value === 'max' || value === 'ultra' || value === 'persistent') {
            return efforts[efforts.length - 1] || defaultEffort;
        }
        return defaultEffort;
    }
    if (isRunwareModel(modelId) || isRunningHubModel(modelId)) {
        const options = getReasoningEffortOptionsForModel(modelId);
        return options.find(option => option.value === value)?.value || options.find(option => option.value === 'medium')?.value || options[0]?.value || DEFAULT_REASONING_EFFORT;
    }
    if (isOpenRouterModel(modelId)) return normalizeOpenRouterEffort(modelId, value) || DEFAULT_REASONING_EFFORT;
    if (usesClaudeAdaptiveThinking(modelId, modelName)) {
        if (value === 'none' || value === 'minimal') return 'low';
        return isReasoningEffort(value) ? value : 'medium';
    }
    if (usesDeepSeekOfficialThinking(modelId, modelName)) {
        if (value === 'none') return 'none';
        if (value === 'low' || value === 'minimal') return 'low';
        if (value === 'max') return 'max';
        return 'high';
    }
    if (usesMimoOfficialThinking(modelId, modelName)) {
        if (value == null || value === '') return 'none';
        if (value === 'none' || value === 'low' || value === 'minimal') return 'none';
        if (value === 'xhigh' || value === 'max') return 'xhigh';
        return 'high';
    }
    const effort = normalizeReasoningEffort(value);
    if (usesClaudeThinkingSendModel(modelId, modelName) || usesGeminiVariantSendModel(modelId, modelName)) {
        return effort === 'low' ? 'low' : 'high';
    }
    if (usesGeminiThinkingSendModel(modelId, modelName)) {
        if (effort === 'none') return isSoonGemini38NoBaseModel(modelId, modelName, baseUrl) ? 'medium' : 'none';
        if (effort === 'low' || effort === 'medium' || effort === 'high') return effort;
        return 'high';
    }
    if (effort === 'none' || effort === 'minimal') return DEFAULT_REASONING_EFFORT;
    return effort;
}

function geminiThinkingLevel(effort?: ReasoningEffort | null): GeminiThinkingEffort {
    if (effort === 'low' || effort === 'medium' || effort === 'high') return effort;
    return 'high';
}

export function resolveGeminiOfficialThinkingLevel(
    effort?: ReasoningEffort | null,
): 'LOW' | 'MEDIUM' | 'HIGH' {
    return geminiThinkingLevel(effort).toUpperCase() as 'LOW' | 'MEDIUM' | 'HIGH';
}

export function resolveGeminiOfficialThinkingBudget(effort?: ReasoningEffort | null): number {
    return GEMINI_OFFICIAL_THINKING_BUDGET[geminiThinkingLevel(effort)];
}

export type GeminiOfficialThinkingConfig = {
    thinkingBudget: number;
    includeThoughts: false;
};

/**
 * Gemini 官方 generateContent：只写 thinkingBudget。
 * 网关拒绝同时带 thinkingBudget 和 thinkingLevel（400: You can only set only one）。
 * 档位已经体现在模型名（thinking-low/medium/high）和预算数字里。
 */
export function buildGeminiOfficialThinkingConfig(
    modelName: string,
    effort?: ReasoningEffort | null,
): GeminiOfficialThinkingConfig | undefined {
    const name = String(modelName || '').trim();
    if (!name || effort === 'none') return undefined;
    if (!name.toLowerCase().includes('thinking') && !usesGeminiThinkingSendModel(undefined, name)) {
        return undefined;
    }
    return {
        thinkingBudget: resolveGeminiOfficialThinkingBudget(effort),
        includeThoughts: false,
    };
}

/** 思考档会占用输出额度；官方/兼容接口都要给正文留出空间 */
export function resolveChatMaxTokensForModel(
    modelId?: string | null,
    modelName?: string | null,
    effort?: ReasoningEffort | null,
    requested?: number,
): number {
    const base = requested && requested > 0 ? requested : DEFAULT_CHAT_MAX_TOKENS;
    if (usesClaudeAdaptiveThinking(modelId, modelName)) {
        // Opus 5.5 always thinks; the same output cap must also leave room for text/tools.
        return Math.max(base, effort === 'xhigh' || effort === 'max' ? 64000 : 32000);
    }
    const name = String(modelName || '');
    const needsThinkingHeadroom =
        effort !== 'none' &&
        (usesGeminiThinkingSendModel(modelId, name) || name.toLowerCase().includes('thinking'));
    if (!needsThinkingHeadroom) return base;
    return Math.max(base, resolveGeminiOfficialThinkingBudget(effort) + THINKING_ANSWER_RESERVE_TOKENS);
}

function isClaudeThinkingOn(effort?: ReasoningEffort | null): boolean {
    return Boolean(effort) && effort !== 'low';
}

function gatewayPrefix(source: string): string {
    const slash = source.lastIndexOf('/');
    return slash >= 0 ? source.slice(0, slash + 1) : '';
}

function resolveGeminiVariantSendModelName(source: string, effort: ReasoningEffort): string | null {
    const lite = effort === 'low';
    if (matchGemini31VariantModel(source)) {
        const prefix = gatewayPrefix(source);
        if (prefix) {
            return lite ? `${prefix}gemini-3.1-flash-lite` : `${prefix}gemini-3.1-pro-preview`;
        }
        return lite ? 'gemini-3.1-flash-lite-preview' : 'gemini-3.1-pro-preview';
    }
    if (matchGemini35VariantModel(source)) {
        return `${gatewayPrefix(source)}${lite ? 'gemini-3.5-flash-lite' : 'gemini-3.5-flash'}`;
    }
    return null;
}

/**
 * 按思考档位 / 型号改写发送 model。
 * Gemini 3.7/3.8、Gemini 4 Argon：关闭发底模；high → 底模-thinking-high
 * Gemini 3.1/3.5：Pro/Flash 发底模，Lite 发 flash-lite
 * Claude：底模 + 思考 → 底模-thinking；关闭 → 底模
 */
export function resolveThinkingSendModelName(
    modelId: string | undefined | null,
    modelName: string,
    effort?: ReasoningEffort | null,
    baseUrl?: string | null,
): string {
    const rawName = String(modelName || '').trim();
    if (isRunwareModel(modelId) || isRunningHubModel(modelId)) return rawName;
    if (isOpenRouterModel(modelId)) return rawName;
    if (isGoogleChatOfficialModel(modelId) || isGoogleOfficialUrl(baseUrl)) return rawName;
    const source = rawName || String(modelId || '').trim();
    if (usesClaudeAdaptiveThinking(modelId, source)) return source.replace(/-thinking$/i, '');
    if (!effort) return rawName;

    const variantName = resolveGeminiVariantSendModelName(source, effort);
    if (variantName) return variantName;

    if (usesClaudeThinkingSendModel(modelId, source)) {
        if (!matchClaudeThinkingToggleModel(source)) return rawName;
        return source.replace(
            /(claude-opus-4-8|claude-opus-5-5|claude-fable-5-1|claude-sonnet-5-[56]|claude-haiku-5-5)(?:-thinking)?$/i,
            (_, base: string) => (isClaudeThinkingOn(effort) ? `${base}-thinking` : base),
        );
    }

    if (!usesGeminiThinkingSendModel(modelId, source)) return rawName;
    if (!matchGeminiFlashThinkingModel(source)) return rawName;
    const thinkingSuffix = /(gemini-3\.[78]-flash|gemini-4-argon)(?:-thinking-(?:low|medium|high))?$/i;
    if (effort === 'none') {
        return isSoonGemini38NoBaseModel(modelId, source, baseUrl)
            ? source.replace(thinkingSuffix, '$1-thinking-medium')
            : source.replace(thinkingSuffix, '$1');
    }
    return source.replace(thinkingSuffix, `$1-thinking-${geminiThinkingLevel(effort)}`);
}

/** Terra / Luna / Sol / Astra / GPT 6 Luna / Sol / GPT 6.1 Sol、Gemini Flash 思考等级、Gemini 3.1/3.5 型号、Claude 思考开关 */
export function supportsReasoningEffortForModel(
    modelId: string | undefined | null,
    modelName?: string | null,
): boolean {
    if (geminiWebMode(modelId)) return geminiWebMode(modelId) !== 'auto';
    if (isOpenAiOfficialModel(modelId)) return getOpenAiOfficialEfforts(modelId).length > 0;
    if (isGoogleChatOfficialModel(modelId)) return getGoogleOfficialChatEfforts(modelId, modelName).length > 0;
    if (isRunwareModel(modelId) || isRunningHubModel(modelId)) return getReasoningEffortOptionsForModel(modelId).length > 0;
    if (isOpenRouterModel(modelId)) return !!getOpenRouterReasoning(modelId)?.efforts.length;
    if (usesClaudeAdaptiveThinking(modelId, modelName)) return true;
    if (usesThinkingSendModel(modelId, modelName)) return true;
    if (usesDeepSeekOfficialThinking(modelId, modelName)) return true;
    if (usesMimoOfficialThinking(modelId, modelName)) return true;
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    if (GPT_REASONING_MODEL_IDS.has(id) || GPT_REASONING_MODEL_IDS.has(name)) return true;
    return GPT_REASONING_MODEL_NAME_RE.test(id) || GPT_REASONING_MODEL_NAME_RE.test(name);
}

/** GPT 走 reasoning.effort 字段；Gemini / Claude 只改 model，不应为此切 Responses */
export function usesReasoningEffortApiField(
    modelId?: string | null,
    modelName?: string | null,
): boolean {
    return (
        supportsReasoningEffortForModel(modelId, modelName) &&
        !usesThinkingSendModel(modelId, modelName) &&
        !usesMimoOfficialThinking(modelId, modelName)
    );
}

export function reasoningEffortLabel(value: unknown): string {
    const effort = normalizeReasoningEffort(value);
    return REASONING_EFFORT_OPTIONS.find((opt) => opt.value === effort)?.label || '高';
}

export function loadChatReasoningEffort(): ReasoningEffort {
    try {
        const saved = localStorage.getItem(CHAT_REASONING_EFFORT_LS_KEY);
        return saved === 'persistent' || saved === 'ultra' || saved === 'none' || saved === 'minimal' ? saved : normalizeReasoningEffort(saved);
    } catch {
        return DEFAULT_REASONING_EFFORT;
    }
}

export function saveChatReasoningEffort(effort: ReasoningEffort): void {
    try {
        localStorage.setItem(CHAT_REASONING_EFFORT_LS_KEY, effort);
    } catch {
        /* ignore */
    }
}

function logReasoningEffortSent(
    api: 'Responses' | 'Chat Completions',
    field: string,
    body: Record<string, unknown>,
    effort: ReasoningEffort,
): void {
    const model = typeof body.model === 'string' ? body.model : '';
    console.log(
        `[ReasoningEffort] 已发送 ${api} ${field}=${effort}${model ? ` model=${model}` : ''}`,
    );
}

function applyThinkingSendModelAlias(
    body: Record<string, unknown>,
    effort: ReasoningEffort,
    ctx?: ReasoningEffortApplyCtx | null,
): boolean {
    const model = typeof body.model === 'string' ? body.model : '';
    if (!usesThinkingSendModel(ctx?.modelId, model)) return false;
    body.model = resolveThinkingSendModelName(ctx?.modelId, model, effort, ctx?.baseUrl);
    return true;
}

export type ReasoningEffortApplyCtx = {
    modelId?: string | null;
    baseUrl?: string | null;
    webSearchEnabled?: boolean;
    platformGroup?: string | null;
};

/** Responses：GPT 写 reasoning.effort；Gemini / Claude 改写 model */
export function applyReasoningEffortToResponsesBody(
    body: Record<string, unknown>,
    effort?: ReasoningEffort | null,
    ctx?: ReasoningEffortApplyCtx | null,
): Record<string, unknown> {
    if (isOpenAiOfficialModel(ctx?.modelId)) {
        const officialEffort = normalizeReasoningEffortForModel(ctx?.modelId, effort);
        body.reasoning = { effort: officialEffort };
        if (officialEffort !== 'none') {
            delete body.temperature;
            delete body.top_p;
            delete body.top_logprobs;
        }
        return body;
    }
    if (isOpenRouterModel(ctx?.modelId) || isOpenRouterUrl(ctx?.baseUrl)) {
        applyOpenRouterRequestOptions(body, effort);
        if (typeof body.model === 'string') body.model = resolveOpenRouterRequestModelName(body.model);
        const soonGroup = resolveOpenRouterSoonRequestGroup(ctx?.platformGroup);
        if (soonGroup) body.group = soonGroup;
        return body;
    }
    if (usesClaudeAdaptiveThinking(ctx?.modelId, String(body.model || ''))) {
        applyClaudeAdaptiveRequest(body);
        body.reasoning = { effort: normalizeReasoningEffortForModel(ctx?.modelId, effort, String(body.model)) };
        return body;
    }
    if (usesDeepSeekOfficialThinking(ctx?.modelId, typeof body.model === 'string' ? body.model : '', ctx?.baseUrl)) {
        const officialEffort = resolveDeepSeekOfficialReasoningEffort(effort ?? DEFAULT_REASONING_EFFORT);
        body.reasoning = { effort: officialEffort };
        logReasoningEffortSent('Responses', 'reasoning.effort', body, officialEffort);
        return body;
    }
    if (usesMimoOfficialThinking(ctx?.modelId, typeof body.model === 'string' ? body.model : '', ctx?.baseUrl)) {
        return body;
    }
    if (!effort) return body;
    if (applyThinkingSendModelAlias(body, effort, ctx)) {
        logReasoningEffortSent('Responses', 'model', body, effort);
        return body;
    }
    body.reasoning = { effort };
    logReasoningEffortSent('Responses', 'reasoning.effort', body, effort);
    return body;
}

/** Chat Completions：GPT 写 reasoning_effort；DeepSeek 写 thinking.type，开启时再写 reasoning_effort；Gemini / Claude 改写 model */
export function applyReasoningEffortToChatCompletionsBody(
    body: Record<string, unknown>,
    effort?: ReasoningEffort | null,
    ctx?: ReasoningEffortApplyCtx | null,
): Record<string, unknown> {
    if (isGoogleChatOfficialModel(ctx?.modelId) || isGoogleOfficialUrl(ctx?.baseUrl)) {
        const rawModel = typeof body.model === 'string' ? body.model : '';
        const googleId = isGoogleChatOfficialModel(ctx?.modelId)
            ? ctx!.modelId!
            : `google:${rawModel.replace(/^models\//i, '').trim()}`;
        if (effort) {
            body.reasoning_effort = normalizeReasoningEffortForModel(googleId, effort, rawModel);
        }
        if (ctx?.webSearchEnabled) {
            body.google_search = true;
        }
        return body;
    }
    if (isRunwareModel(ctx?.modelId) || isRunningHubModel(ctx?.modelId)) {
        if (effort) body.reasoning_effort = normalizeReasoningEffortForModel(ctx?.modelId, effort);
        return body;
    }
    if (isOpenRouterModel(ctx?.modelId) || isOpenRouterUrl(ctx?.baseUrl)) {
        if (isSoonStudioOpenRouterSend()) {
            if (typeof body.model === 'string') body.model = resolveOpenRouterRequestModelName(body.model);
            delete body.cache_control;
            delete body.plugins;
            delete body.reasoning;
            delete body.reasoning_effort;
            delete body.group;
            if (body.stream !== false) body.stream = true;
            return body;
        }
        applyOpenRouterRequestOptions(body, effort);
        if (ctx?.webSearchEnabled) body.plugins = [{ id: 'web' }];
        if (/^(anthropic\/claude-|openai\/gpt-)/.test(String(body.model))) {
            delete body.temperature;
            delete body.top_p;
        }
        if (String(body.model).startsWith('anthropic/claude-')) body.cache_control = { type: 'ephemeral' };
        if (typeof body.model === 'string') body.model = resolveOpenRouterRequestModelName(body.model);
        if (body.stream !== false) body.stream = true;
        return body;
    }
    if (usesClaudeAdaptiveThinking(ctx?.modelId, String(body.model || ''))) {
        applyClaudeAdaptiveRequest(body);
        // Comfly's reasoning_effort conversion uses legacy thinking controls.
        // Its Chat endpoint also accepts native adaptive fields.
        if (/^https?:\/\/ai\.comfly\.org(?::\d+)?(?:[/?#]|$)/i.test(ctx?.baseUrl || '')) {
            delete body.reasoning_effort;
            delete body.reasoning;
            body.thinking = { type: 'adaptive' };
            body.output_config = { effort: normalizeReasoningEffortForModel(ctx?.modelId, effort, String(body.model)) };
            return attachClaudePromptCache(body);
        }
        body.reasoning_effort = normalizeReasoningEffortForModel(ctx?.modelId, effort, String(body.model));
        return attachClaudePromptCache(body);
    }
    if (usesDeepSeekOfficialThinking(ctx?.modelId, typeof body.model === 'string' ? body.model : '', ctx?.baseUrl)) {
        const official = applyDeepSeekOfficialChatMode(body, effort ?? DEFAULT_REASONING_EFFORT);
        logReasoningEffortSent(
            'Chat Completions',
            'thinking+reasoning_effort',
            official,
            official.reasoning_effort as ReasoningEffort,
        );
        return official;
    }
    if (usesMimoOfficialThinking(ctx?.modelId, typeof body.model === 'string' ? body.model : '', ctx?.baseUrl)) {
        const official = applyMimoOfficialChatMode(body, effort ?? DEFAULT_REASONING_EFFORT);
        logReasoningEffortSent(
            'Chat Completions',
            'thinking.type',
            official,
            official.thinking && typeof official.thinking === 'object' && (official.thinking as { type?: string }).type === 'disabled'
                ? 'none'
                : 'high',
        );
        return official;
    }
    if (!effort) return attachClaudePromptCache(body);
    if (applyThinkingSendModelAlias(body, effort, ctx)) {
        logReasoningEffortSent('Chat Completions', 'model', body, effort);
        return attachClaudePromptCache(body);
    }
    body.reasoning_effort = effort;
    logReasoningEffortSent('Chat Completions', 'reasoning_effort', body, effort);
    return attachClaudePromptCache(body);
}

function attachClaudePromptCache(body: Record<string, unknown>): Record<string, unknown> {
    if (/claude/i.test(String(body.model || '')) && !body.cache_control) body.cache_control = { type: 'ephemeral' };
    return body;
}

function applyClaudeAdaptiveRequest(body: Record<string, unknown>): void {
    body.model = String(body.model || '').replace(/-thinking$/i, '');
    delete body.temperature;
    delete body.top_p;
    delete body.top_k;
    if (body.tool_choice === 'required' || typeof body.tool_choice === 'object') body.tool_choice = 'auto';
}

export function resolveReasoningEffortForModel(
    modelId: string | undefined | null,
    stored: unknown,
    modelName?: string | null,
): ReasoningEffort | undefined {
    if (!supportsReasoningEffortForModel(modelId, modelName)) return undefined;
    return normalizeReasoningEffortForModel(modelId, stored, modelName);
}

/**
 * GPT 5.6 高档推理首字可达 270s+；Local Skill 若按 240s 硬切会被当成断线。
 * 按档位给流式空闲超时：有新 token / reasoning 就重置。
 */
export function recommendedStreamTimeoutMs(effort?: ReasoningEffort | null, options?: { thirdParty?: boolean }): number {
    const tier = effort === 'max' ? 600_000
        : effort === 'xhigh' ? 480_000
        : effort === 'high' ? 360_000
        : effort === 'low' ? 240_000
        : 300_000;
    // 第三方网关经常把整段思考缓冲到结束才下发。流一旦开始，10 分钟没有新字节仍视为断线。
    return options?.thirdParty ? Math.max(tier, 600_000) : tier;
}

/** 第三方首包前的等待。思考可能超过 10 分钟且期间没有任何字节。 */
export const THIRD_PARTY_FIRST_BYTE_TIMEOUT_MS = 30 * 60 * 1000;

export function recommendedFirstByteTimeoutMs(effort?: ReasoningEffort | null, options?: { thirdParty?: boolean }): number {
    const idle = recommendedStreamTimeoutMs(effort, options);
    return options?.thirdParty ? Math.max(idle, THIRD_PARTY_FIRST_BYTE_TIMEOUT_MS) : idle;
}
