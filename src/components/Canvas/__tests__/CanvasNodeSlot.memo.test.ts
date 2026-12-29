import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createCanvasNodeDocumentProjection } from '../../../app/nodeServices/canvasNodeDocumentProjection';
import {
    areCanvasNodeSlotPropsEqual,
    type CanvasNodeSlotProps,
} from '../CanvasNodeSlot';

const node = { id: 'node-1', type: 'gen-image' } as CanvasNode;
const nodeDocument = createCanvasNodeDocumentProjection();
nodeDocument.publish([node]);
nodeDocument.flush();
const epoch = {};
const library = [{ id: 'prompt-1', name: '常用', prompt: 'test' }];
const viewportState = {
    isNodeDragging: false,
    boxSelectGroupDragging: false,
    mediaContentInView: true,
    canvasStrictInView: true,
    panPaintKeep: true,
    denseOverviewActive: false,
};

const props = (overrides: Partial<CanvasNodeSlotProps> = {}): CanvasNodeSlotProps => ({
    nodeId: node.id,
    nodeDocument,
    epoch,
    nodeDirtyVersion: 0,
    isSelected: false,
    nodeQuality: 'medium',
    isVisible: true,
    viewportState,
    groupId: null,
    isInGroup: false,
    isPreviewCollapsed: false,
    promptLibraryState: library,
    promptLibraryCollapsedState: false,
    promptLibraryFormState: null,
    render: () => null,
    ...overrides,
});

describe('CanvasNodeSlot memo boundary', () => {
    it('invalidates only the source whose focus analysis list changes', () => {
        const list: unknown[] = [], stable = props({ focusEditAnalysisState: list });
        expect(areCanvasNodeSlotPropsEqual(stable, { ...stable, focusEditAnalysisState: list })).toBe(true);
        expect(areCanvasNodeSlotPropsEqual(stable, { ...stable, focusEditAnalysisState: [] })).toBe(false);
        expect(areCanvasNodeSlotPropsEqual(props(), props())).toBe(true);
    });
    it('ignores a recreated render callback when scoped inputs are stable', () => {
        expect(areCanvasNodeSlotPropsEqual(props(), props({ render: () => null }))).toBe(true);
    });

    it('invalidates only when a node-scoped group signal changes', () => {
        expect(areCanvasNodeSlotPropsEqual(props(), props({ groupId: 'group-1' }))).toBe(false);
        expect(areCanvasNodeSlotPropsEqual(props(), props({ isInGroup: true }))).toBe(false);
        expect(areCanvasNodeSlotPropsEqual(props(), props({ isPreviewCollapsed: true }))).toBe(false);
    });

    it('invalidates only the node whose viewport quality or visibility changes', () => {
        expect(areCanvasNodeSlotPropsEqual(props(), props({ nodeQuality: 'low' }))).toBe(false);
        expect(areCanvasNodeSlotPropsEqual(props(), props({ isVisible: false }))).toBe(false);
        expect(
            areCanvasNodeSlotPropsEqual(
                props(),
                props({
                    viewportState: { ...viewportState, mediaContentInView: false },
                }),
            ),
        ).toBe(false);
    });

    it('ignores a recreated viewport state object when its node flags are unchanged', () => {
        expect(
            areCanvasNodeSlotPropsEqual(
                props(),
                props({ viewportState: { ...viewportState } }),
            ),
        ).toBe(true);
    });

    it('invalidates prompt consumers for library and active editor state changes', () => {
        expect(
            areCanvasNodeSlotPropsEqual(
                props(),
                props({ promptLibraryState: [...library] }),
            ),
        ).toBe(false);
        expect(
            areCanvasNodeSlotPropsEqual(
                props(),
                props({ promptLibraryCollapsedState: true }),
            ),
        ).toBe(false);
        expect(
            areCanvasNodeSlotPropsEqual(
                props(),
                props({ promptLibraryFormState: { name: '新名称', prompt: '' } }),
            ),
        ).toBe(false);
    });
});
