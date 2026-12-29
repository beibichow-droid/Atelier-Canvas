import { describe, expect, it } from 'vitest';
import { areCanvasNodeWrapperPropsEqual as equal } from '../areCanvasNodeWrapperPropsEqual';
import type { CanvasNodeWrapperProps } from '../canvasNodeWrapperTypes';
const noop = () => {};
const base: CanvasNodeWrapperProps = {
    node: { id: 'n', type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: 'image', settings: {} },
    isSelected: false, isNodeDragging: false, isConnected: false, isDark: false,
    view: { x: 0, y: 0, zoom: 1 }, connectingSource: null, children: null,
    onNodeMouseDown: noop, onNodeMouseUp: noop, onDeleteNode: noop, onStartResize: noop,
    onStartConnectFromOutput: noop, onStartConnectFromInput: noop, onConnectToInput: noop, onConnectToOutput: noop,
};
describe('node shell refresh boundaries', () => {
    it.each(['isCanvasPanning', 'isNodeDragging'] as const)('gallery ownership penetrates %s freeze', key => {
        const generationVersions = ['a', 'b'].map(id => ({ id, content: `https://example.com/${id}.png` }));
        const prev: CanvasNodeWrapperProps = { ...base, [key]: true, node: { ...base.node, type: 'gen-image',
            settings: { compactResultsExpanded: true, generationVersions } } };
        const collapsed = { ...prev, node: { ...prev.node, settings: { ...prev.node.settings, compactResultsExpanded: false } } };
        expect(equal(prev, collapsed)).toBe(false);
        expect(equal(collapsed, prev)).toBe(false);
        expect(equal(prev, { ...prev, node: { ...prev.node, settings: { ...prev.node.settings, generationVersions: generationVersions.slice(0, 1) } } })).toBe(false);
    });
    it('ignores unrelated child elements and view translation', () => {
        expect(equal(base, { ...base, children: 'new element', view: { x: 30, y: 20, zoom: 1 } })).toBe(true);
    });
    it.each(['nodeDirtyVersion', 'connectionSignature', 'promptLibraryState', 'modelConfigState'] as const)('refreshes %s independently', key => {
        expect(equal(base, { ...base, [key]: key === 'nodeDirtyVersion' ? 1 : 'changed' })).toBe(false);
    });
    it.each(['isCanvasPanning', 'isNodeDragging'] as const)('global drawing changes penetrate %s freeze', key => {
        const prev = { ...base, [key]: true, globalCanvasDoodleBrushOrEraser: false };
        expect(equal(prev, { ...prev, globalCanvasDoodleBrushOrEraser: true })).toBe(false);
    });
    it.each(['isCanvasPanning', 'isNodeDragging'] as const)('crop and tool ownership penetrate %s freeze', key => {
        const prev = { ...base, [key]: true };
        expect(equal(prev, { ...prev, cropSelectModeActive: true })).toBe(false);
        expect(equal(prev, { ...prev, doodleDrawingNodeId: 'n' })).toBe(false);
    });
    it('allows drag commit coordinates and drag end', () => {
        const prev = { ...base, isNodeDragging: true };
        expect(equal(prev, { ...prev, node: { ...prev.node, x: 50 } })).toBe(false);
        expect(equal(prev, base)).toBe(false);
    });
    it('does not refresh bystander shells when another node starts a wire', () => {
        expect(equal(base, { ...base, connectingSource: 'other-node' })).toBe(true);
        expect(equal(base, { ...base, connectingTarget: 'other-node' })).toBe(true);
        expect(equal(base, { ...base, multiConnectingSourceIds: ['other-node'] })).toBe(true);
    });
    it('refreshes the wire endpoint shell so its plus can hide', () => {
        expect(equal(base, { ...base, connectingSource: 'n' })).toBe(false);
        expect(equal(base, { ...base, connectingTarget: 'n' })).toBe(false);
        expect(equal(base, { ...base, multiConnectingSourceIds: ['n'] })).toBe(false);
    });
    it('lets video drag light-shell flag penetrate drag freeze', () => {
        const prev = { ...base, isNodeDragging: true, boxSelectLightShell: false };
        expect(equal(prev, { ...prev, boxSelectLightShell: true })).toBe(false);
    });
});
