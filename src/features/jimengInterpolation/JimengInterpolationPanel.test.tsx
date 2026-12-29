import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
vi.mock('react', async original => ({
    ...await original<object>(),
    useState: (initial: any) => [typeof initial === 'function' ? initial() : initial, vi.fn()],
    useRef: (initial: any) => ({ current: initial }), useEffect: vi.fn(),
}));
vi.mock('../../hooks/useApplyCanvasLockedUiScale', () => ({ useApplyCanvasLockedUiScale: vi.fn() }));
vi.mock('../../utils/jimengCanvasAccount', () => ({ requestJimengCanvasAccount: vi.fn(async () => ({ userId: 123 })) }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn(async () => new Blob(['result'])) }));
vi.mock('../../utils/image', () => ({ getVideoMetadata: vi.fn(async () => ({ duration: 8, w: 1280, h: 720 })) }));
vi.mock('../videoDepth/convertDepthVideo', () => ({ persistDepthVideoForInputImage: vi.fn() }));
import Panel from './JimengInterpolationPanel';
import { interpolationSourceKey, saveInterpolationJob } from './jimengInterpolation';
import { persistDepthVideoForInputImage } from '../videoDepth/convertDepthVideo';

const source = { id: 'source', type: 'gen-video', nodeName: '测试视频', content: 'original.mp4', x: 20, y: 30, width: 320, height: 180 } as CanvasNode;
function elements(tree: any): any[] {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(elements);
    return [tree, ...elements(tree.props?.children)];
}
beforeEach(() => {
    vi.clearAllMocks();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    saveInterpolationJob(`${interpolationSourceKey(source, 'doc', '')}:60`, {
        request: { action: 'interpolate', projectId: 'jimeng-project', submitId: 'original-submit', fps: '60' },
        accountId: 123, importId: 'import', importing: false, label: '补帧', kind: 'video', phase: 'succeeded', urls: ['/output/result.mp4'],
    });
    vi.mocked(persistDepthVideoForInputImage).mockResolvedValue({ content: 'asset:result', settings: { _contentAssetId: 'persisted-result' } });
});

it('adds one connected video result with a persistent asset and retains the original across recovery clicks', async () => {
    let nodes = [source], connections: Connection[] = [];
    const onClose = vi.fn();
    const props = { sourceNode: source, videoUrl: 'original.mp4', generateId: () => 'result',
        setNodes: (update: any) => { nodes = update(nodes); }, setConnections: (update: any) => { connections = update(connections); },
        documentSession: { current: () => ({ projectId: 'doc' }), lease: () => ({ isCurrent: () => true }) } as any, onClose };
    for (let attempt = 0; attempt < 2; attempt++) {
        const confirm = elements(Panel(props)).find(el => el.props?.className === 'jm-interpolation-confirm');
        confirm.props.onClick();
        await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(attempt + 1));
    }
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toBe(source);
    expect(nodes[1]).toMatchObject({ id: 'result', type: 'input-image', nodeName: '测试视频_补帧', x: 364, y: 30,
        content: 'asset:result', settings: { _contentAssetId: 'persisted-result', mediaType: 'video' } });
    expect(persistDepthVideoForInputImage).toHaveBeenCalledWith(expect.any(Blob), expect.objectContaining({ extraSettings: { sourceNodeId: 'source', jimengInterpolationFps: 60, videoDuration: 8 } }));
    expect(connections).toEqual([{ id: 'jimeng-interpolation-result', from: 'source', to: 'result' }]);
});

it('does not write a completed result into a different canvas after persistence finishes', async () => {
    let current = true;
    vi.mocked(persistDepthVideoForInputImage).mockImplementation(async () => { current = false; return { content: 'asset:result', settings: {} }; });
    const setNodes = vi.fn(), setConnections = vi.fn(), onClose = vi.fn();
    const tree = Panel({ sourceNode: source, videoUrl: 'original.mp4', generateId: () => 'result', setNodes, setConnections, onClose,
        documentSession: { current: () => ({ projectId: 'doc' }), lease: () => ({ isCurrent: () => current }) } as any });
    elements(tree).find(el => el.props?.className === 'jm-interpolation-confirm').props.onClick();
    await vi.waitFor(() => expect(persistDepthVideoForInputImage).toHaveBeenCalledOnce());
    expect(setNodes).not.toHaveBeenCalled();
    expect(setConnections).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
});
