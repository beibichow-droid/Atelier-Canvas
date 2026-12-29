import type { ChatMessage } from '../types';
import type { ProjectMemoryEvidence } from '../stores/projectMemoryStore';

export type MemoryChatSource = 'chat' | 'bot_chat' | 'harness_chat';

/** Keep durable asset identities, never persist an expiring blob URL or inline image. */
export function projectMemoryChatEvidence(message: Pick<ChatMessage, 'id' | 'content' | 'files'>, sessionId?: string, type: MemoryChatSource = 'chat', content = message.content): ProjectMemoryEvidence[] {
    const images = (message.files || []).filter(file => file.isImage || file.type?.startsWith('image/'));
    const mentioned = Number(content.match(/(?:@|参考图\s*|图\s*)(\d+)/)?.[1] || 0);
    const selected = mentioned >= 1 && mentioned <= images.length ? [images[mentioned - 1]] : images;
    const base = { type, sourceId: message.id, sessionId };
    const prefix = type === 'chat' ? `evidence-chat-${message.id}` : `${type}:${message.id}`;
    return selected.length ? selected.map(file => ({
        ...base, id: `${prefix}-${images.indexOf(file) + 1}`,
        label: file.name?.replace(/\.[^.]+$/, '') || '对话参考',
        assetId: file._assetId,
        thumbnailUrl: [file._ossRemoteUrl, file.url, file.preview].find(value => typeof value === 'string' && /^(?:https?:|file:|asset:)/i.test(value)),
    })) : [{ ...base, id: prefix, label: content.slice(0, 180) || '对话' }];
}
