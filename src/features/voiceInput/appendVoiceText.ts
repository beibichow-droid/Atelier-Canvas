import {
    extractGenNodePromptFromContentEditable,
    GEN_PROMPT_APPLY_TEXT_EVENT,
    getGenNodePromptEditorElement,
    type GenPromptApplyTextDetail,
} from '../../utils/genNodePromptContentEditable';

/** 追加转写结果：已有文案后空格分隔，空结果不写入。 */
export function joinVoiceTranscript(existing: string, spoken: string): string {
    const chunk = String(spoken || '').trim();
    if (!chunk) return existing;
    const live = String(existing || '').trim();
    return live ? `${live} ${chunk}` : chunk;
}

export function readLivePromptText(nodeId: string, fallback = ''): string {
    const el = getGenNodePromptEditorElement(nodeId);
    if (!el) return fallback;
    return extractGenNodePromptFromContentEditable(el) || fallback;
}

export function appendVoiceTranscriptToPrompt(
    nodeId: string,
    spoken: string,
    current: string,
    onChange: (next: string) => void,
): string {
    if (!String(spoken || '').trim()) return current;
    const next = joinVoiceTranscript(readLivePromptText(nodeId, current), spoken);
    onChange(next);
    const el = getGenNodePromptEditorElement(nodeId);
    if (el) {
        el.dispatchEvent(
            new CustomEvent<GenPromptApplyTextDetail>(GEN_PROMPT_APPLY_TEXT_EVENT, {
                detail: { text: next, cursor: next.length },
            }),
        );
    }
    return next;
}
