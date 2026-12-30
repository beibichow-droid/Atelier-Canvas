import { SKILL_CREATOR_SYSTEM_PROMPT } from '../config/skillCreatorPrompt';
import { isCodexChatModel, type CodexChatUsage } from '../utils/codexChat';
import { isAntigravityModel } from '../config/antigravityModels';
import { completeAntigravityHarnessTurn } from './antigravityChat';
import { completeCodexAgentTurn } from './codexAgentCompletion';
import { fetchNativeChatOrCompatible, type NativeChatConfig } from '../features/apiAccess/nativeChatTransport';
import { isGoogleOfficialUrl } from '../config/googleOfficialModels';
import { applyReasoningEffortToChatCompletionsBody, type ReasoningEffort } from '../utils/reasoningEffort';
import { stripUnsupportedChatToolSchema, buildResponsesBody, convertAgentMessagesToResponsesInput, convertChatToolsToResponsesTools } from '../utils/webSearchChat';
import { resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatResponsesUrl } from '../utils/deepseekOfficial';
import { isOpenAiOfficialUrl } from '../config/openAiOfficialModels';
import { consumeOpenAiAgentToolCompletionStream } from '../utils/chatCompletionStream';
import { isOpenRouterUrl } from '../config/openRouterModels';
import { mergeOpenRouterReplyInfo, type OpenRouterReplyInfo } from '../utils/openRouterResponse';
import {
    formatExistingSkillsCatalog,
    normalizeSkillCreatorQuestions,
    parseSkillMarkdownFallback,
    parseWriteSkillArgs,
    type ChatSkillArtifact,
    type SkillCreatorQuestion,
} from '../utils/skillCreator';

type ApiMessage =
    | { role: 'system'; content: string }
    | { role: 'user'; content: string }
    | { role: 'assistant'; content: string | null; reasoning_details?: Record<string, unknown>[]; tool_calls?: OpenAiToolCall[] }
    | { role: 'tool'; tool_call_id: string; content: string };

type OpenAiToolCall = {
    id: string;
    type?: string;
    function: { name: string; arguments: string };
};

export type SkillCreatorAskRequest = {
    questions: SkillCreatorQuestion[];
    preface?: string;
};

export type SkillCreatorAgentResult = {
    content: string;
    questions?: SkillCreatorQuestion[];
    artifact?: ChatSkillArtifact;
};

const TOOLS = [
    {
        type: 'function',
        function: {
            name: 'ask_user',
            description: '一次性问清 3～5 个会改变产出物形态的决策，然后停止等用户作答。发现已有高度相似 Skill 时，第一题必须是「更新已有 / 新建」。',
            parameters: {
                type: 'object',
                properties: {
                    questions: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                mode: { type: 'string', enum: ['single', 'multiple'] },
                                question: { type: 'string' },
                                options: {
                                    type: 'array',
                                    items: {
                                        type: 'object',
                                        properties: {
                                            type: { type: 'string', enum: ['text', 'input'] },
                                            content: { type: 'string' },
                                        },
                                        required: ['type', 'content'],
                                    },
                                },
                            },
                            required: ['question', 'options'],
                        },
                    },
                },
                required: ['questions'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'write_skill',
            description: '产出可在本画布执行的 SKILL.md。用户作答或跳过后必须调用，不要再确认。',
            parameters: {
                type: 'object',
                properties: {
                    name: { type: 'string' },
                    description: { type: 'string' },
                    content: { type: 'string' },
                },
                required: ['name', 'description', 'content'],
            },
        },
    },
];

function parseArgs(raw: string | undefined): Record<string, unknown> {
    try {
        const parsed = JSON.parse(String(raw || '{}'));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

async function completeOnce(params: {
    baseUrl: string;
    apiKey: string;
    modelName: string;
    nativeChat?: NativeChatConfig;
    messages: ApiMessage[];
    signal?: AbortSignal;
    reasoningEffort?: ReasoningEffort;
    webSearchEnabled?: boolean;
    onOpenRouterInfo?: (info: OpenRouterReplyInfo) => void;
    onStreamDelta?: Parameters<typeof completeCodexAgentTurn>[0]['onStreamDelta'];
}): Promise<{ content: string; toolCalls: OpenAiToolCall[]; codexUsage?: CodexChatUsage; reasoning?: string; reasoningDetails?: Record<string, unknown>[] }> {
    if (isAntigravityModel(params.modelName)) {
        const { message } = await completeAntigravityHarnessTurn({ ...params, tools: stripUnsupportedChatToolSchema(TOOLS) });
        return { content: message.content, toolCalls: message.tool_calls };
    }
    if (isCodexChatModel(params.modelName)) {
        const { message } = await completeCodexAgentTurn({
            ...params,
            tools: stripUnsupportedChatToolSchema(TOOLS),
        });
        return { content: message.content, toolCalls: message.tool_calls, codexUsage: message.codexUsage, reasoning: message.reasoning_content };
    }
    const effectiveNativeChat = params.nativeChat ?? (isGoogleOfficialUrl(params.baseUrl) ? { protocol: 'gemini' as const } : undefined);
    const officialOpenAi = !effectiveNativeChat && isOpenAiOfficialUrl(params.baseUrl);
    const body = officialOpenAi ? buildResponsesBody({
        modelName: params.modelName, baseUrl: params.baseUrl, input: convertAgentMessagesToResponsesInput(params.messages),
        tools: [...convertChatToolsToResponsesTools(TOOLS), ...(params.webSearchEnabled ? [{ type: 'web_search' }] : [])],
        toolChoice: 'auto', reasoningEffort: params.reasoningEffort,
    }) : applyReasoningEffortToChatCompletionsBody(
        {
            model: params.modelName,
            messages: params.messages,
            tools: stripUnsupportedChatToolSchema(TOOLS),
            tool_choice: 'auto',
            stream: false,
            temperature: 0.4,
        },
        params.reasoningEffort,
        { baseUrl: params.baseUrl, webSearchEnabled: params.webSearchEnabled },
    );
    const response = await fetchNativeChatOrCompatible(officialOpenAi ? resolveOpenAiCompatResponsesUrl(params.baseUrl) : resolveOpenAiCompatChatCompletionsUrl(params.baseUrl), {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${params.apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: params.signal,
    }, effectiveNativeChat);
    if (!response.ok) {
        throw new Error((await response.text()) || `API 错误: ${response.status}`);
    }
    const data = officialOpenAi ? { choices: [{ message: (await consumeOpenAiAgentToolCompletionStream(response)).message }] } : await response.json();
    if (isOpenRouterUrl(params.baseUrl)) {
        const info = mergeOpenRouterReplyInfo(undefined, data);
        if (info) params.onOpenRouterInfo?.(info);
    }
    const message = data?.choices?.[0]?.message || {};
    const content = typeof message.content === 'string' ? message.content : '';
    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    return { content, toolCalls, ...(isOpenRouterUrl(params.baseUrl) && Array.isArray(message.reasoning_details) ? { reasoningDetails: message.reasoning_details } : {}) };
}

export async function runSkillCreatorAgentLoop(params: {
    baseUrl: string;
    apiKey: string;
    modelName: string;
    nativeChat?: NativeChatConfig;
    userText: string;
    transcript?: string;
    existingSkills?: Array<{ name: string; description?: string }>;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    signal?: AbortSignal;
    reasoningEffort?: ReasoningEffort;
    webSearchEnabled?: boolean;
    onStatus?: (detail: string) => void;
    onCodexUsage?: (usage: CodexChatUsage) => void;
    onOpenRouterInfo?: (info: OpenRouterReplyInfo) => void;
    onReasoning?: (reasoning: string) => void;
    onTextDraft?: (text: string) => void;
}): Promise<SkillCreatorAgentResult> {
    const messages: ApiMessage[] = [
        { role: 'system', content: SKILL_CREATOR_SYSTEM_PROMPT },
    ];
    for (const item of params.history || []) {
        if (!item.content.trim()) continue;
        messages.push({ role: item.role, content: item.content });
    }
    const catalog = formatExistingSkillsCatalog(params.existingSkills || []);
    const userBits = [
        params.transcript ? `【当前对话摘要】\n${params.transcript}` : '',
        catalog,
        params.userText.trim(),
    ].filter(Boolean);
    messages.push({ role: 'user', content: userBits.join('\n\n') });

    params.onStatus?.(catalog ? '正在对照已有 Skill…' : '正在整理对话…');
    for (let round = 0; round < 4; round += 1) {
        if (params.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        let streamedReasoning = '';
        const { content, toolCalls, codexUsage, reasoning, reasoningDetails } = await completeOnce({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey,
            modelName: params.modelName,
            nativeChat: params.nativeChat,
            messages,
            signal: params.signal,
            reasoningEffort: params.reasoningEffort,
            webSearchEnabled: params.webSearchEnabled,
            onOpenRouterInfo: params.onOpenRouterInfo,
            onStreamDelta: ({ content, reasoning }) => {
                if (content) params.onTextDraft?.(content);
                if (reasoning) {
                    streamedReasoning += reasoning;
                    params.onReasoning?.(streamedReasoning);
                }
            },
        });

        if (codexUsage) params.onCodexUsage?.(codexUsage);
        if (reasoning) params.onReasoning?.(reasoning);
        const askCall = toolCalls.find((call) => call.function?.name === 'ask_user');
        if (askCall) {
            const questions = normalizeSkillCreatorQuestions(parseArgs(askCall.function.arguments).questions);
            if (questions.length > 0) {
                return { content: content.trim() || '请选择下面的方向，选完后我会写成可执行 Skill。', questions };
            }
        }

        const writeCall = toolCalls.find((call) => call.function?.name === 'write_skill');
        if (writeCall) {
            params.onStatus?.('正在写入 Skill…');
            const artifact = parseWriteSkillArgs(parseArgs(writeCall.function.arguments));
            if (artifact) return { content: content.trim() || `已生成 Skill「${artifact.name}」`, artifact };
        }

        if (toolCalls.length === 0) {
            const artifact = parseSkillMarkdownFallback(content);
            if (artifact) return { content: `已生成 Skill「${artifact.name}」`, artifact };
            if (content.trim()) return { content: content.trim() };
        }

        messages.push({
            role: 'assistant',
            content: content || null,
            tool_calls: toolCalls,
            ...(reasoningDetails ? { reasoning_details: reasoningDetails } : {}),
        });
        for (const call of toolCalls) {
            messages.push({
                role: 'tool',
                tool_call_id: call.id,
                content: call.function?.name === 'ask_user'
                    ? '缺少有效题目，请重新 ask_user 或直接 write_skill'
                    : '参数不完整，请再调用 write_skill 并带上 name/description/content',
            });
        }
        params.onStatus?.('继续生成 Skill…');
    }
    throw new Error('未能生成 Skill，请再试一次');
}
