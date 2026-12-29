/**
 * Chat 流式内容模块级 store（按会话隔离）。
 *
 * 流式期间 AI 回复每 80ms 合并刷新一次，若每次都走 App 根的 useState
 * （chatSessions），会让整棵 App / 画布树每 80ms 重渲染一次。这里把「正在生成的那条
 * 助手消息」下沉到独立 store，仅由 ChatPanel 订阅叠加显示；App 不订阅、不重渲染。
 * 流结束时由 useChat 一次性 commit 回 React state（App 仅重渲染一次）。
 *
 * 多个会话可同时跑任务：每个 sessionId 各自一条活消息，切换对话不会互相覆盖。
 */
import { useSyncExternalStore } from 'react';
import type { ChatMessage } from '../types';

export interface LiveStreamMessage {
    sessionId: string;
    message: ChatMessage;
}

const liveBySession = new Map<string, LiveStreamMessage>();
const listeners = new Set<() => void>();
const subscribeNoop = (): (() => void) => () => {};

function emit(): void {
    listeners.forEach((l) => l());
}

export function getLiveStreamMessage(sessionId?: string | null): LiveStreamMessage | null {
    const id = String(sessionId || '').trim();
    if (id) return liveBySession.get(id) ?? null;
    return null;
}

export function findLiveStreamByMessageId(messageId: string): LiveStreamMessage | null {
    const id = String(messageId || '').trim();
    if (!id) return null;
    for (const item of liveBySession.values()) {
        if (item.message.id === id) return item;
    }
    return null;
}

export function setLiveStreamMessage(next: LiveStreamMessage | null, sessionId?: string | null): void {
    if (next) {
        liveBySession.set(next.sessionId, next);
        emit();
        return;
    }
    const id = String(sessionId || '').trim();
    if (id) liveBySession.delete(id);
    else liveBySession.clear();
    emit();
}

export function subscribeLiveStreamMessage(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** 仅 ChatPanel 等轻量子树订阅；勿在 App 根调用（否则退化为整树重渲染） */
export function useLiveStreamMessage(sessionId?: string | null): LiveStreamMessage | null {
    const id = String(sessionId || '').trim();
    return useSyncExternalStore(
        id ? subscribeLiveStreamMessage : subscribeNoop,
        () => (id ? liveBySession.get(id) ?? null : null),
        () => null,
    );
}
