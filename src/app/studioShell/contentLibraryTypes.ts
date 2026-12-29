import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { StudioHomeChatMessage } from './studioHomeChatMessages';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import type { LocalSkillApiMessage } from '../../utils/localSkillContext';
import type { HarnessGoal } from '../../utils/studioHarnessGoal';
import type { HarnessFact } from '../../utils/harnessFacts';
import type { ReasoningEffort } from '../../utils/reasoningEffort';
import type { StudioGenerationDraft } from './studioGeneration';

export const CONTENT_KINDS = ['chat', 'harness', 'generation'] as const;
export type ContentKind = typeof CONTENT_KINDS[number];
export const CONTENT_LABELS: Record<ContentKind, string> = { chat: '对话', harness: 'Harness', generation: '言绘' };
export type ChatContent = { kind: 'chat'; threadId: string; messages: StudioHomeChatMessage[]; modelId: string; effort: ReasoningEffort; platformGroup: string; historyCount: number };
export type HarnessContent = { kind: 'harness'; threadId: string; rootPath: string; messages: StudioHomeLocalSkillMessage[]; modelId: string; preset: string; apiHistory?: LocalSkillApiMessage[]; contextLog?: string; goal?: HarnessGoal; facts?: HarnessFact[]; history: HistoryItem[]; executions: Record<string, string>; files: { name: string; url: string }[] };
export type GenerationContent = { kind: 'generation'; workspaceId: string; sessionId: string; nodes: CanvasNode[]; connections: Connection[]; draft: StudioGenerationDraft; history: HistoryItem[] };
export type LibraryContent = ChatContent | HarnessContent | GenerationContent;
export type LibraryMeta = {
    teaching?: boolean;
    id: string; kind: ContentKind; name: string; sourceId: string; revision: string; updatedAt: number;
    summary: string; count: number; assetCount: number; bytes: number; incomplete: string[];
    sourceStamp?: string; cloudRevision?: string; cloudScope?: string; cloudError?: string;
};
export type LibraryAsset = { id: string; mime: string; size: number };
export type LibraryArchive = { version: 1; meta: LibraryMeta; content: LibraryContent; assets: LibraryAsset[] };
export type LibraryRecord = LibraryArchive & { blobs: Record<string, Blob> };
export const LIBRARY_CHANGED = 'studio-content-library-changed';
export function formatLibraryBytes(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
}
export function contentSourceId(content: LibraryContent): string {
    return content.kind === 'generation' ? `${content.workspaceId}:${content.sessionId}` : content.threadId;
}
export function contentSummary(content: LibraryContent): { summary: string; count: number } {
    if (content.kind === 'generation') {
        const rounds = new Set(content.nodes.map(node => (node.settings?.studioGeneration as { roundId?: string } | undefined)?.roundId).filter(Boolean));
        return { summary: content.draft.prompt || content.nodes.find(node => node.prompt)?.prompt || '创作会话', count: rounds.size };
    }
    return { summary: content.messages.find(message => message.role === 'user')?.content || '', count: content.messages.length };
}
