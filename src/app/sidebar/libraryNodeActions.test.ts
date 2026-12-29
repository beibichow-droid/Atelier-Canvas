import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLibraryNodeActions, type LibraryNodeBindings } from './libraryNodeActions';
import type { CanvasNode, KlingSubject, RhAppLibraryItem } from '../../types';
import { MINIMAX_H3_RH_WORKFLOW_ID } from '../../config/minimaxH3RunningHub';
import { syncMirroredCanvasSelectedNodeIds } from '../../utils/canvasSelectionGuard';

vi.mock('../../utils/nodeFactory', () => ({ getNodeDefaultSize: () => ({ w: 200, h: 100 }), createNode: (id: string, type: string, x: number, y: number, name: string, settings: object) => ({ id, type, x, y, width: 200, height: 100, name, settings }) }));
vi.mock('../../utils/canvasSelectionGuard', () => ({ syncMirroredCanvasSelectedNodeIds: vi.fn() }));
const node = (id: string, type = 'rh-app', settings: object = {}): CanvasNode => ({ id, type, x: 1, y: 2, width: 200, height: 100, settings } as CanvasNode);
const item = (extra: Partial<RhAppLibraryItem> = {}): RhAppLibraryItem => ({ id: 'lib', webappId: 'app1', webappName: 'App', covers: [], createdAt: 1, ...extra });
const subject = { id: 's1', name: 'Subject' } as KlingSubject;
function setup() {
    const bindings: LibraryNodeBindings = {
        nodes: [], selectedNodeId: null, klingSubjectLibrary: [subject], updateNode: vi.fn(),
        viewRef: { current: { x: 100, y: 50, zoom: 2 } }, canvasInnerViewport: { width: 1000, height: 600 },
        generateId: vi.fn(() => 'new'), setNodes: vi.fn(next => { bindings.nodes = typeof next === 'function' ? next(bindings.nodes) : next; }),
        setSelectedNodeId: vi.fn(), setSelectedNodeIds: vi.fn(), selectedNodeIdsRef: { current: new Set() }, toastSuccess: vi.fn(), toastError: vi.fn(),
    };
    return { bindings, actions: createLibraryNodeActions(() => bindings) };
}
beforeEach(() => vi.clearAllMocks());
describe('RH library node actions', () => {
    for (const type of ['app', 'workflow'] as const) it(`fills selected matching ${type}, preserving unrelated settings`, () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('a', type === 'app' ? 'rh-app' : 'rh-comfy', { prompt: 'keep', seed: 9 })]; b.selectedNodeId = 'a';
        actions.fillRhNode(item({ type, customName: 'Custom', rhParamValues: { p: 'value' }, comfyRawWorkflowJson: '{}', rhComfyUploadPreviews: { p: 'preview' } }));
        const settings = vi.mocked(b.updateNode).mock.calls[0][1].settings!;
        expect(settings).toMatchObject({ prompt: 'keep', seed: 9, [type === 'app' ? 'webappId' : 'workflowId']: 'app1' });
        expect(settings[type === 'app' ? 'rhParamValues' : 'rhComfyParamValues']).toEqual({ p: 'value' });
        if (type === 'workflow') expect(settings.rhComfyUploadPreviews).toEqual({ p: 'preview' });
        else expect(settings.webappName).toBe('Custom');
        expect(b.setNodes).not.toHaveBeenCalled(); expect(b.generateId).not.toHaveBeenCalled();
    });
    for (const overseas of [undefined, false, true]) it(`preserves MiniMax overseas override ${overseas}`, () => {
        const { bindings: b, actions } = setup(); actions.fillRhNode(item({ type: 'workflow', webappId: MINIMAX_H3_RH_WORKFLOW_ID, rhUseOverseas: overseas }));
        expect(b.nodes[0].settings?.rhUseOverseas).toBe(overseas ?? true);
    });
    it('creates at current world-space viewport center and synchronizes all selection mirrors', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('old', 'input-image')]; b.selectedNodeId = 'old';
        actions.fillRhNode(item());
        expect(b.nodes).toHaveLength(2); expect(b.nodes[1]).toMatchObject({ id: 'new', type: 'rh-app', x: 100, y: 75 });
        expect(b.setSelectedNodeId).toHaveBeenCalledWith('new'); expect(b.setSelectedNodeIds).toHaveBeenCalledWith(new Set(['new']));
        expect(b.selectedNodeIdsRef.current).toEqual(new Set(['new'])); expect(syncMirroredCanvasSelectedNodeIds).toHaveBeenCalledWith(new Set(['new']));
    });
    it('reads latest bindings and uses safe nonpositive zoom fallback', () => {
        const { bindings: b, actions } = setup(); b.viewRef.current = { x: 0, y: 0, zoom: 0 }; b.canvasInnerViewport = { width: 600, height: 400 };
        actions.fillRhNode(item()); expect(b.nodes[0]).toMatchObject({ x: 200, y: 150 });
        b.selectedNodeId = 'new'; actions.fillRhNode(item({ webappId: 'second' })); expect(b.updateNode).toHaveBeenCalledWith('new', expect.objectContaining({ settings: expect.objectContaining({ webappId: 'second' }) }));
    });
    it('a queued insertion preserves concurrent nodes and allocates ID outside updater', () => {
        const { bindings: b, actions } = setup(); let queued: Parameters<LibraryNodeBindings['setNodes']>[0]; b.setNodes = next => { queued = next; };
        actions.fillRhNode(item()); const concurrent = [node('concurrent')]; const next = queued as (nodes: CanvasNode[]) => CanvasNode[];
        expect(next(concurrent).map(value => value.id)).toEqual(['concurrent', 'new']); next(concurrent); expect(b.generateId).toHaveBeenCalledTimes(1);
    });
});
describe('Kling subject node actions', () => {
    it('adds to selected supported node without losing settings', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('a', 'gen-video', { model: 'kling-v3', klingSubjects: ['old'], prompt: 'keep' })]; b.selectedNodeId = 'a';
        actions.sendKlingSubject('s1'); expect(b.updateNode).toHaveBeenCalledWith('a', { settings: { model: 'kling-v3', klingSubjects: ['old', 's1'], prompt: 'keep' } });
    });
    it('without a selection uses first supported node', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('wrong'), node('right', 'gen-video', { model: 'kling-v3' })]; actions.sendKlingSubject('s1'); expect(b.updateNode).toHaveBeenCalledWith('right', expect.anything());
    });
    it('preserves explicit incompatible selection behavior instead of modifying another node', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('wrong'), node('right', 'gen-video', { model: 'kling-v3' })]; b.selectedNodeId = 'wrong'; actions.sendKlingSubject('s1'); expect(b.updateNode).not.toHaveBeenCalled(); expect(b.toastError).toHaveBeenCalled();
    });
    it('rejects duplicates before reporting the size cap', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('a', 'gen-video', { model: 'kling-v3', klingSubjects: ['s1'] })]; actions.sendKlingSubject('s1'); expect(b.toastError).toHaveBeenCalledWith('该主体已添加到节点'); expect(b.updateNode).not.toHaveBeenCalled();
    });
    it('enforces seven-subject cap', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('a', 'gen-video', { model: 'kling-v3', klingSubjects: Array.from({ length: 7 }, (_, i) => `old${i}`) })]; actions.sendKlingSubject('s1'); expect(b.toastError).toHaveBeenCalledWith('最多只能添加 7 个主体'); expect(b.updateNode).not.toHaveBeenCalled();
    });
    it('missing library entry remains a no-op with a valid target', () => {
        const { bindings: b, actions } = setup(); b.nodes = [node('a', 'gen-video', { model: 'kling-v3' })]; actions.sendKlingSubject('missing'); expect(b.updateNode).not.toHaveBeenCalled(); expect(b.toastSuccess).not.toHaveBeenCalled();
    });
});
