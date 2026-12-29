import type { CanvasNode } from '../types';

export function nodeNeedsFullToolUi(node: CanvasNode, focusEditActiveSourceNodeId?: string | null): boolean {
    const settings = (node.settings || {}) as Record<string, unknown>;
    return (
        settings.editImageToolActive === true ||
        settings.eraserToolActive === true ||
        settings.relightToolActive === true ||
        settings.gradeToolActive === true ||
        settings.splitToolActive === true ||
        settings.expandToolActive === true ||
        settings.textEditToolActive === true ||
        settings.moveObjectToolActive === true ||
        settings.rembgToolActive === true ||
        settings.previewPuzzleChromeOpen === true ||
        settings.videoTimelineWorkspaceOpen === true ||
        settings._expandSourceHidden === true ||
        (node as { _expandPending?: boolean })._expandPending === true ||
        settings._expandPending === true ||
        focusEditActiveSourceNodeId === node.id
    );
}
