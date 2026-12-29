import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { studioHomeMessagesForMemory } from './studioHomeChatMessages';
import { captureProjectMemoryUtterances } from '../projectMemory/useProjectMemoryAutoCapture';
import { captureRepeatedProjectCorrections } from '../projectMemory/projectMemoryFeedback';
import { getStudioHomeThreads } from './studioHomeThreads';
import { setStudioHomeProductMode } from './studioHomeMode';
import { setStudioView } from './studioShellStore';
import { toastError } from '../../utils/toastStore';

export async function openHarnessMemorySource(sessionId: string): Promise<boolean> {
    const thread = getStudioHomeThreads().find(thread => thread.id === sessionId && thread.kind === 'local-skill');
    if (!thread?.rootPath) { toastError('来源对话已不存在，已保存的记忆仍然保留。'); return false; }
    try {
        const opened = await (await import('./studioHomeLocalSkill')).bindStudioHomeLocalSkillRoot(thread.rootPath, thread.id);
        if (!opened) return false;
        setStudioHomeProductMode('local-skill'); setStudioView('home');
        return true;
    } catch { toastError('来源对话暂时无法打开，已保存的记忆仍然保留。'); return false; }
}

export function captureStudioHarnessMemory(messages: StudioHomeLocalSkillMessage[], threadId: string): void {
    // Use the user's own text, never the formatted quote, tool results or automatic continuation prompts.
    const own = studioHomeMessagesForMemory(messages.filter(message => !message.automatic && !message.inherited));
    for (let index = 0; index < own.length; index += 8) {
        captureProjectMemoryUtterances(own.slice(index, index + 8), threadId, null, 'harness_chat');
    }
    captureRepeatedProjectCorrections(own, threadId, null, undefined, 'harness_chat');
}
