import { expect, it } from 'vitest';
import {
    findNodeWrapperUnderPoint,
    hasLeftoverCanvasNodeHitBlockers,
    isCanvasPanHitShieldTarget,
    resolveCanvasBlankPointerDown,
    shouldIgnoreCanvasBlankPointerEarly,
    shouldProbeMissedNodeUnderBlankPointer,
    shouldRedispatchRecoveredBlankPointer,
} from './canvasBlankPointerDown';

const base = {
    button: 0,
    ctrlOrMeta: false,
    compactRefPickActive: false,
    overRefPickBlock: false,
    overGenPrompt: false,
    overInteractive: false,
    overFormControl: false,
    overNode: false,
    overConnector: false,
    overImageReorder: false,
    isDraggingGroup: false,
    isResizingGroup: false,
    isDraggingSelectionBounds: false,
    overBoxSelectHandle: false,
    insideBoxSelection: false,
    overGroupUi: false,
    overGroupEmptyBlock: false,
    groupIdAtEmpty: null as string | null,
    hadSelection: false,
};

it('redispatches recovered presses only onto a missed node', () => {
    const recovered = {} as HTMLElement;
    expect(shouldRedispatchRecoveredBlankPointer({
        recoveredNode: recovered,
        originalNode: null,
        canvasContainsRecovered: true,
    })).toBe(true);
    expect(shouldRedispatchRecoveredBlankPointer({
        recoveredNode: recovered,
        originalNode: recovered,
        canvasContainsRecovered: true,
    })).toBe(false);
});

it('treats live zooming as a leftover node-hit blocker', () => {
    expect(hasLeftoverCanvasNodeHitBlockers({
        panPending: false,
        panningClass: false,
        localPanningClass: false,
        viewportInteractingClass: false,
        zooming: true,
    })).toBe(true);
    expect(hasLeftoverCanvasNodeHitBlockers({
        panPending: false,
        panningClass: false,
        localPanningClass: false,
        viewportInteractingClass: true,
        zooming: false,
    })).toBe(true);
    expect(hasLeftoverCanvasNodeHitBlockers({
        panPending: false,
        panningClass: false,
        localPanningClass: false,
        viewportInteractingClass: false,
        zooming: false,
    })).toBe(false);
});

it('falls back to layout boxes when elementFromPoint misses after zoom', () => {
    const node = {
        className: 'node-wrapper',
        style: { pointerEvents: 'auto' },
        contains: () => false,
        getBoundingClientRect: () => ({ left: 10, top: 10, right: 110, bottom: 110 }),
        closest: (sel: string) => (sel === '.node-wrapper' ? node : null),
    };
    const root = {
        contains: (el: unknown) => el === node,
        querySelectorAll: (sel: string) => (sel === '.node-wrapper' ? [node] : []),
    };
    expect(findNodeWrapperUnderPoint(50, 50, root as unknown as ParentNode)).toEqual({
        target: node,
        node,
    });
    expect(findNodeWrapperUnderPoint(200, 200, root as unknown as ParentNode)).toBeNull();
    expect(findNodeWrapperUnderPoint(50, 50, root as unknown as ParentNode, { layoutFallback: false })).toBeNull();
});

it('probes under leftover pan blockers only when the original press missed a node', () => {
    expect(shouldProbeMissedNodeUnderBlankPointer({
        tokenMatch: false,
        fromShield: true,
        originalNode: false,
        leftoverBlockers: false,
    })).toBe(true);
    expect(shouldProbeMissedNodeUnderBlankPointer({
        tokenMatch: false,
        fromShield: false,
        originalNode: false,
        leftoverBlockers: true,
    })).toBe(true);
    expect(shouldProbeMissedNodeUnderBlankPointer({
        tokenMatch: true,
        fromShield: false,
        originalNode: false,
        leftoverBlockers: false,
    })).toBe(true);
    expect(shouldProbeMissedNodeUnderBlankPointer({
        tokenMatch: false,
        fromShield: true,
        originalNode: true,
        leftoverBlockers: true,
    })).toBe(false);
    expect(shouldProbeMissedNodeUnderBlankPointer({
        tokenMatch: false,
        fromShield: false,
        originalNode: false,
        leftoverBlockers: false,
    })).toBe(false);
});

it('recognizes the pan hit shield as the missed-node click target', () => {
    const shield = { id: 'canvas-pan-hit-shield', closest: () => null };
    const child = { id: '', closest: (sel: string) => sel === '#canvas-pan-hit-shield' ? shield : null };
    expect(isCanvasPanHitShieldTarget(shield)).toBe(true);
    expect(isCanvasPanHitShieldTarget(child)).toBe(true);
    expect(isCanvasPanHitShieldTarget({ id: 'canvas-bg', closest: () => null })).toBe(false);
    expect(isCanvasPanHitShieldTarget(null)).toBe(false);
});

it('ignores group-resize handles and in-node text selection before pan', () => {
    expect(shouldIgnoreCanvasBlankPointerEarly({
        overGroupResizeHandle: true,
        hasTextSelection: false,
        overNode: false,
    })).toBe(true);
    expect(shouldIgnoreCanvasBlankPointerEarly({
        overGroupResizeHandle: false,
        hasTextSelection: true,
        overNode: true,
    })).toBe(true);
    expect(shouldIgnoreCanvasBlankPointerEarly({
        overGroupResizeHandle: false,
        hasTextSelection: true,
        overNode: false,
    })).toBe(false);
});

it('lets a binding turn blank left-drag into marquee without stealing group drag', () => {
    expect(resolveCanvasBlankPointerDown({ ...base, blankLeftDrag: 'marquee' })).toEqual({ type: 'marquee' });
    expect(resolveCanvasBlankPointerDown({
        ...base,
        blankLeftDrag: 'marquee',
        groupIdAtEmpty: 'g1',
    })).toEqual({ type: 'group-drag', groupId: 'g1' });
    expect(resolveCanvasBlankPointerDown({
        ...base,
        ctrlOrMeta: true,
        marqueeOnModifier: false,
    }).type).toBe('pending-pan');
});

it('starts marquee on ctrl/cmd and pending pan on blank', () => {
    expect(resolveCanvasBlankPointerDown({ ...base, ctrlOrMeta: true })).toEqual({ type: 'marquee' });
    expect(resolveCanvasBlankPointerDown(base)).toEqual({
        type: 'pending-pan',
        clearNodes: false,
        clearGroups: true,
    });
});

it('does not clear nodes when the press is inside the selection box', () => {
    expect(resolveCanvasBlankPointerDown({
        ...base,
        hadSelection: true,
        insideBoxSelection: true,
    })).toEqual({
        type: 'pending-pan',
        clearNodes: false,
        clearGroups: true,
    });
    expect(resolveCanvasBlankPointerDown({
        ...base,
        hadSelection: true,
        insideBoxSelection: false,
    })).toEqual({
        type: 'pending-pan',
        clearNodes: true,
        clearGroups: true,
    });
});

it('routes box-drag and group-empty drag before pending pan', () => {
    expect(resolveCanvasBlankPointerDown({
        ...base,
        overBoxSelectHandle: true,
        insideBoxSelection: true,
    })).toEqual({ type: 'box-drag' });
    expect(resolveCanvasBlankPointerDown({
        ...base,
        overBoxSelectHandle: true,
        insideBoxSelection: false,
    }).type).toBe('pending-pan');
    expect(resolveCanvasBlankPointerDown({
        ...base,
        groupIdAtEmpty: 'g1',
    })).toEqual({ type: 'group-drag', groupId: 'g1' });
    expect(resolveCanvasBlankPointerDown({
        ...base,
        groupIdAtEmpty: 'g1',
        overGroupEmptyBlock: true,
    }).type).toBe('pending-pan');
});

it('lets compact-ref pick pan across nodes unless a blocked control is hit', () => {
    expect(resolveCanvasBlankPointerDown({
        ...base,
        compactRefPickActive: true,
        overNode: true,
    }).type).toBe('pending-pan');
    expect(resolveCanvasBlankPointerDown({
        ...base,
        compactRefPickActive: true,
        overNode: true,
        overRefPickBlock: true,
    }).type).toBe('ignore');
});

it('does not start pan on connector dots; edge-hit-path is not interactive', () => {
    expect(resolveCanvasBlankPointerDown({
        ...base,
        overConnector: true,
    }).type).toBe('ignore');
    expect(resolveCanvasBlankPointerDown(base).type).toBe('pending-pan');
});
