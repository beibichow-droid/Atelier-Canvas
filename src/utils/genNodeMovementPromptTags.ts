import { getCursorOffsetInGenPromptEditable } from './promptEditableCursor';

/**
 * 生成节点（gen-node）提示词中插入/移除运镜标签（纯文本层），与 CameraMovementNode 一致。
 */
function extractTextFromGenPromptEditable(element: HTMLElement): string {
    let text = '';
    element.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
            text += child.textContent || '';
        } else if (child.nodeType === Node.ELEMENT_NODE) {
            const el = child as HTMLElement;
            if (el.hasAttribute('data-tag')) {
                const tagContent = el.getAttribute('data-tag-content') || '';
                text += `【${tagContent}】`;
            } else if (el.tagName === 'BR') {
                text += '\n';
            } else if (el.tagName === 'DIV') {
                text += '\n' + extractTextFromGenPromptEditable(el);
            } else {
                text += el.textContent || '';
            }
        }
    });
    return text;
}

export function getGenNodePromptPlainText(nodeId: string, promptFallback: string): string {
    const editableDiv = document.querySelector(
        `div[contenteditable][data-node-id="${nodeId}"][data-node-type="gen-node"]`
    ) as HTMLDivElement | null;
    if (editableDiv) {
        return extractTextFromGenPromptEditable(editableDiv);
    }
    return promptFallback || '';
}

export function getCursorOffsetForGenPrompt(nodeId: string, currentPrompt: string): number {
    const editableDiv = document.querySelector(
        `div[contenteditable][data-node-id="${nodeId}"][data-node-type="gen-node"]`
    ) as HTMLDivElement | null;
    if (!editableDiv) return currentPrompt.length;
    const pos = getCursorOffsetInGenPromptEditable(editableDiv);
    return Math.min(Math.max(0, pos), currentPrompt.length);
}

/** tagInner 示例：`机位运动：拉` */
export function insertTagIntoPromptText(currentPrompt: string, tagInner: string, cursorPos: number): string {
    const tag = `【${tagInner}】`;
    if (currentPrompt.includes(tag)) return currentPrompt;

    const beforeText = currentPrompt.slice(0, cursorPos);
    const afterText = currentPrompt.slice(cursorPos);
    const needSpaceBefore = beforeText.length > 0 && !beforeText.endsWith(' ');
    const needSpaceAfter = afterText.length > 0 && !afterText.startsWith(' ');
    return beforeText + (needSpaceBefore ? ' ' : '') + tag + (needSpaceAfter ? ' ' : '') + afterText;
}

export function removeTagFromPromptText(currentPrompt: string, tagInner: string): string {
    const tag = `【${tagInner}】`;
    if (!currentPrompt.includes(tag)) return currentPrompt;
    return currentPrompt.replace(tag, '').replace(/\s+/g, ' ').trim();
}

export function applyCursorPosAfterPromptChange(
    nodeId: string,
    cursorPosBefore: number,
    oldLen: number,
    newLen: number
): void {
    const editableDiv = document.querySelector(
        `div[contenteditable][data-node-id="${nodeId}"][data-node-type="gen-node"]`
    ) as HTMLDivElement | null;
    if (!editableDiv) return;
    const delta = newLen - oldLen;
    editableDiv.dataset.cursorPos = String(Math.max(0, cursorPosBefore + delta));
}
