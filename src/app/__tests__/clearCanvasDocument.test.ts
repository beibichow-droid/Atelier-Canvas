import { describe, expect, it, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createClearCanvasDocument, type ClearCanvasRuntime, type CanvasDocumentPorts } from '../projectLifecycle/clearCanvasDocument';
import { resetCanvasInteraction, type CanvasInteractionReset } from '../projectLifecycle/canvasInteractionReset';
import { guardGenerationNodeSetter } from '../generation/generationNodeWriteTypes';

function setup() {
    const document = createGenerationDocumentSession(); document.commit(null, false);
    const collections = Object.fromEntries(['nodes', 'connections', 'groups', 'canvasTextBoxes', 'canvasDoodleStrokes']
        .map((key) => [key, { ref: { current: [{ id: key }] }, set: vi.fn() }])) as unknown as CanvasDocumentPorts;
    const timers: Array<() => void> = [];
    const r: ClearCanvasRuntime = { document, projectIdRef: { current: null }, collections,
        viewport: { width: 1000, height: 600 }, clearProjectIdentity: vi.fn(), discardPending: vi.fn(),
        detachGeneration: vi.fn(), clearProduction: vi.fn(), releaseResources: vi.fn(), commitView: vi.fn(),
        resetInteraction: vi.fn(), resetName: vi.fn(), focusName: vi.fn(), markClean: vi.fn(), notify: vi.fn(),
        schedule: (fn) => { timers.push(fn); return timers.length; }, cancel: vi.fn() };
    return { r, timers, controller: createClearCanvasDocument(() => r) };
}
describe('clear/new canvas document transaction', () => {
    it('invalidates an old unnamed document before publishing the empty collections', () => {
        const s = setup(), old = s.r.document.lease();
        for (const port of Object.values(s.r.collections)) vi.mocked(port.set).mockImplementation(() => {
            expect(old.isCurrent()).toBe(false);
            expect(s.r.document.current().ready).toBe(false);
            expect(Object.values(s.r.collections).every((p) => p.ref.current.length === 0)).toBe(true);
        });
        s.controller.clear();
        expect(s.r.document.current()).toMatchObject({ projectId: null, ready: true });
        expect(s.r.detachGeneration).toHaveBeenCalledWith(['nodes']);
        for (const port of Object.values(s.r.collections)) expect(port.set).toHaveBeenCalledWith([]);
    });
    it('keeps old generation callbacks from reviving nodes after null → null replacement', () => {
        const s = setup(), write = vi.fn(), lease = s.r.document.lease();
        const oldWrite = guardGenerationNodeSetter(write, lease.isCurrent);
        s.controller.clear(); oldWrite((nodes) => nodes);
        expect(write).not.toHaveBeenCalled();
    });
    it('clears the old project checkpoint and synchronizes the shared ID before notification', () => {
        const s = setup(); s.r.document.commit('old', false); s.r.projectIdRef.current = 'old';
        const seen: unknown[] = [];
        s.r.document.subscribe(() => seen.push([s.r.projectIdRef.current, s.r.document.current().projectId]));
        s.controller.clear();
        expect(s.r.clearProduction).toHaveBeenCalledWith('old');
        expect(seen).toEqual([[null, null], [null, null]]);
    });
    it('centers the world origin using the latest inner viewport and marks only empty collections clean', () => {
        const s = setup(); s.r.viewport = { width: 1200, height: 800 };
        vi.mocked(s.r.markClean).mockImplementation(() => {
            expect(Object.values(s.r.collections).every((p) => p.ref.current.length === 0)).toBe(true);
        });
        s.controller.clear();
        expect(s.r.commitView).toHaveBeenCalledWith({ x: 600, y: 400, zoom: 1 });
        expect(s.r.markClean).toHaveBeenCalledOnce(); expect(s.r.resetInteraction).toHaveBeenCalledOnce();
    });
    it('preserves plain clear and new-canvas naming options, including silent notification', () => {
        const s = setup(); s.controller.clear();
        expect(s.r.resetName).toHaveBeenCalledWith(false); expect(s.r.notify).toHaveBeenCalledWith('画布已清空');
        s.controller.clear({ focusNameEdit: true, toastMessage: null });
        expect(s.r.resetName).toHaveBeenLastCalledWith(true); expect(s.r.notify).toHaveBeenCalledOnce();
        s.timers[0](); expect(s.r.focusName).toHaveBeenCalledOnce();
    });
    it('does not focus another project when a new-canvas timer fires late', () => {
        const s = setup(); s.controller.clear({ focusNameEdit: true });
        s.r.document.commit('other', false); s.timers[0](); expect(s.r.focusName).not.toHaveBeenCalled();
    });
    it('repeated clear and unmount cancel pending focus timers', () => {
        const s = setup(); s.controller.clear({ focusNameEdit: true }); s.controller.clear({ focusNameEdit: true });
        expect(s.r.cancel).toHaveBeenCalledWith(1); s.controller.dispose(); expect(s.r.cancel).toHaveBeenCalledWith(2);
    });
    it('resets all existing interaction channels without touching a document/history setter', () => {
        const names = ['setSelectedNodeId', 'setSelectedNodeIds', 'setSelectedConnectionId', 'clearConnectionDial',
            'setEditingCanvasTextId', 'setSelectedCanvasTextId', 'setSelectedDoodleIds',
            'setMultiConnectingSourceIds', 'setMultiConnectingTargetIds', 'clearBatchConnectionCandidate',
            'setCropSelectModeNodeId', 'setSelectionBox', 'setIsSelecting',
            'setConnectingSource', 'setConnectingTarget', 'setConnectingInputType', 'setActiveTool',
            'setAlignPanelOpen', 'setLightboxOpen', 'setLightboxItem'];
        const bindings = Object.fromEntries(names.map((name) => [name, vi.fn()])) as unknown as CanvasInteractionReset;
        resetCanvasInteraction(bindings);
        for (const setter of Object.values(bindings)) expect(setter).toHaveBeenCalledOnce();
        expect(bindings.setActiveTool).toHaveBeenCalledWith('select');
        expect(bindings.setSelectedNodeIds).toHaveBeenCalledWith(new Set());
        expect(bindings.setConnectingInputType).toHaveBeenCalledWith(null);
        expect(bindings.setLightboxOpen).toHaveBeenCalledWith(false);
    });
});
