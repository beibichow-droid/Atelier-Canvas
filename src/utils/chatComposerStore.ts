/**
 * Chat Composer 模块级 store（输入 / 附件 / 引用消息）。
 *
 * 目的：Chat 输入框每次按键、挂附件、点引用若走 App 根 useState（chatInput / chatFiles /
 * chatQuotedMessage），会让整棵 App / 画布树随交互重渲染一次（App.tsx 是 13000+ 行的
 * 巨型组件，画布节点 map 与 memo 比较器会全量重跑）。这里把 Composer 状态下沉到独立
 * store，仅由 ChatPanel 订阅；App 根不再持有这些状态，不随聊天交互重渲染。
 * 与 chatPanelOpenStore / chatStreamingStore 同一套路（useSyncExternalStore）。
 */
import { useSyncExternalStore } from 'react';
import type { ChatMessageQuote } from '../types';

// —— 输入 ——
let input = '';
const inputListeners = new Set<() => void>();

function emitInput(): void {
    inputListeners.forEach((l) => l());
}

export function getChatComposerInput(): string {
    return input;
}

export function setChatComposerInput(next: string): void {
    const value = typeof next === 'string' ? next : '';
    if (value === input) return;
    input = value;
    emitInput();
}

export function clearChatComposerInput(): void {
    setChatComposerInput('');
}

export function subscribeChatComposerInput(listener: () => void): () => void {
    inputListeners.add(listener);
    return () => {
        inputListeners.delete(listener);
    };
}

/** 仅 ChatPanel 等轻量子树订阅；勿在 App 根调用（否则退化为整树重渲染） */
export function useChatComposerInput(): string {
    return useSyncExternalStore(
        subscribeChatComposerInput,
        getChatComposerInput,
        getChatComposerInput,
    );
}

// —— 附件 ——
let files: File[] = [];
const filesListeners = new Set<() => void>();

function emitFiles(): void {
    filesListeners.forEach((l) => l());
}

export function getChatComposerFiles(): File[] {
    return files;
}

export function setChatComposerFiles(next: File[] | ((prev: File[]) => File[])): void {
    const value = typeof next === 'function' ? next(files) : next;
    if (value === files) return;
    files = value;
    emitFiles();
}

export function subscribeChatComposerFiles(listener: () => void): () => void {
    filesListeners.add(listener);
    return () => {
        filesListeners.delete(listener);
    };
}

/** 仅 ChatPanel 等轻量子树订阅；勿在 App 根调用 */
export function useChatComposerFiles(): File[] {
    return useSyncExternalStore(
        subscribeChatComposerFiles,
        getChatComposerFiles,
        getChatComposerFiles,
    );
}

// —— 引用消息 ——
let quotedMessage: ChatMessageQuote | null = null;
let composerScope = 'legacy';
const drafts = new Map<string, { input: string; files: File[]; quote: ChatMessageQuote | null }>();
export function hasChatComposerDrafts(): boolean {
    return !!(input.trim() || files.length || quotedMessage) || [...drafts].some(([scope, draft]) =>
        scope !== composerScope && !!(draft.input.trim() || draft.files.length || draft.quote));
}
/** Keep drafts and attachments with the conversation that owns them. */
export function activateChatComposerScope(scope: string): void {
    if (scope === composerScope) return;
    drafts.set(composerScope, { input, files, quote: quotedMessage });
    composerScope = scope;
    const saved = drafts.get(scope);
    setChatComposerInput(saved?.input || '');
    setChatComposerFiles(saved?.files || []);
    setChatComposerQuote(saved?.quote || null);
}
const quoteListeners = new Set<() => void>();

function emitQuote(): void {
    quoteListeners.forEach((l) => l());
}

export function getChatComposerQuote(): ChatMessageQuote | null {
    return quotedMessage;
}

export function setChatComposerQuote(
    next: ChatMessageQuote | null | ((prev: ChatMessageQuote | null) => ChatMessageQuote | null),
): void {
    const value = typeof next === 'function' ? next(quotedMessage) : next;
    if (value === quotedMessage) return;
    quotedMessage = value;
    emitQuote();
}

export function subscribeChatComposerQuote(listener: () => void): () => void {
    quoteListeners.add(listener);
    return () => {
        quoteListeners.delete(listener);
    };
}

/** 仅 ChatPanel 等轻量子树订阅；勿在 App 根调用 */
export function useChatComposerQuote(): ChatMessageQuote | null {
    return useSyncExternalStore(
        subscribeChatComposerQuote,
        getChatComposerQuote,
        getChatComposerQuote,
    );
}
