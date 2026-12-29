import type { CanvasTextBox } from '../canvasDoodle';
import type { TextDraft } from './textToolTypes';

export function textDraftRect(draft: TextDraft) {
    return { x: Math.min(draft.startX, draft.endX), y: Math.min(draft.startY, draft.endY),
        width: Math.abs(draft.endX - draft.startX), height: Math.abs(draft.endY - draft.startY) };
}
export function createDrawnTextBox(id: string, draft: TextDraft, dark: boolean): CanvasTextBox {
    const rect = textDraftRect(draft);
    return { id, ...rect, width: Math.max(140, rect.width), height: Math.max(56, rect.height),
        text: '', fontSize: 48, fontFamily: 'sans', color: dark ? '#f4f4f5' : '#111111',
        bold: false, italic: false, underline: false, strike: false, align: 'left' };
}
