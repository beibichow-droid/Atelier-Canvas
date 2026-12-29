import { expect, it, vi } from 'vitest';
import { createPoseInsertCommand, type PoseInsertPorts } from './createPoseInsertCommand';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { deferred, imageNode } from '../../components/nodes/inputImage/media/__tests__/mediaFixture';
import type { PreparedPoseImage } from './poseImagePreparation';
function fixture() {
    const document = createGenerationDocumentSession(); document.replace('p', false);
    let nodes = [imageNode('existing')], selected: string | null = null, active = true;
    const work = deferred<PreparedPoseImage>(), writes: Array<() => void> = [];
    const ports: PoseInsertPorts = { document, active: () => active, view: { x: 100, y: 20, zoom: 2 },
        prepare: () => work.promise, generateId: vi.fn(() => 'pose'), error: vi.fn(),
        setNodes: update => writes.push(() => { nodes = typeof update === 'function' ? update(nodes) : update; }),
        select: update => writes.push(() => { selected = typeof update === 'function' ? update(selected) : update; }) };
    return { ports, work, command: createPoseInsertCommand(() => ports), get nodes() { return nodes; }, get selected() { return selected; },
        flush() { while (writes.length) writes.shift()!(); }, dispose() { active = false; }, add() { nodes = [...nodes, imageNode('concurrent')]; } };
}
it('pose insertion retains placement/name/assets and concurrent nodes, with ID allocation outside updater', async () => {
    const f = fixture(), work = f.command('blob:pose', '姿势'); f.add();
    f.work.resolve({ url: 'blob:cached', contentAssetId: 'asset', settingsExtras: { _assetId: 'asset' } }); await work; f.flush();
    expect(f.nodes).toHaveLength(3); expect(f.nodes[2]).toMatchObject({ id: 'pose', x: 110, y: 90, width: 320, height: 280, nodeName: '姿势', _contentAssetId: 'asset' });
    expect(f.selected).toBe('pose'); expect(f.ports.generateId).toHaveBeenCalledTimes(1);
});
it.each(['switch', 'reload', 'unmount'] as const)('%s suppresses preparation results and selection', async mode => {
    const f = fixture(), work = f.command('blob:pose', 'pose');
    if (mode === 'switch') f.ports.document.replace('other', false); if (mode === 'reload') f.ports.document.replace('p', false); if (mode === 'unmount') f.dispose();
    f.work.resolve({ url: 'blob:cached', settingsExtras: {} }); await work; f.flush(); expect(f.nodes).toHaveLength(1); expect(f.selected).toBeNull();
});
it('document replacement after enqueue still rejects node and selection writes', async () => {
    const f = fixture(), work = f.command('blob:pose', 'pose'); f.work.resolve({ url: 'blob:cached', settingsExtras: {} }); await work;
    f.ports.document.replace('other', false); f.flush(); expect(f.nodes).toHaveLength(1); expect(f.selected).toBeNull();
});
it('current preparation errors are reported once; stale errors are silent', async () => {
    const f = fixture(), work = f.command('blob:pose', 'pose'); f.work.reject(new Error('upload')); await work;
    expect(f.ports.error).toHaveBeenCalledWith('upload');
    const g = fixture(), stale = g.command('blob:pose', 'pose'); g.dispose(); g.work.reject(new Error('stale')); await stale;
    expect(g.ports.error).not.toHaveBeenCalled();
});

it.each(['video', 'audio'] as const)('Eagle %s insertion preserves the original media type', async mediaType => {
    const f = fixture();
    f.ports.prepare = vi.fn(async () => ({ url: 'blob:media', settingsExtras: { mediaType, _materialLibraryPath: 'E:/original' } }));
    await f.command('E:/original', 'Eagle 素材', mediaType); f.flush();
    expect(f.ports.prepare).toHaveBeenCalledWith('E:/original', 'Eagle 素材', mediaType);
    expect(f.nodes.at(-1)).toMatchObject({ content: 'blob:media', settings: { mediaType, _materialLibraryPath: 'E:/original' } });
});
