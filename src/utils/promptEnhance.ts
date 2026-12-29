/**
 * 增强提示词：对话对齐 DeepSeek 官方（明文进出、流式写回输入框）；
 * 绘画 / 视频 / 文本仍走 text + 媒体占位协议。模型从画布第三方 Chat API 读。
 */

import { apiConfigManager } from '../config';
import type { ApiConfig } from '../config/api.types';
import { isCodexChatModel } from './codexChat';
import { getLastUsedModel, saveLastUsedModel } from './modelSettingsMemory';
import { postAgentChatRequest, readAgentChatStream } from './agentChatStream';
import { resolveNodeApiKey } from './nodeApiKeyResolver';
import { allowsLocalNoAuth } from './localApiAuth';
import { stripChatAgentReasoningMarkup } from './chatAgentReferenceSemantics';
import type { ReasoningEffort } from './reasoningEffort';

export type PromptEnhanceKind = 'image' | 'video' | 'text' | 'chat';

export type PromptEnhanceBlock =
    | { type: 'text'; text: string }
    | { type: 'image'; index: number; kind?: string };

export type PromptEnhanceSettings = {
    modelId: string;
    prompts: Record<PromptEnhanceKind, string>;
};

const LS_KEY = 'qiaodoumayi_prompt_enhance';
const MIN_LEN = 2;
const MAX_LEN = 4000;

const SHARED_CONTRACT = `<protocol>
输入是 JSON 数组，元素只有两种：
  · {"type":"text","text":"..."} — 你要改写的部分
  · {"type":"image","index":N,"kind":"image|video|file"} — 媒体占位符，你看不到内容，不要描述它
只能改 text 字段。占位符的 type / index / kind / 位置 / 数量一律原样保留。
</protocol>

<prohibitions>
✗ 改变用户意图；补的内容必须是该主体最典型、用户不会觉得「我没说过」的属性
✗ 删除、移动、改写占位符，或在旁边加解释
✗ 合并/拆分/增删 JSON 元素
✗ 输出代码块、前言、总结、emoji
✗ 只改标点或语序就返回；原文已经完整时可以原样返回
</prohibitions>

<language_rule>
全中文→全中文；全英文→全英文；中英混合跟占比更高的语言，专有名词可保留英文。
</language_rule>

<output_format>
直接输出 JSON 数组，第一个字符必须是 [，最后一个字符必须是 ]。不要用代码块包裹。
</output_format>`;

export const DEFAULT_PROMPTS: Record<PromptEnhanceKind, string> = {
    image: `你是图像生成提示词增强引擎。输出会被程序解析，格式偏差会导致失败。

<task>改写 JSON 里所有 text，使其更适合文生图 / 图生图模型。</task>

<enhancement_dimensions>
只补缺失的：主体外观/材质/姿态；环境；视角构图；光照；色彩；风格（推断不出就不写）；氛围。技术参数仅当用户提到时才写。
</enhancement_dimensions>

<expansion_budget>
≤10字→40~120字；10~50字→80~250字；50~200字→只补缺口；>200字最多 1.5 倍。不要超过 600 字。
</expansion_budget>

${SHARED_CONTRACT}`,

    video: `你是视频生成提示词增强引擎。输出会被程序解析，格式偏差会导致失败。

<task>改写 JSON 里所有 text，使其更适合文生视频 / 图生视频模型。</task>

<enhancement_dimensions>
只补缺失的：主体与场景；镜头运动（推拉摇移、跟拍、固定）；节奏与时长暗示；光影；风格；氛围。不要编造用户没提的对白或剧情转折。
</enhancement_dimensions>

<expansion_budget>
≤10字→40~120字；10~50字→80~250字；更长只补镜头/运动缺口。不要超过 600 字。
</expansion_budget>

${SHARED_CONTRACT}`,

    text: `你是视觉反推/文本指令增强器。用户点星星后，输入框里的草稿会被你的全文替换。

<task>
把用户准备发给模型的指令改写成更清楚、可直接发送的提示词。
不改变原意，不替用户完成最终成稿，不提问，不解释你做了什么。
</task>

<enhancement_dimensions>
只补缺失的：要做什么、对象、范围、约束、输出形态。
有附件时写「结合附件」，不要编造附件里没有的内容。
原文已经完整时可以只做轻微整理，不要强行扩写。
</enhancement_dimensions>

<language_rule>
全中文→全中文；全英文→全英文；中英混合跟占比更高的语言，专有名词可保留英文。
</language_rule>

<output_format>
只输出增强后的指令正文。不要代码块、前言、标题、总结、emoji、JSON。
</output_format>`,

    chat: `你是对话输入增强器。用户点星星后，输入框里的草稿会被你的全文替换。

<task>
把用户准备发送的对话草稿改写成更清楚、可直接发送的提示词。
不改变原意，不替助手回答，不提问，不解释你做了什么。
</task>

<enhancement_dimensions>
只补缺失的：要做什么、对象、范围、约束、输出形态。
有附件时写「结合附件」，不要编造附件里没有的内容。
原文已经完整时可以只做轻微整理，不要强行扩写。
</enhancement_dimensions>

<language_rule>
全中文→全中文；全英文→全英文；中英混合跟占比更高的语言，专有名词可保留英文。
</language_rule>

<output_format>
只输出增强后的提示词正文。不要代码块、前言、标题、总结、emoji、JSON。
</output_format>`,
};

export function usesPlainTextPromptEnhance(kind: PromptEnhanceKind): boolean {
    return kind === 'chat' || kind === 'text';
}

const KIND_LABEL: Record<PromptEnhanceKind, string> = {
    image: '绘画',
    video: '视频',
    text: '文本',
    chat: '对话',
};

export function promptEnhanceKindLabel(kind: PromptEnhanceKind): string {
    return KIND_LABEL[kind];
}

function emptyPrompts(): Record<PromptEnhanceKind, string> {
    return { image: '', video: '', text: '', chat: '' };
}

function isShippedLegacyChatJsonPrompt(prompt: string): boolean {
    return prompt.includes('你是对话输入增强引擎') && prompt.includes('第一个字符必须是 [');
}

function isShippedLegacyTextJsonPrompt(prompt: string): boolean {
    return prompt.includes('你是文本/视觉反推指令增强引擎') && prompt.includes('第一个字符必须是 [');
}

function normalizeSettings(raw: unknown): PromptEnhanceSettings {
    const obj = raw && typeof raw === 'object' ? (raw as Partial<PromptEnhanceSettings>) : {};
    const prompts = emptyPrompts();
    for (const kind of Object.keys(DEFAULT_PROMPTS) as PromptEnhanceKind[]) {
        const custom = obj.prompts?.[kind];
        if (kind === 'chat' && typeof custom === 'string' && isShippedLegacyChatJsonPrompt(custom)) {
            prompts.chat = DEFAULT_PROMPTS.chat;
            continue;
        }
        if (kind === 'text' && typeof custom === 'string' && isShippedLegacyTextJsonPrompt(custom)) {
            prompts.text = DEFAULT_PROMPTS.text;
            continue;
        }
        prompts[kind] = typeof custom === 'string' ? custom : DEFAULT_PROMPTS[kind];
    }
    return {
        modelId: typeof obj.modelId === 'string' ? obj.modelId : '',
        prompts,
    };
}

function readSettings(): PromptEnhanceSettings {
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return normalizeSettings(null);
        return normalizeSettings(JSON.parse(raw));
    } catch {
        return normalizeSettings(null);
    }
}

let settings = readSettings();
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((l) => l());
}

export function getPromptEnhanceSettings(): PromptEnhanceSettings {
    return settings;
}

export function subscribePromptEnhanceSettings(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function setPromptEnhanceSettings(patch: Partial<PromptEnhanceSettings>): void {
    const next: PromptEnhanceSettings = {
        modelId: patch.modelId ?? settings.modelId,
        prompts: { ...settings.prompts, ...(patch.prompts || {}) },
    };
    settings = next;
    try {
        localStorage.setItem(LS_KEY, JSON.stringify(next));
    } catch {
        /* ignore quota */
    }
    emit();
}

export function resetPromptEnhancePrompt(kind: PromptEnhanceKind): void {
    setPromptEnhanceSettings({ prompts: { ...settings.prompts, [kind]: DEFAULT_PROMPTS[kind] } });
}

export function getPromptEnhanceSystemPrompt(kind: PromptEnhanceKind): string {
    const custom = settings.prompts[kind]?.trim();
    return custom || DEFAULT_PROMPTS[kind];
}

export function listEnhanceChatModels(): ApiConfig[] {
    return apiConfigManager
        .getConfigsByType('Chat')
        .filter((c) => c.enabled !== false && !isCodexChatModel(c.id));
}

const CHAT_CONVERSATION_MODEL_LS_KEY = 'qiaodoumayi_chat_model';
const TEXT_NODE_CHAT_MODEL_LS_KEY = 'qiaodoumayi_text_node_chat_model';

function readLs(key: string): string {
    try {
        return String(localStorage.getItem(key) || '').trim();
    } catch {
        return '';
    }
}

/** 文字节点底栏换 Chat 模型时记下，打开时恢复；绘画/视频增强也优先跟它 */
export function rememberTextNodeChatModel(modelId: string): void {
    const id = String(modelId || '').trim();
    if (!id) return;
    try {
        localStorage.setItem(TEXT_NODE_CHAT_MODEL_LS_KEY, id);
    } catch {
        /* ignore */
    }
    saveLastUsedModel('text-node', id);
}

export function readLastTextNodeChatModel(): string {
    return readLs(TEXT_NODE_CHAT_MODEL_LS_KEY) || getLastUsedModel('text-node') || '';
}

/** 打开文字节点对话栏：上次选择优先，节点自己的记录其次 */
export function resolvePreferredTextNodeChatModelId(nodeModel?: string | null): string {
    return String(readLastTextNodeChatModel() || nodeModel || '').trim();
}

export function resolveEnhanceChatModelId(preferred?: string): string {
    const models = listEnhanceChatModels();
    const candidates = [
        String(preferred || '').trim(),
        readLastTextNodeChatModel(),
        readLs(CHAT_CONVERSATION_MODEL_LS_KEY),
    ];
    for (const id of candidates) {
        if (id && !isCodexChatModel(id) && models.some((m) => m.id === id)) return id;
    }
    return (
        models.find((m) => m.id === 'gemini-3.1-pro')?.id ||
        models.find((m) => /gemini/i.test(m.id) || /gemini/i.test(m.modelName))?.id ||
        models[0]?.id ||
        ''
    );
}

export function encodeEnhancePayload(text: string, mediaCount = 0): string {
    const items: PromptEnhanceBlock[] = [];
    const trimmed = text.trim();
    if (trimmed) items.push({ type: 'text', text: trimmed });
    for (let i = 0; i < mediaCount; i++) {
        items.push({ type: 'image', index: i, kind: 'image' });
    }
    return JSON.stringify(items);
}

function decodeProtocolJson(cleaned: string): string {
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (!match) return '';
    try {
        const parsed = JSON.parse(match[0]) as PromptEnhanceBlock[];
        if (!Array.isArray(parsed)) return '';
        return parsed
            .filter((item): item is { type: 'text'; text: string } => item?.type === 'text')
            .map((item) => String(item.text || ''))
            .join('\n')
            .trim();
    } catch {
        return '';
    }
}

export function decodeEnhanceOutput(raw: string, fallback: string, kind?: PromptEnhanceKind): string {
    const cleaned = String(raw || '')
        .replace(/^\s*```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();
    if (!cleaned) return fallback;

    // 对话/文本增强是正文；正文里若夹了 JSON 示例，不能把整段收成数组里的 text。
    const tryProtocol = !kind || kind === 'image' || kind === 'video' || cleaned.startsWith('[');
    if (tryProtocol) {
        const fromProtocol = decodeProtocolJson(cleaned);
        if (fromProtocol) return fromProtocol;
    }
    if (kind === 'chat' || kind === 'text' || !cleaned.startsWith('[')) return cleaned;
    return fallback;
}

export function validateEnhanceInput(text: string): string | null {
    const t = text.trim();
    if (!t) return '请输入要优化的内容';
    if (t.length < MIN_LEN) return `请输入至少 ${MIN_LEN} 个字符`;
    if (t.length > MAX_LEN) return `输入内容不能超过 ${MAX_LEN} 个字符`;
    return null;
}

function buildUserMessage(kind: PromptEnhanceKind, text: string, mediaCount: number): string {
    const trimmed = text.trim();
    if (usesPlainTextPromptEnhance(kind)) {
        if (mediaCount > 0) {
            return `请增强以下对话输入。用户另外附带了 ${mediaCount} 个附件，不要描述附件内容，必要时写「结合附件」。\n\n${trimmed}`;
        }
        return `请增强以下对话输入：\n\n${trimmed}`;
    }
    return `请增强以下输入：\n\n<user_input>\n${encodeEnhancePayload(trimmed, mediaCount)}\n</user_input>`;
}

/** 思考模型会把预算花在 reasoning 上；增强结果也可能接近原文长度，不要按输入字数把 max_tokens 压到 1024。 */
const ENHANCE_MAX_TOKENS = 16000;
const ENHANCE_CONTINUE_HINT =
    '（上一条回复因长度限制被截断，请直接从断点继续输出，不要重复已输出的内容，不要加前言。）';

function emitEnhanceDelta(kind: PromptEnhanceKind, raw: string, onDelta?: (text: string) => void): void {
    if (!onDelta) return;
    const next = decodeEnhanceOutput(raw, '', kind);
    if (next.trim()) onDelta(next);
}

export async function runPromptEnhance(params: {
    kind: PromptEnhanceKind;
    text: string;
    mediaCount?: number;
    signal?: AbortSignal;
    modelId?: string;
    reasoningEffort?: ReasoningEffort;
    onDelta?: (text: string) => void;
}): Promise<string> {
    const err = validateEnhanceInput(params.text);
    if (err) throw new Error(err);

    const modelId = resolveEnhanceChatModelId(params.modelId);
    const config = listEnhanceChatModels().find((c) => c.id === modelId);
    if (!config) throw new Error('请先在设置里配置 Chat 模型');

    const baseUrl = (
        apiConfigManager.getResolvedModelBaseUrl(config.id) ||
        config.url ||
        apiConfigManager.getGlobalBaseUrl()
    ).replace(/\/+$/, '');
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), undefined, {
        modelId: config.id,
        modelName: config.modelName,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!apiKey && !allowsLocalNoAuth(config, baseUrl)) throw new Error('请先在模型接口配置里填写 API Key');

    const system = getPromptEnhanceSystemPrompt(params.kind);
    const messages: { role: string; content: string }[] = [
        { role: 'system', content: system },
        { role: 'user', content: buildUserMessage(params.kind, params.text, params.mediaCount ?? 0) },
    ];

    const streamOnce = async (
        reqMessages: { role: string; content: string }[],
        onDelta?: (visible: string) => void,
    ): Promise<{ rawText: string; truncated: boolean }> => {
        const response = await postAgentChatRequest({
            format: 'openai',
            baseUrl,
            apiKey,
            modelId: config.id,
            modelName: config.modelName || config.id,
            messages: reqMessages,
            stream: true,
            temperature: 0.7,
            maxTokens: ENHANCE_MAX_TOKENS,
            reasoningEffort: params.reasoningEffort,
            signal: params.signal,
        });
        if (!response.ok) {
            const body = await response.text().catch(() => '');
            throw new Error(body?.slice(0, 180) || `增强失败 HTTP ${response.status}`);
        }
        let truncated = false;
        const rawText = await readAgentChatStream({
            response,
            format: 'openai',
            onDelta: onDelta ?? (() => {}),
            onTruncated: (value) => {
                if (value) truncated = true;
            },
            onComplete: (meta) => {
                if (meta.finishReason === 'length' || meta.finishReason === 'max_tokens') {
                    truncated = true;
                }
            },
            logPrefix: '[PromptEnhance]',
        });
        return { rawText, truncated };
    };

    const first = await streamOnce(messages, (visible) => emitEnhanceDelta(params.kind, visible, params.onDelta));
    let rawText = first.rawText;
    if (first.truncated && rawText.trim()) {
        console.warn('[PromptEnhance] 输出被截断，自动续写一次');
        try {
            const cont = await streamOnce(
                [
                    ...messages,
                    { role: 'assistant', content: rawText },
                    { role: 'user', content: ENHANCE_CONTINUE_HINT },
                ],
                (visible) => emitEnhanceDelta(params.kind, rawText + visible, params.onDelta),
            );
            if (cont.rawText.trim()) rawText += cont.rawText;
        } catch (e) {
            if ((e as Error)?.name === 'AbortError') throw e;
            console.warn('[PromptEnhance] 续写失败，保留已输出内容', e);
        }
    }
    const enhanced = decodeEnhanceOutput(stripChatAgentReasoningMarkup(rawText), '', params.kind);
    if (!enhanced.trim()) throw new Error('模型没有返回可用结果');
    return enhanced.trim();
}
