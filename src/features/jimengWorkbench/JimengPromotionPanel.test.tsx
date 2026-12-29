import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
const hooks = vi.hoisted(() => ({ states: [] as any[], refs: [] as any[], stateIndex: 0, refIndex: 0, effects: [] as Array<() => any>, collect: true }));
const mocks = vi.hoisted(() => ({ blob: vi.fn(), metadata: vi.fn(), persist: vi.fn() }));
vi.mock('react', async original => ({ ...await original<typeof import('react')>(),
    useState: (initial: any) => {
        const index = hooks.stateIndex++;
        if (!(index in hooks.states)) hooks.states[index] = typeof initial === 'function' ? initial() : initial;
        return [hooks.states[index], (value: any) => { hooks.states[index] = typeof value === 'function' ? value(hooks.states[index]) : value; }];
    },
    useRef: (initial: any) => hooks.refs[hooks.refIndex++] ??= { current: initial },
    useEffect: (effect: () => any) => { if (hooks.collect) hooks.effects.push(effect); },
}));
vi.mock('../../hooks/useApplyCanvasLockedUiScale', () => ({ useApplyCanvasLockedUiScale: () => {} }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: mocks.blob }));
vi.mock('../../utils/image', () => ({ getVideoMetadata: mocks.metadata }));
vi.mock('../videoDepth/convertDepthVideo', () => ({ persistDepthVideoForInputImage: mocks.persist }));
import JimengPromotionPanel from './JimengPromotionPanel';
import { savePromotionJob } from './jimengPromotion';
import { createGenerationDocumentSession } from '../../app/generation/generationDocumentSession';

function elements(tree: any): any[] {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(elements);
    return [tree, ...elements(tree.props?.children)];
}
const taskId = 'canvas-generation:video:00000000-0000-4000-8000-000000000001:00000000-0000-4000-8000-000000000002';
const sourceNode = { id: 'sample', type: 'gen-video', x: 10, y: 20, width: 300, height: 180, nodeName: '样片' } as CanvasNode;
let nodes: CanvasNode[], connections: Connection[];
let props: Parameters<typeof JimengPromotionPanel>[0];
function render() { hooks.stateIndex = 0; hooks.refIndex = 0; return JimengPromotionPanel(props); }
function confirm() { elements(render()).find(element => element.props?.className === 'jm-interpolation-confirm').props.onClick(); }

beforeEach(() => {
    vi.resetAllMocks(); hooks.states = []; hooks.refs = []; hooks.effects = []; hooks.collect = true;
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    mocks.blob.mockResolvedValue(new Blob(['formal'], { type: 'video/mp4' }));
    mocks.metadata.mockResolvedValue({ w: 1920, h: 1080, duration: 5 });
    mocks.persist.mockResolvedValue({ content: 'asset:formal', settings: { _assetId: 'formal' }, videoPosterUrl: 'asset:poster' });
    savePromotionJob(taskId, { accountId: 123, label: '样片转正', kind: 'video', phase: 'succeeded', urls: ['/output/formal.mp4'],
        request: { action: 'promote', projectId: 'original-project', nodeId: 'node_abcdef1234', submitId: 'saved-submit', resolution: '1080p' } });
    const documentSession = createGenerationDocumentSession(); documentSession.commit('canvas-a', false);
    nodes = [sourceNode]; connections = [];
    props = { sourceNode, taskId, documentSession, generateId: vi.fn(() => 'formal-node'), onClose: vi.fn(),
        setNodes: next => { nodes = typeof next === 'function' ? next(nodes) : next; },
        setConnections: next => { connections = typeof next === 'function' ? next(connections) : next; } };
    render(); for (const effect of hooks.effects) effect(); hooks.collect = false;
});

it('adds the persisted formal video beside the sample once and keeps its resolution, duration, poster and connection', async () => {
    confirm();
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    expect(nodes).toHaveLength(2);
    expect(nodes[1]).toMatchObject({ id: 'formal-node', type: 'input-image', nodeName: '样片_正片', x: 334, y: 20,
        content: 'asset:formal', videoPosterUrl: 'asset:poster', settings: { mediaType: 'video', _assetId: 'formal' } });
    expect(mocks.persist).toHaveBeenCalledWith(expect.any(Blob), expect.objectContaining({ extraSettings: { sourceNodeId: 'sample', videoDuration: 5, resolution: '1080p' } }));
    expect(connections).toEqual([{ id: 'jimeng-promotion-formal-node', from: 'sample', to: 'formal-node' }]);
    confirm();
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(2));
    expect(nodes).toHaveLength(2); expect(connections).toHaveLength(1);
    expect(props.generateId).toHaveBeenCalledTimes(1);
});

it('stops result persistence and canvas writes when the document changes during download', async () => {
    let finish!: (blob: Blob) => void;
    mocks.blob.mockImplementationOnce(() => new Promise<Blob>(resolve => { finish = resolve; }));
    confirm();
    await vi.waitFor(() => expect(mocks.blob).toHaveBeenCalled());
    props.documentSession!.commit('canvas-b', false);
    finish(new Blob(['formal']));
    await vi.waitFor(() => expect(elements(render()).some(element => element.props?.role === 'alert')).toBe(true));
    expect(mocks.persist).not.toHaveBeenCalled();
    expect(nodes).toEqual([sourceNode]); expect(connections).toEqual([]);
    expect(props.onClose).not.toHaveBeenCalled();
});
