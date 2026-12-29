import { describe, expect, it } from 'vitest';
import {
    isNodeShellDragBlockedNow,
    resolveNodeShellMouseDownCaptureIntent,
    resolveNodeShellMouseDownIntent,
    shouldForwardTouchPointerToNodeMouseDown,
    shouldIgnoreTrustedMouseEchoAfterTouch,
    type NodeShellMouseDownPolicy,
} from '../canvasNodeShellPointerPolicy';

function fakeEl(opts: {
    tag?: string;
    editable?: boolean;
    closestToken?: string;
}): HTMLElement {
    const tag = opts.tag ?? 'DIV';
    const el = {
        tagName: tag,
        isContentEditable: opts.editable ?? false,
        closest(selector: string) {
            const token = opts.closestToken;
            if (!token) return null;
            return selector.includes(token) ? el : null;
        },
        querySelector() {
            return null;
        },
    };
    return el as unknown as HTMLElement;
}

const idle: NodeShellMouseDownPolicy = {
    isTrusted: false,
    echoElapsedMs: 1000,
    button: 0,
    ctrlKey: false,
    metaKey: false,
    target: fakeEl({}),
    nodeId: 'n1',
    nodeType: 'gen-image',
    nodeDragBlocked: false,
    isFocusEditTargetGenNode: false,
    isCompactImageWidget: false,
    isValidFocusEditSource: false,
    compactRefCanvasPickEligible: false,
    isAudioStripNode: false,
    isGenSpeechAudioStrip: false,
    isGenMusicAudioStrip: false,
    globalCanvasDoodleBrushOrEraser: false,
};

describe('node shell pointer policy', () => {
    it('forwards touch/pen to mousedown except chrome, and ignores the trusted echo', () => {
        expect(shouldForwardTouchPointerToNodeMouseDown('touch', 0, fakeEl({}))).toBe(true);
        expect(shouldForwardTouchPointerToNodeMouseDown('mouse', 0, fakeEl({}))).toBe(false);
        expect(shouldForwardTouchPointerToNodeMouseDown('touch', 0, fakeEl({ closestToken: '.connector' }))).toBe(false);
        expect(shouldIgnoreTrustedMouseEchoAfterTouch(true, 10)).toBe(true);
        expect(shouldIgnoreTrustedMouseEchoAfterTouch(true, 80)).toBe(false);
        expect(resolveNodeShellMouseDownIntent({ ...idle, isTrusted: true, echoElapsedMs: 10 }).type).toBe('echo');
    });

    it('blocks drag from live crop/marker DOM, not stale React flags alone', () => {
        const root = {
            querySelector: (sel: string) => (sel.includes('crop-select-mode') ? {} : null),
        } as unknown as HTMLElement;
        expect(isNodeShellDragBlockedNow({
            disableNodeDrag: false, cropSelectModeActive: true, markerModeActive: false, root,
        })).toBe(true);
        expect(isNodeShellDragBlockedNow({
            disableNodeDrag: false, cropSelectModeActive: true, markerModeActive: false, root: fakeEl({}),
        })).toBe(false);
        expect(isNodeShellDragBlockedNow({
            disableNodeDrag: true, cropSelectModeActive: false, markerModeActive: false, root: fakeEl({}),
        })).toBe(true);
    });

    it('routes focus-edit, storyboard pick, and reference pick before generic drag', () => {
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            focusEditTargetGenNodeId: 'g1',
            isFocusEditTargetGenNode: true,
            target: fakeEl({ closestToken: '.connector' }),
        }).type).toBe('pass');
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            focusEditTargetGenNodeId: 'g1',
            isFocusEditTargetGenNode: true,
            nodeDragBlocked: true,
        })).toEqual({ type: 'focus-edit-open-prompt' });
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            focusEditTargetGenNodeId: 'g1',
            isValidFocusEditSource: true,
            focusEditActiveSourceNodeId: 'other',
        })).toEqual({ type: 'focus-edit-deferred', mode: 'source', wasNewSource: true });
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            storyboardCanvasPickBoardId: 'n1',
        })).toEqual({ type: 'storyboard-pick', action: 'cancel' });
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            compactRefCanvasPickTargetId: 'n1',
        })).toEqual({ type: 'stop' });
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            compactRefCanvasPickTargetId: 'other',
            compactRefCanvasPickEligible: false,
        }).type).toBe('pass');
    });

    it('keeps form/crop/name-label/compact-preview exclusions and still drags the shell', () => {
        expect(resolveNodeShellMouseDownIntent({
            ...idle, target: fakeEl({ tag: 'INPUT' }),
        }).type).toBe('stop');
        expect(resolveNodeShellMouseDownIntent({
            ...idle, nodeType: 'text-node', target: fakeEl({ closestToken: '[data-text-node-drag-overlay]' }),
        }).type).toBe('deferred-text-overlay');
        expect(resolveNodeShellMouseDownIntent({
            ...idle, target: fakeEl({ closestToken: '[data-node-name-label]' }),
        }).type).toBe('stop');
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            target: fakeEl({ closestToken: '[data-node-name-label]' }),
            globalCanvasDoodleBrushOrEraser: true,
        }).type).toBe('pass');
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            isCompactImageWidget: true,
            target: fakeEl({ closestToken: '[data-compact-gen-preview]' }),
        }).type).toBe('deferred-compact-preview');
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            nodeType: 'gen-3d',
            target: fakeEl({ closestToken: '[data-compact-gen-preview]' }),
        }).type).toBe('deferred-compact-preview');
        expect(resolveNodeShellMouseDownIntent({
            ...idle,
            nodeType: 'gen-3d',
            target: fakeEl({ tag: 'BUTTON' }),
        }).type).toBe('stop');
        expect(resolveNodeShellMouseDownIntent({
            ...idle, target: fakeEl({ closestToken: '[data-video-timeline-interactive]' }),
        }).type).toBe('stop');
        expect(resolveNodeShellMouseDownIntent({
            ...idle, target: fakeEl({ closestToken: '.connector' }),
        }).type).toBe('pass');
        expect(resolveNodeShellMouseDownIntent(idle).type).toBe('drag');
    });

    it('starts long-press on editable fields, not portal sliders or text-editing', () => {
        expect(resolveNodeShellMouseDownCaptureIntent({
            button: 0, nodeDragBlocked: false, target: fakeEl({ tag: 'TEXTAREA' }),
            nodeType: 'custom-agent', shiftKey: false, agentBlankTextarea: null,
        }).type).toBe('long-press');
        expect(resolveNodeShellMouseDownCaptureIntent({
            button: 0, nodeDragBlocked: false,
            target: fakeEl({ closestToken: '[data-gen-node-portal-dropdown]' }),
            nodeType: 'gen-image', shiftKey: false, agentBlankTextarea: null,
        }).type).toBe('ignore');
        const ta = fakeEl({ tag: 'TEXTAREA' }) as unknown as HTMLTextAreaElement;
        expect(resolveNodeShellMouseDownCaptureIntent({
            button: 0, nodeDragBlocked: false, target: fakeEl({}),
            nodeType: 'custom-agent', shiftKey: false, agentBlankTextarea: ta,
        })).toEqual({ type: 'agent-blank', textarea: ta });
    });
});
