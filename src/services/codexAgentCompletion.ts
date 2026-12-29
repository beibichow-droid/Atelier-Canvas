import { CODEX_CHAT_PREFIX, invokeCodexChat, loadCodexChatCatalog, type CodexChatUsage } from '../utils/codexChat';
import { fileInput, videoInputs } from './codexChat.service';
import type { ReasoningEffort } from '../utils/reasoningEffort';
import type { AgentToolStreamDelta } from '../utils/chatCompletionStream';
import { CodexStudioSession, type StudioCodexContext } from './codexStudioSession';

type Tool = { type?: string; function: { name: string; description?: string; parameters?: unknown } };
type Message = { role: string; content?: unknown; tool_calls?: unknown; tool_call_id?: string };
type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };

/** One model step; the existing mode loop executes tool calls with its own permission checks. */
export async function completeCodexAgentTurn(args: {
    modelName: string; messages: Message[]; tools: Tool[]; signal?: AbortSignal;
    reasoningEffort?: ReasoningEffort; webSearchEnabled?: boolean; toolChoice?: unknown;
    onStreamDelta?: (delta: AgentToolStreamDelta) => void;
    studioContext?: StudioCodexContext;
}): Promise<{ message: { role: string; content: string; reasoning_content: string; tool_calls: ToolCall[]; codexUsage?: CodexChatUsage } }> {
    if (args.studioContext?.session?.continuing) {
        return await args.studioContext.session.next({}, args.messages, [], args.onStreamDelta) as Awaited<ReturnType<typeof completeCodexAgentTurn>>;
    }
    const model = args.modelName.slice(CODEX_CHAT_PREFIX.length);
    const catalog = await loadCodexChatCatalog();
    const selected = catalog.models.find((item) => item.model === model);
    if (!selected) throw new Error('当前 Codex 账号不提供所选模型，请检测 Chat 连接');
    const input: Awaited<ReturnType<typeof fileInput>>[] = [];
    const mediaInputs = async (part: { type?: string; image_url?: { url: string }; video_url?: { url: string } }, index: number) => {
        const url = part.video_url?.url || part.image_url?.url || '';
        const video = part.type === 'video_url' || /^(?:data:video\/|.*\.(?:mp4|mov|webm|m4v)(?:[?#]|$))/i.test(url);
        if (selected.inputModalities && !selected.inputModalities.includes('image')) throw new Error('所选 Codex 模型不支持图片或视频画面分析，请切换模型');
        return video
            ? videoInputs({ name: 'Agent 参考视频', type: 'video/mp4', isVideo: true, url }, index, args.signal)
            : [await fileInput({ name: 'Agent 参考图', type: 'image/png', isImage: true, preview: url }, index)];
    };
    const instructions: string[] = [];
    const resumedInput = args.studioContext?.threadId ? [...args.messages].reverse().find(message => message.role === 'user') : undefined;
    for (const message of args.messages) {
        args.signal?.throwIfAborted();
        if (message.role === 'system' || message.role === 'developer') {
            instructions.push(String(message.content || ''));
            continue;
        }
        if (resumedInput && message !== resumedInput) continue;
        input.push({ type: 'text', text: `【${message.role}${message.tool_call_id ? ` tool_call_id=${message.tool_call_id}` : ''}】` });
        if (Array.isArray(message.content)) {
            for (const part of message.content) {
                if (part.type === 'image_url' || part.type === 'video_url') input.push(...await mediaInputs(part, input.length));
                else if (part.text) input.push({ type: 'text', text: part.text });
            }
        } else if (message.content) input.push({ type: 'text', text: typeof message.content === 'string' ? message.content : JSON.stringify(message.content) });
        if (message.tool_calls) input.push({ type: 'text', text: `【历史工具调用】${JSON.stringify(message.tool_calls)}` });
    }
    if (args.toolChoice === 'required') instructions.push('本轮必须调用当前提供的工具来继续任务。');
    if (args.studioContext) {
        const currentInput = args.studioContext.threadId ? input.slice(1) : [];
        args.studioContext.session ??= new CodexStudioSession(args.studioContext, args.signal);
        return await args.studioContext.session.next({ model, effort: args.reasoningEffort || selected.defaultReasoningEffort,
            instructions: instructions.join('\n\n'), input, webSearch: args.webSearchEnabled,
            tools: args.tools.map(({ function: tool }) => ({ type: 'function', name: tool.name, description: tool.description || '', inputSchema: tool.parameters || { type: 'object', properties: {} } })),
        }, args.messages, currentInput, args.onStreamDelta) as Awaited<ReturnType<typeof completeCodexAgentTurn>>;
    }
    const parts = new Map<string, string>();
    let reasoning = '';
    let emittedReasoningLength = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = (content = [...parts.values()].join('\n\n'), toolCallCount = 0) => {
        timer = undefined;
        if (args.signal?.aborted) return;
        const delta = reasoning.slice(emittedReasoningLength);
        emittedReasoningLength = reasoning.length;
        args.onStreamDelta?.({ content, reasoning: delta, reasoningMode: 'delta', toolCallCount });
    };
    try {
        const result = await invokeCodexChat<{ text: string; reasoning: string; toolCalls?: ToolCall[]; usage?: CodexChatUsage }>({
            action: 'agent', model, effort: args.reasoningEffort || selected.defaultReasoningEffort,
            instructions: instructions.join('\n\n'), input, webSearch: args.webSearchEnabled,
            tools: args.toolChoice === 'none' ? [] : args.tools.map(({ function: tool }) => ({
                type: 'function', name: tool.name, description: tool.description || '', inputSchema: tool.parameters || { type: 'object', properties: {} },
            })),
        }, (event) => {
            if (event.type === 'text') parts.set(event.itemId!, (parts.get(event.itemId!) || '') + event.delta);
            if (event.type === 'message') parts.set(event.itemId!, event.text || '');
            if (event.type === 'reasoning') reasoning += event.delta;
            if (['text', 'message', 'reasoning'].includes(event.type) && !timer) timer = setTimeout(flush, 80);
        }, args.signal);
        const toolCalls = result.toolCalls || [];
        clearTimeout(timer);
        reasoning = result.reasoning || reasoning;
        flush(result.text, toolCalls.length);
        if (toolCalls.length) args.onStreamDelta?.({ content: result.text, reasoning: '', toolCallCount: toolCalls.length, toolCalls });
        return { message: { role: 'assistant', content: result.text, reasoning_content: reasoning, tool_calls: toolCalls, codexUsage: result.usage } };
    } finally { clearTimeout(timer); }
}
