import { removeActiveAtMentionFromText } from './atMentionText';
import { getCursorOffsetInGenPromptEditable } from './promptEditableCursor';
import {
    extractGenNodePromptFromContentEditable,
    GEN_PROMPT_APPLY_TEXT_EVENT,
    type GenPromptApplyTextDetail,
} from './genNodePromptContentEditable';
import { findPromptReferenceTokenEndingAt } from './referenceStripAtTag';

/**
 * @ 弹层点选后：以 contentEditable 当前 DOM 文案为准（避免防抖 value 滞后），
 * 去掉光标处未完成的 @ 片段并插入目标 token。
 */
export function buildGenPromptTextAfterAtMentionSelect(
    editable: HTMLElement,
    insert: string,
): { text: string; cursor: number } {
    const cursor = getCursorOffsetInGenPromptEditable(editable);
    const domText = extractGenNodePromptFromContentEditable(editable);
    const { text: stripped, cursor: insertAt } = removeActiveAtMentionFromText(domText, cursor);
    const nextText = stripped.slice(0, insertAt) + insert + stripped.slice(insertAt);
    return { text: nextText, cursor: insertAt + insert.length };
}

/**
 * 点选参考条槽位：若光标紧挨已有 @ 标签（含刚输入的 @ 之前就是 pill），则替换该标签，
 * 而不是在旁边再插一个。
 */
export function buildGenPromptTextAfterReferenceSlotSelect(
    editable: HTMLElement,
    insert: string,
): { text: string; cursor: number } {
    const cursor = getCursorOffsetInGenPromptEditable(editable);
    const domText = extractGenNodePromptFromContentEditable(editable);
    const { text: stripped, cursor: insertAt } = removeActiveAtMentionFromText(domText, cursor);
    const adjacent = findPromptReferenceTokenEndingAt(stripped, insertAt);
    if (adjacent) {
        const nextText = stripped.slice(0, adjacent.start) + insert + stripped.slice(adjacent.end);
        return { text: nextText, cursor: adjacent.start + insert.length };
    }
    const nextText = stripped.slice(0, insertAt) + insert + stripped.slice(insertAt);
    return { text: nextText, cursor: insertAt + insert.length };
}

/** 立即将 @ 点选结果写入提示词 DOM（复用缩略图条 GEN_PROMPT_APPLY_TEXT 通道，聚焦期间也刷新 pill） */
export function dispatchGenPromptAtMentionApply(
    editable: HTMLElement,
    detail: GenPromptApplyTextDetail,
): void {
    editable.dataset.cursorPos = String(detail.cursor);
    editable.dispatchEvent(
        new CustomEvent<GenPromptApplyTextDetail>(GEN_PROMPT_APPLY_TEXT_EVENT, { detail }),
    );
}
