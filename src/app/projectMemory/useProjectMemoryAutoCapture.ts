import { useEffect, useMemo } from 'react';
import type { ChatMessage, ChatSession } from '../../types';
import { getProjectMemoryState, upsertProjectMemoryItem } from '../../stores/projectMemoryStore';
import { extractProjectMemoryUtteranceCandidates } from './projectMemoryUtteranceCandidates';
import { captureRepeatedProjectCorrections, feedbackKey, saveProjectMemoryFeedback } from './projectMemoryFeedback';
import type { MemoryChatSource } from '../../utils/projectMemoryChatEvidence';

type UseProjectMemoryAutoCaptureParams = {
    currentProjectId: string | null;
    chatSessions: ChatSession[];
    currentChatId: string | null;
};

const CORRECTION_PATTERN = /不要再?|不得|禁止|避免|不能|不需要/;

/** 把「记住 / 以后不要…」写进与画布 Chat 共用的个人记忆。重复内容会合并到同一条。 */
export function captureProjectMemoryUtterances(messages: ChatMessage[], sessionId?: string, projectId?: string | null, sourceType: MemoryChatSource = 'chat'): void {
    if (!getProjectMemoryState().learning.autoCapture) return;
    for (const candidate of extractProjectMemoryUtteranceCandidates(messages, sessionId, sourceType)) {
        // A one-off correction is not automatically a global standing instruction.
        if (!/记住(?!的|了|过|什么|哪些|啥|吗)|以后|长期|始终|我的偏好|我(?:更|比较|一直)?(?:喜欢|偏好|习惯)|默认|固定(?:使用|为)/.test(candidate.content)) continue;
        if (/当前画布|这个画布|本画布|这个项目|本项目/.test(candidate.content)) {
            if (projectId) saveProjectMemoryFeedback({ kind: CORRECTION_PATTERN.test(candidate.content) ? 'correction' : 'approved',
                reuse: 'project', task: candidate.content, rule: candidate.content,
                result: { label: candidate.evidence.label, task: candidate.content, projectId, signalId: `${sessionId}:${candidate.evidence.sourceId}`, evidence: candidate.sources } });
            continue;
        }
        const category = CORRECTION_PATTERN.test(candidate.content) ? 'corrections' : 'user';
        const originKey = `utterance:${feedbackKey(candidate.content.toLowerCase().replace(/[\s，。；、,.!?！？：:]+/g, ''))}`;
        const known = getProjectMemoryState().items.find(item => item.originKey === originKey
            || item.userEdited && !item.botMemory && item.evidence.some(source => source.type === candidate.evidence.type
                && source.sessionId === sessionId && source.sourceId === candidate.evidence.sourceId));
        if (known && (known.userEdited || ['deleted', 'superseded', 'expired'].includes(known.status || ''))) continue;
        const previous = getProjectMemoryState().items.find(item => !item.botMemory && item.scope === 'personal'
            && item.category === category && item.content === candidate.content && item.status !== 'deleted');
        const sourceIds = new Set(candidate.sources.map(source => source.id));
        upsertProjectMemoryItem({
            scope: 'personal',
            category,
            content: candidate.content,
            evidence: [...(previous?.evidence || []).filter(source => !sourceIds.has(source.id)), ...candidate.sources].slice(-24),
            origin: 'agent',
            originKey,
        });
    }
}

/**
 * 只从对话里的「记住 / 以后不要…」沉淀个人记忆。项目记忆不再自动采集。
 */
export function useProjectMemoryAutoCapture({
    currentProjectId,
    chatSessions,
    currentChatId,
}: UseProjectMemoryAutoCaptureParams) {
    const sourceSession = useMemo(() => chatSessions.find(session => session.id === currentChatId
        && (session.projectId ?? null) === currentProjectId && (session.mode === 'normal' || session.mode === 'agent' || !session.mode)),
    [chatSessions, currentChatId, currentProjectId]);

    useEffect(() => {
        captureProjectMemoryUtterances(sourceSession?.messages ?? [], sourceSession?.id, currentProjectId);
        if (sourceSession) captureRepeatedProjectCorrections(sourceSession.messages, sourceSession.id, currentProjectId);
    }, [sourceSession?.id, sourceSession?.messages, currentProjectId]);
}
