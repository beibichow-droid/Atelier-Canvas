export const NODE_SHELL_CONNECTOR_SELECTOR =
    '.connector, .node-output-connector-hit, .node-input-connector-hit, .input-point';

export function isNodeShellConnectorHit(target: HTMLElement): boolean {
    return target.closest(NODE_SHELL_CONNECTOR_SELECTOR) != null;
}

/** 原生表单控件：节点壳拖拽排除（不含 closest contenteditable，与旧版一致） */
export function isNodeShellNativeFormControlHit(target: HTMLElement): boolean {
    return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'BUTTON' ||
        target.isContentEditable ||
        target.closest('input, textarea, select, button') != null
    );
}

export function isNodeShellFormOrContentEditableHit(target: HTMLElement): boolean {
    return target.closest('input, textarea, select, button, [contenteditable="true"]') != null;
}

export function isNodeShellEditableFieldHit(target: HTMLElement): boolean {
    return (
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'INPUT' ||
        target.isContentEditable ||
        target.closest('textarea, input, [contenteditable="true"]') != null
    );
}

export function isNodeShellFocusEditChromeHit(target: HTMLElement): boolean {
    return (
        isNodeShellFormOrContentEditableHit(target) ||
        target.closest('[data-focus-edit-overlay] button') != null ||
        isNodeShellConnectorHit(target)
    );
}

export function shouldSkipFocusEditTargetPrompt(target: HTMLElement): boolean {
    return (
        target.closest(
            'input, textarea, select, button, [contenteditable="true"], [data-focus-edit-overlay] button, .connector, .node-output-connector-hit, .node-input-connector-hit, .input-point, [data-gen-prompt-panel], [data-gen-prompt-panel-host], [data-gen-model-overlay-root], [data-gen-model-overlay-panel]',
        ) != null
    );
}

export function isNodeShellPortalSplitModalHit(target: HTMLElement): boolean {
    return target.closest('[data-free-split-modal], [data-grid-split-modal]') != null;
}

export function isNodeShellTouchForwardChromeHit(target: HTMLElement): boolean {
    return (
        target.closest(
            '.connector, .node-output-connector-hit, .node-input-connector-hit, .input-point, input, textarea, select, button, [contenteditable="true"], [data-gen-prompt-panel], [data-gen-prompt-panel-host], [data-edit-image-move-surface]',
        ) != null
    );
}

export function isNodeShellPortalDropdownOrRangeHit(target: HTMLElement): boolean {
    return (
        target.closest('.node-dropdown-menu, [data-gen-node-portal-dropdown]') != null ||
        (typeof HTMLInputElement !== 'undefined' &&
            target instanceof HTMLInputElement &&
            target.type === 'range') ||
        target.closest('input[type="range"]') != null
    );
}

export function isNodeShellGlobalPerspectiveViewerHit(target: HTMLElement): boolean {
    return target.closest('[data-global-perspective-viewer]') != null;
}

export function isNodeShellCropSelectHit(target: HTMLElement): boolean {
    return target.closest('[data-crop-select-overlay]') != null;
}

export function isNodeShellMarkerLayerHit(target: HTMLElement): boolean {
    return target.closest('[data-marker-layer], [data-marker-mode="true"]') != null;
}

export function isNodeShellImageReorderThumbHit(target: HTMLElement): boolean {
    return target.closest('[data-image-reorder-thumb]') != null;
}

export function isNodeShellAudioStripInteractiveHit(target: HTMLElement): boolean {
    return target.closest('[data-audio-strip-interactive]') != null;
}

export function isNodeShellVideoTimelineInteractiveHit(target: HTMLElement): boolean {
    return target.closest('[data-video-timeline-interactive], [data-video-timeline-workspace]') != null;
}

export function isNodeShellAudioStripWaveformHit(target: HTMLElement): boolean {
    return target.closest('[data-audio-strip-waveform]') != null;
}

export function isNodeShellTableResizeHandleHit(target: HTMLElement): boolean {
    return target.closest('[data-table-resize-handle]') != null;
}

export function isNodeShellTableEditorChromeHit(target: HTMLElement): boolean {
    return target.closest('[data-table-editor-controls], [data-table-editor-toolbar]') != null;
}

export function isNodeShellEditImageMoveHit(target: HTMLElement): boolean {
    return target.closest('[data-edit-image-layer-move], [data-edit-image-move-surface]') != null;
}

export function isNodeShellNodeNameLabelHit(target: HTMLElement): boolean {
    return target.closest('[data-node-name-label]') != null;
}

export function isNodeShellCompactGenPreviewHit(target: HTMLElement): boolean {
    return target.closest('[data-compact-gen-preview]') != null;
}

export function isNodeShellCompactPreviewControlHit(target: HTMLElement): boolean {
    return target.closest('[data-simple-video-controls], [data-compact-result-expand]') != null;
}

/** 节点侧边工具、左侧工具栏：双击不应打开灯箱 */
export const NODE_SHELL_SIDE_TOOL_SELECTOR = [
    '[data-jimeng-interpolation-panel]',
    '[data-jimeng-recreate-panel]',
    '[data-one-click-layer-panel]',
    '[data-layer-split-panel]',
    '[data-image-fusion-board]',
    '[data-layer-split-submenu]',
    '[data-portrait-texture-panel]',
    '[data-mood-adjust-panel]',
    '[data-color-adjust-panel]',
    '[data-edit-image-bottom-panel]',
    '[data-edit-image-tools-toolbar]',
    '[data-edit-image-layers-panel]',
    '[data-eraser-tool-panel]',
    '[data-expand-toolbar]',
    '[data-move-object-panel]',
    '[data-text-edit-panel-root]',
    '[data-input-image-tools-menu]',
    '[data-gen-media-tools-menu]',
    '[data-model-select-area]',
    '.sketch-toolbar',
    '.node-dropdown-menu',
].join(', ');

export function isNodeShellSideToolHit(target: HTMLElement): boolean {
    return target.closest(NODE_SHELL_SIDE_TOOL_SELECTOR) != null;
}

export function isNodeShellTextEditPanelHit(target: HTMLElement): boolean {
    return target.closest('[data-text-edit-panel-root]') != null;
}

export function isNodeShellDownloadControlHit(target: HTMLElement): boolean {
    return (
        target.closest('button[title="下载音频"]') != null ||
        target.closest('button[title*="下载"]') != null ||
        target.closest('.audio-player-download') != null ||
        target.closest('[data-download-button]') != null
    );
}

/** 语音合成：预览区透明层 — 点击展开 composer，拖动需延迟启动避免与点击冲突 */
export function isGenSpeechPreviewOverlay(target: HTMLElement, nodeType: string): boolean {
    return nodeType === 'gen-speech' && target.closest('[data-gen-speech-preview-overlay]') != null;
}

export function isGenMusicPreviewOverlay(target: HTMLElement, nodeType: string): boolean {
    return nodeType === 'gen-music' && target.closest('[data-gen-music-preview-overlay]') != null;
}

/** 文本节点：非编辑态（含透明拖拽层）应优先拖动节点，不走长按/编辑逻辑 */
export function isTextNodePassiveTextarea(target: HTMLElement, nodeType: string): boolean {
    if (nodeType !== 'text-node') return false;
    if (target.closest('[data-text-node-drag-overlay]')) return true;
    const ta = target.closest('textarea[data-node-type="text-node"]');
    if (!(ta instanceof HTMLTextAreaElement)) return false;
    return ta.getAttribute('data-node-text-editing') !== '1';
}

/** 指针下是否已有非折叠文本选区（划选进行中或已完成），此时不应再启动节点拖拽 */
export function hasNonCollapsedTextSelectionNearPoint(clientX: number, clientY: number): boolean {
    const top = document.elementFromPoint(clientX, clientY);
    if (!top) return false;
    const ta = top.closest('textarea');
    if (ta instanceof HTMLTextAreaElement && ta.selectionStart !== ta.selectionEnd) return true;
    const inp = top.closest('input');
    if (
        inp instanceof HTMLInputElement &&
        ['text', 'search', 'url', 'tel', 'email', 'password', ''].includes(inp.type || 'text') &&
        typeof inp.selectionStart === 'number' &&
        typeof inp.selectionEnd === 'number' &&
        inp.selectionStart !== inp.selectionEnd
    ) {
        return true;
    }
    const sel = typeof document.getSelection === 'function' ? document.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const ce = top.closest('[contenteditable="true"]');
        if (ce && sel.anchorNode && ce.contains(sel.anchorNode)) return true;
    }
    return false;
}
