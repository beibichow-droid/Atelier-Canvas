import type { ChatMessage, ChatSession } from '../types';
import { isDeepSeekOfficialChatModel } from './deepseekOfficial';
import { isMimoOfficialChatModel } from './mimoOfficial';

export function isOfficialPrefixChatModel(modelId?: string | null): boolean {
    return isDeepSeekOfficialChatModel(modelId) || isMimoOfficialChatModel(modelId);
}

function activeSessionMessages(
    session: Pick<ChatSession, 'messages' | 'mode' | 'projectMessageStartIndex'> | null | undefined,
): ChatMessage[] {
    const messages = session?.messages || [];
    if (session?.mode !== 'agent') return messages;
    const start = Number(session.projectMessageStartIndex);
    if (!Number.isFinite(start) || start <= 0) return messages;
    return messages.slice(Math.min(Math.floor(start), messages.length));
}

/** 本段上下文实际用过的模型：官渠取最早一条，避免后加的官方模型把缓存对话改名。 */
export function modelIdFromChatMessages(messages: ChatMessage[] | null | undefined): string {
    const list = messages || [];
    for (const message of list) {
        const id = String(message?.modelId || '').trim();
        if (id && isOfficialPrefixChatModel(id)) return id;
    }
    for (let index = list.length - 1; index >= 0; index -= 1) {
        const id = String(list[index]?.modelId || '').trim();
        if (id) return id;
    }
    return '';
}

export function resolveSessionUsedChatModelId(
    session: Pick<ChatSession, 'chatModelId' | 'messages' | 'mode' | 'projectMessageStartIndex'> | null | undefined,
): string {
    const fromMessages = modelIdFromChatMessages(activeSessionMessages(session));
    if (fromMessages && isOfficialPrefixChatModel(fromMessages)) return fromMessages;
    const explicit = String(session?.chatModelId || '').trim();
    if (explicit) return explicit;
    return fromMessages;
}

/** 已开始的对话，或窗口化后只剩模型标记的空壳，底栏跟这条对话自己的模型。 */
export function sessionUsesBoundChatModel(
    session: Pick<ChatSession, 'chatModelId' | 'messages' | 'mode' | 'projectMessageStartIndex'> | null | undefined,
): boolean {
    const messages = activeSessionMessages(session);
    if (messages.some((message) => String(message?.content || '').trim() || String(message?.modelId || '').trim())) {
        return true;
    }
    return messages.length === 0 && Boolean(String(session?.chatModelId || '').trim());
}

export function resolveComposerChatModel(
    preferenceModelId: string,
    session: Pick<ChatSession, 'chatModelId' | 'messages' | 'mode' | 'projectMessageStartIndex'> | null | undefined,
    selectedModelId?: string,
): string {
    const used = sessionUsesBoundChatModel(session) ? resolveSessionUsedChatModelId(session) : '';
    if (isOfficialPrefixChatModel(used)) return used;
    return selectedModelId || used || preferenceModelId;
}
