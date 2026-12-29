import { afterEach, expect, it, vi } from 'vitest';
import { openCanvasAgentBackgroundDocument } from './canvasAgentBackgroundDocument';
import { persistProjectDelta } from '../projectPersistence/persistProjectDelta';
import { resetStudioCanvasBackgroundForTests } from '../generation/canvasGenerationBackground';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import { getProjectPayload } from '../../utils/projectStore';
import { remapLocalRefAssetsToCurrentCache } from '../../utils/projectLocalRefPersist';
import { readCanvasExternalImage } from './canvasExternalImage';

vi.mock('../../utils/projectStore', () => ({
    listProjects: async () => [{ id: 'unopened', name: '后台画布' }],
    getProjectPayload: vi.fn(async () => JSON.stringify({ __snapshotId: 'saved',
        nodes: [{ id: 'text', type: 'text-node', x: 0, y: 0, width: 200, height: 100, content: 'saved' }], connections: [] })),
    getProjectAutosavePatch: async () => null,
}));
vi.mock('../projectPersistence/persistProjectDelta', () => ({ persistProjectDelta: vi.fn(async () => {}) }));
vi.mock('../../utils/projectLocalRefPersist', async importOriginal => ({
    ...await importOriginal<typeof import('../../utils/projectLocalRefPersist')>(),
    remapLocalRefAssetsToCurrentCache: vi.fn(), applyStableLocalPreviewHints: async (nodes: unknown[]) => nodes,
}));
vi.mock('./canvasExternalImage', () => ({ readCanvasExternalImage: vi.fn() }));
afterEach(() => { resetStudioCanvasBackgroundForTests(); vi.restoreAllMocks(); });

it('loads and edits a saved canvas without any prior foreground binding or node rendering', async () => {
    const start = vi.fn();
    const document = await openCanvasAgentBackgroundDocument('unopened', {
        snapshot: input => ({ ...input, stateVersion: 1 }) as unknown as SafeCanvasAgentState,
        start, assertWritable: () => {}, historyRef: { current: [] },
    });
    expect(document.state()).toMatchObject({ projectId: 'unopened', projectName: '后台画布', nodes: [{ id: 'text', content: 'saved' }] });
    expect(await document.execute({ action: 'write_text', payload: { nodeId: 'text', text: '后台修改' } }, {})).toMatchObject({ ok: true });
    expect(persistProjectDelta).toHaveBeenCalledWith(expect.objectContaining({
        projectId: 'unopened', baseSnapshotId: 'saved',
        delta: expect.objectContaining({ upserts: [expect.objectContaining({ id: 'text', content: '后台修改' })] }),
    }));
    expect(start).not.toHaveBeenCalled();
    await expect(openCanvasAgentBackgroundDocument('missing', {
        snapshot: () => document.state(), start, assertWritable: () => {}, historyRef: { current: [] },
    })).rejects.toThrow('project_not_found');
});

it('hydrates only the requested node and releases owned URLs even if reading fails', async () => {
    const data = 'data:image/png;base64,aW1hZ2U=';
    vi.mocked(getProjectPayload).mockResolvedValueOnce(JSON.stringify({ nodes: [
        { id: 'image', type: 'input-image', content: data, settings: { _assetId: 'wanted' } },
        { id: 'other', type: 'input-image', content: data },
    ], connections: [], unrelatedMedia: data, assetIdToLocalPath: { wanted: 'wanted.png', unrelated: 'other.png' } }));
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const document = await openCanvasAgentBackgroundDocument('unopened', {
        snapshot: input => input as unknown as SafeCanvasAgentState, start: vi.fn(), assertWritable: () => {}, historyRef: { current: [] },
    });
    vi.mocked(readCanvasExternalImage).mockRejectedValueOnce(new Error('image_decode_failed'));
    await expect(document.image('image')).rejects.toThrow('image_decode_failed');
    const payload = vi.mocked(remapLocalRefAssetsToCurrentCache).mock.calls.at(-1)![0]!;
    expect(payload).toMatchObject({ assetIdToLocalPath: { wanted: 'wanted.png' } });
    expect(JSON.stringify(payload)).not.toContain('unrelated');
    const nodes = vi.mocked(readCanvasExternalImage).mock.calls.at(-1)![1];
    expect(nodes).toHaveLength(1);
    expect(nodes[0].id).toBe('image');
    expect(revoke).toHaveBeenCalledExactlyOnceWith(nodes[0].content);
});
