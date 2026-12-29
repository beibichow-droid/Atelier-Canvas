import { invokeCodexChat, type CodexChatEvent, type CodexChatUsage, type CodexToolResult } from '../utils/codexChat';
import type { LocalSkillPermissionMode } from '../utils/localSkillPermission';
import type { AgentToolStreamDelta } from '../utils/chatCompletionStream';

type Message = { role: string; content?: unknown; tool_call_id?: string };
type Reply = { message: Record<string, unknown> };
export type StudioCodexContext = {
    rootPath: string;
    permission: LocalSkillPermissionMode;
    threadId?: string;
    onThread: (threadId: string) => Promise<void>;
    session?: CodexStudioSession;
};

// Adapt the existing client executor to one live native turn. A step ends at a
// tool request, but its native process stays alive until we return the real result.
export class CodexStudioSession {
    private controller = new AbortController();
    private run?: Promise<void>;
    private pendingTool?: CodexChatEvent;
    private toolQueue: CodexChatEvent[] = [];
    private terminalError?: unknown;
    private waiter?: { resolve: (reply: Reply) => void; reject: (error: unknown) => void };
    private parts = new Map<string, string>();
    private onDelta?: (delta: AgentToolStreamDelta) => void;
    private usage?: CodexChatUsage;
    private streamTimer?: ReturnType<typeof setTimeout>;
    private reasoning = '';
    private reasoningItems = new Map<string, string>();
    private unlink?: () => void;

    constructor(private context: StudioCodexContext, signal?: AbortSignal) {
        const abort = () => {
            this.controller.abort();
            this.waiter?.reject(new DOMException('已停止', 'AbortError'));
            this.waiter = undefined;
        };
        signal?.addEventListener('abort', abort, { once: true });
        this.unlink = () => signal?.removeEventListener('abort', abort);
        if (signal?.aborted) abort();
    }

    get continuing() { return Boolean(this.pendingTool || this.terminalError); }

    private flush() {
        clearTimeout(this.streamTimer);
        this.streamTimer = undefined;
        if (this.controller.signal.aborted) return;
        this.onDelta?.({ content: [...this.parts.values()].join('\n\n'), reasoning: this.reasoning, toolCallCount: 0 });
    }

    async next(request: Record<string, unknown>, messages: Message[], currentInput: unknown[], onDelta?: (delta: AgentToolStreamDelta) => void): Promise<Reply> {
        if (this.terminalError) throw this.terminalError;
        this.controller.signal.throwIfAborted();
        this.onDelta = onDelta;
        const waiting = new Promise<Reply>((resolve, reject) => { this.waiter = { resolve, reject }; });
        this.parts.clear();
        this.reasoning = '';
        this.reasoningItems.clear();
        if (this.pendingTool) {
            const event = this.pendingTool;
            this.pendingTool = undefined;
            const resultMessage = [...messages].reverse().find(message => message.role === 'tool' && message.tool_call_id === event.callId);
            const index = resultMessage ? messages.indexOf(resultMessage) : -1;
            const result = messages[index];
            if (!result || !event.respond) {
                this.waiter?.reject(new Error('工具结果缺失；已停止，避免重复执行'));
                this.controller.abort();
            } else {
                const text = typeof result.content === 'string' ? result.content : JSON.stringify(result.content);
                const contentItems: CodexToolResult['contentItems'] = [{ type: 'inputText', text }];
                // view_image supplies image parts after the textual result in the client log.
                for (const message of messages.slice(index + 1)) if (message.role === 'user' && Array.isArray(message.content)) {
                    for (const part of message.content) {
                        if (part.type === 'image_url') contentItems.push({ type: 'inputImage', imageUrl: part.image_url.url });
                    }
                }
                void event.respond({ success: !/^\s*\{\s*"ok"\s*:\s*false/.test(text), contentItems }).then(() => this.deliverTool()).catch(error => this.fail(error));
            }
        } else {
            let events = Promise.resolve();
            this.run = invokeCodexChat<{ text: string; usage?: CodexChatUsage }>({
                ...request, action: 'studio-agent', cwd: this.context.rootPath, permission: this.context.permission,
                threadId: this.context.threadId,
                input: this.context.threadId ? currentInput : request.input,
            }, event => {
                events = events.then(async () => {
                    if (this.controller.signal.aborted) return;
                    if (event.type === 'thread' && event.threadId) {
                        this.context.threadId = event.threadId;
                        await this.context.onThread(event.threadId);
                    }
                    if (event.type === 'usage') this.usage = event.usage;
                    if (event.type === 'text') this.parts.set(event.itemId!, (this.parts.get(event.itemId!) || '') + event.delta);
                    if (event.type === 'message') this.parts.set(event.itemId!, event.text || '');
                    if (event.type === 'reasoning') {
                        if (event.reasoningMode === 'snapshot') {
                            this.reasoningItems.set(event.itemId || 'reasoning', event.delta || '');
                            this.reasoning = [...this.reasoningItems.values()].filter(Boolean).join('\n\n');
                        } else this.reasoning += event.delta || '';
                    }
                    if (['text', 'message', 'reasoning'].includes(event.type)) this.streamTimer ??= setTimeout(() => this.flush(), 60);
                    if (event.type === 'toolRequest') {
                        this.toolQueue.push(event);
                        this.deliverTool();
                    }
                }).catch(error => {
                    this.fail(error);
                });
            }, this.controller.signal).then(async result => {
                await events;
                this.flush();
                this.run = undefined;
                this.waiter?.resolve({ message: { role: 'assistant', content: [...this.parts.values()].join('\n\n') || result.text, reasoning_content: this.reasoning, tool_calls: [], codexUsage: result.usage } });
                this.waiter = undefined;
            }).catch(error => {
                this.run = undefined;
                this.fail(error);
            });
        }
        return waiting;
    }

    private fail(error: unknown) {
        this.terminalError = error;
        this.waiter?.reject(error);
        this.waiter = undefined;
        this.controller.abort();
    }

    private deliverTool() {
        if (!this.waiter || this.pendingTool || !this.toolQueue.length) return;
        const event = this.toolQueue.shift()!;
        this.flush();
        this.pendingTool = event;
        const content = [...this.parts.values()].join('\n\n');
        const calls = [{ id: event.callId!, type: 'function', function: { name: event.tool!, arguments: JSON.stringify(event.arguments || {}) } }];
        this.onDelta?.({ content, reasoning: '', toolCallCount: 1, toolCalls: calls });
        this.waiter.resolve({ message: { role: 'assistant', content, reasoning_content: this.reasoning, tool_calls: calls, codexUsage: this.usage } });
        this.waiter = undefined;
    }

    async close() {
        clearTimeout(this.streamTimer);
        this.unlink?.();
        this.controller.abort();
        this.waiter?.reject(new DOMException('已停止', 'AbortError'));
        this.waiter = undefined;
        await this.run;
    }
}
