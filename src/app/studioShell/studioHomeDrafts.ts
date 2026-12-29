import { useCallback, useSyncExternalStore, type SetStateAction } from 'react';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import type { StudioHomeLocalSkillQuote } from './studioHomeLocalSkillMessages';

type StudioHomeDraft = {
    value: string;
    files: ChatPanelAttachmentFile[];
    quotedFrom: StudioHomeLocalSkillQuote | null;
};

const emptyDraft: StudioHomeDraft = { value: '', files: [], quotedFrom: null };
// Keep unsent input alive while the page is unmounted; each mode/session owns its draft.
const drafts = new Map<string, StudioHomeDraft>();
const listeners = new Set<() => void>();
const readDraft = (scope: string) => drafts.get(scope) || emptyDraft;
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

function updateDraft(scope: string, patch: Partial<StudioHomeDraft>) {
    const next = { ...readDraft(scope), ...patch };
    if (!next.value && !next.files.length && !next.quotedFrom) drafts.delete(scope);
    else drafts.set(scope, next);
    listeners.forEach(listener => listener());
}

/** 从其它页面预填输入框（如连接器"去对话试试"），不发送。 */
export function setStudioHomeDraftValue(scope: string, value: string): void {
    updateDraft(scope, { value });
}

export function useStudioHomeDraft(scope: string) {
    const draft = useSyncExternalStore(subscribe, () => readDraft(scope), () => emptyDraft);
    const setValue = useCallback((value: string) => updateDraft(scope, { value }), [scope]);
    const setFiles = useCallback((value: SetStateAction<ChatPanelAttachmentFile[]>) => {
        const files = typeof value === 'function' ? value(readDraft(scope).files) : value;
        updateDraft(scope, { files });
    }, [scope]);
    const setQuotedFrom = useCallback((quotedFrom: StudioHomeLocalSkillQuote | null) => updateDraft(scope, { quotedFrom }), [scope]);
    return { ...draft, setValue, setFiles, setQuotedFrom };
}
