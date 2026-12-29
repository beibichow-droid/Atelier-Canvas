import { invoke } from '@tauri-apps/api/core';
import { recordCreatorUsage } from './creatorStatsStore';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useState } from 'react';
import type { ApiConfig } from '../config/api.types';
import type { ChatMessage } from '../types';
import { isTauriEnvironment } from './tauriProxy';
import type { ReasoningEffort, ReasoningEffortOption } from './reasoningEffort';

export const CODEX_CHAT_PREFIX = 'codex-chat:';
export const isCodexChatModel = (id?: string) => Boolean(id?.startsWith(CODEX_CHAT_PREFIX));
export const CODEX_CHAT_MODELS = [
    ['gpt-6.3-astra', 'GPT-6.3 Astra'],
    ['gpt-6.2-sol', 'GPT-6.2 Sol'],
    ['gpt-6.2-astra', 'GPT-6.2 Astra'],
    ['gpt-6.1-terra', 'GPT-6.1 Terra'],
    ['gpt-6.1-sol', 'GPT-6.1 Sol'],
    ['gpt-6-astra', 'GPT-6 Astra'],
    ['gpt-6-sol', 'GPT-6 Sol'],
    ['gpt-6-luna', 'GPT-6 Luna'],
    ['gpt-5.6-luna', 'GPT-5.6 Luna'],
].map(([modelName, label]): ApiConfig => ({ id: CODEX_CHAT_PREFIX + modelName, modelName, provider: `Codex · ${label}`, type: 'Chat', key: '', url: '' }));

export const withCodexChatModels = <T extends { id: string }>(models: T[]) => [
    ...CODEX_CHAT_MODELS, ...models.filter((model) => !isCodexChatModel(model.id)),
];

export type CodexChatModel = {
    model: string;
    supportedReasoningEfforts: { reasoningEffort: ReasoningEffort }[];
    defaultReasoningEffort: ReasoningEffort;
    inputModalities?: string[];
};
export type CodexChatUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number; reasoningOutputTokens?: number; cacheWriteTokens?: number; cacheReported?: boolean };
export type CodexChatCheckpoint = { threadId: string; turnId: string; historyHash: string };
export type CodexChatEvent = {
    type: string; threadId?: string; itemId?: string; delta?: string; text?: string;
    reasoningMode?: 'delta' | 'snapshot';
    usage?: CodexChatUsage;
    callId?: string; tool?: string; arguments?: Record<string, unknown>;
    respond?: (result: CodexToolResult) => Promise<void>;
};
export type CodexToolResult = { success: boolean; contentItems: Array<{ type: 'inputText'; text: string } | { type: 'inputImage'; imageUrl: string }> };
type Catalog = { models: CodexChatModel[]; connected: boolean; authMode: string | null };
let catalog: Catalog | null = null;
let catalogRequest: Promise<Catalog> | null = null;
type CatalogState = { catalog: Catalog | null; error: string; loading: boolean };
const catalogListeners = new Set<(state: CatalogState) => void>();
const publishCatalog = (state: CatalogState) => catalogListeners.forEach((listener) => listener(state));

export async function invokeCodexChat<T>(request: object, onEvent?: (event: CodexChatEvent) => void, signal?: AbortSignal): Promise<T> {
    if (!isTauriEnvironment()) throw new Error('Codex 对话需要在画布桌面端使用');
    signal?.throwIfAborted();
    const requestId = crypto.randomUUID();
    const native = (window as unknown as { __LINGO_CODEX_CHAT__?: {
        run: (id: string, request: object, onEvent: (event: CodexChatEvent) => void) => Promise<T>;
        cancel: (id: string) => Promise<void>;
        respondTool?: (id: string, callId: string, result: CodexToolResult) => Promise<void>;
    } }).__LINGO_CODEX_CHAT__;
    if (native) {
        const cancelNative = () => { void native.cancel(requestId).catch(() => {}); };
        signal?.addEventListener('abort', cancelNative, { once: true });
        try {
            const result = await native.run(requestId, request, (event) => {
                if (event.usage) recordCreatorUsage(`codex:${requestId}`, event.usage);
                if (event.type === 'started' && signal?.aborted) cancelNative();
                if (!signal?.aborted) onEvent?.({ ...event, ...(event.type === 'toolRequest' ? { respond: (result: CodexToolResult) => {
                    if (!native.respondTool) return Promise.reject(new Error('请重启桌面程序以加载工具回传接口'));
                    return native.respondTool(requestId, event.callId!, result);
                } } : {}) });
            });
            signal?.throwIfAborted();
            return result;
        } catch (error) {
            if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
            throw error;
        } finally { signal?.removeEventListener('abort', cancelNative); }
    }
    const cancel = () => { void invoke('cancel_codex_chat', { requestId }).catch(() => {}); };
    const unlisten = await listen<CodexChatEvent>(`codex-chat-${requestId}`, ({ payload }) => {
        if (payload.usage) recordCreatorUsage(`codex:${requestId}`, payload.usage);
        if (payload.type === 'started' && signal?.aborted) cancel();
        if (!signal?.aborted) onEvent?.({ ...payload, ...(payload.type === 'toolRequest' ? { respond: (result: CodexToolResult) => invoke<void>('respond_codex_chat_tool', { requestId, callId: payload.callId, result }) } : {}) });
    });
    signal?.addEventListener('abort', cancel, { once: true });
    try {
        signal?.throwIfAborted();
        const result = await invoke<T>('run_codex_chat', { requestId, request });
        signal?.throwIfAborted();
        return result;
    } catch (error) {
        if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
        if (/run_codex_chat.*(?:not allowed|not found)|command.*run_codex_chat.*not found/i.test(String(error))) {
            throw new Error('Codex Chat 桌面接口尚未加载，请停止并重新运行 npm run tauri dev；仅刷新窗口无法更新命令权限。');
        }
        throw error instanceof Error ? error : new Error(String(error));
    } finally {
        signal?.removeEventListener('abort', cancel);
        unlisten();
    }
}

export function loadCodexChatCatalog(force = false): Promise<Catalog> {
    if (catalogRequest) return catalogRequest;
    if (catalog && !force) return Promise.resolve(catalog);
    catalogRequest = invokeCodexChat<Catalog>({ action: 'models' }).then((result) => {
        catalog = result;
        publishCatalog({ catalog, error: '', loading: false });
        return result;
    }, (error) => {
        catalog = null;
        publishCatalog({ catalog: null, error: String(error.message || error), loading: false });
        throw error;
    })
        .finally(() => { catalogRequest = null; });
    return catalogRequest;
}

export function useCodexChatCatalog(enabled: boolean) {
    const [state, setState] = useState<CatalogState>({ catalog, error: '', loading: false });
    const [refreshKey, setRefreshKey] = useState(0);
    const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
    useEffect(() => {
        if (!enabled) return;
        if (!isTauriEnvironment()) { setState({ catalog: null, error: 'Codex 对话需要在画布桌面端使用', loading: false }); return; }
        catalogListeners.add(setState);
        const refresh = () => {
            setState((previous) => ({ ...previous, loading: true }));
            void loadCodexChatCatalog(true).catch(() => {});
        };
        refresh();
        window.addEventListener('focus', refresh);
        return () => { catalogListeners.delete(setState); window.removeEventListener('focus', refresh); };
    }, [enabled, refreshKey]);
    return { ...state, refresh };
}

export function codexEffortOptions(model?: CodexChatModel): ReasoningEffortOption[] {
    const labels: Record<string, string> = { none: '关闭', minimal: '最低', low: '轻度', medium: '中', high: '高', xhigh: '极高', max: '最大', ultra: '超强', persistent: '持续' };
    return (model?.supportedReasoningEfforts || []).map(({ reasoningEffort: value }) => ({ value, label: labels[value] || value }));
}

// Only model-visible data is hashed: UI folding/selection never invalidates the remote context.
export async function codexHistoryHash(messages: ChatMessage[]): Promise<string> {
    const text = JSON.stringify(messages.map((m) => ({ role: m.role, content: m.content, quote: m.quotedFrom,
        files: m.files?.map((f) => ({ name: f.name, type: f.type, asset: f._assetId, source: f._assetId ? undefined : (f.content || f.url) })) })));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function resolveCodexCheckpoint(messages: ChatMessage[]): Promise<CodexChatCheckpoint | undefined> {
    const previous = messages[messages.length - 1];
    if (!previous?.codexChat || previous.role !== 'assistant') return undefined;
    return previous.codexChat.historyHash === await codexHistoryHash(messages) ? previous.codexChat : undefined;
}
