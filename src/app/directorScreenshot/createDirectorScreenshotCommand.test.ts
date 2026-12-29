import { expect, it, vi } from 'vitest';
import { createDirectorScreenshotCommand, type DirectorScreenshotPorts } from './createDirectorScreenshotCommand';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { deferred, imageNode } from '../../components/nodes/inputImage/media/__tests__/mediaFixture';
function fixture() {
    const document = createGenerationDocumentSession(); document.replace('project', false);
    let nodes = [imageNode('director', { x: 100, y: 200, width: 500, height: 400 })], active = true, selected: string | null = null;
    const prepare = deferred<Awaited<ReturnType<DirectorScreenshotPorts['prepare']>>>();
    const writes: Array<() => void> = [];
    const ports: DirectorScreenshotPorts = { document, active: () => active, directorId: 'director', nodes: () => nodes,
        view: { x: 100, y: 50, zoom: 2 }, screen: { width: 1000, height: 800 },
        dimensions: async () => ({ width: 1920, height: 1080 }), prepare: vi.fn(() => prepare.promise),
        generateId: vi.fn(() => 'shot'), success: vi.fn(), error: vi.fn(),
        setNodes: update => writes.push(() => { nodes = typeof update === 'function' ? update(nodes) : update; }),
        select: update => writes.push(() => { selected = typeof update === 'function' ? update(selected) : update; }),
    };
    return { ports, prepare, command: createDirectorScreenshotCommand(() => ports),
        flush() { while (writes.length) writes.shift()!(); }, dispose() { active = false; },
        replace(next: typeof nodes) { nodes = next; }, get nodes() { return nodes; }, get selected() { return selected; } };
}
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
it('snapshot keeps source camera, local asset and latest director placement', async () => {
    const f = fixture(), work = f.command('data:shot', 'camera/A'); await tick();
    f.ports.directorId = 'other'; f.replace([{ ...f.nodes[0], x: 700 }]);
    f.prepare.resolve({ content: 'blob:shot', settings: { _assetId: 'local' }, assetId: 'local' }); await work; f.flush();
    expect(f.nodes[1]).toMatchObject({ id: 'shot', nodeName: '3D分镜·camera/A', x: 1248, _contentAssetId: 'local', settings: { imageSize: '1920×1080', hasCustomSize: true } });
    expect(f.ports.prepare).toHaveBeenCalledWith('data:shot', 'camera_A', '1920×1080'); expect(f.selected).toBe('shot');
    expect(f.ports.generateId).toHaveBeenCalledTimes(1); expect(f.ports.success).toHaveBeenCalledTimes(1);
});
it('unbound screenshot uses captured viewport center and OSS thumbnail metadata', async () => {
    const f = fixture(); f.ports.directorId = null; const work = f.command('data:shot', '');
    f.prepare.resolve({ content: 'https://test/thumbnails/shot.webp', settings: { _ossUrlOnlyMode: true, _ossRemoteUrl: 'original' } }); await work; f.flush();
    expect(f.nodes[1]).toMatchObject({ x: 20, nodeName: '3D分镜截图', content: 'https://test/thumbnails/shot.webp', settings: { _ossRemoteUrl: 'original' } });
});
it.each(['switch', 'reload', 'unmount', 'delete'] as const)('%s while preparing suppresses insert/selection/toasts', async mode => {
    const f = fixture(), work = f.command('data:shot', 'a'); await tick();
    if (mode === 'switch') f.ports.document.replace('other', false);
    if (mode === 'reload') f.ports.document.replace('project', false);
    if (mode === 'unmount') f.dispose(); if (mode === 'delete') f.replace([]);
    const before = f.nodes; f.prepare.resolve({ content: 'shot', settings: {} }); await work; f.flush();
    expect(f.nodes).toBe(before); expect(f.selected).toBe(null); expect(f.ports.success).not.toHaveBeenCalled();
});
it('switch after queuing insert still rejects the document write', async () => {
    const f = fixture(), work = f.command('data:shot', 'a'); f.prepare.resolve({ content: 'shot', settings: {} }); await work;
    f.ports.document.replace('other', false); f.flush(); expect(f.nodes).toHaveLength(1); expect(f.selected).toBe(null);
});
it('dimension error reports once without uploading, while stale errors remain silent', async () => {
    const f = fixture(); f.ports.dimensions = async () => { throw new Error('bad image'); }; await f.command('bad', 'a');
    expect(f.ports.error).toHaveBeenCalledWith('bad image'); expect(f.ports.prepare).not.toHaveBeenCalled();
    const g = fixture(), work = g.command('shot', 'a'); await tick(); g.dispose();
    g.prepare.reject(new Error('old')); await work; expect(g.ports.error).not.toHaveBeenCalled();
});
