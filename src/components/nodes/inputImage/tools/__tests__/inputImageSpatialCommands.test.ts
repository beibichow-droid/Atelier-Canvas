import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../../../types';
import type { MoveObjectDataV1 } from '../../../../../types/moveObject';
import { createGenerationDocumentSession } from '../../../../../app/generation/generationDocumentSession';
import { createInputImageSpatialCommands, type InputImageSpatialPorts } from '../useInputImageSpatialCommands';

type Commit = { reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: boolean }; receive: (result: boolean) => void };
const bridge = vi.hoisted(() => ({ enabled: true, commits: [] as Commit[] }));
vi.mock('../../../../../app/nodeCommands/useCanvasDocumentState', () => ({
    commitCanvasNodes: (writer: unknown, reduce: Commit['reduce'], receive: Commit['receive']) => {
        if (!writer || !bridge.enabled) return false;
        bridge.commits.push({ reduce, receive }); return true;
    },
}));
beforeEach(() => { bridge.enabled = true; bridge.commits = []; });
const source = (): CanvasNode => ({ id: 'source', type: 'input-image', content: 'image-a', nodeName: '主图',
    x: 50, y: 70, width: 200, height: 150, settings: { keep: true } });
const move = { subject: { label: '杯子' }, source: { rect: { x: 1, y: 2, w: 3, h: 4 } },
    target: { rect: { x: 10, y: 20, w: 30, h: 40 } } } as MoveObjectDataV1;
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function fixture(standalone = false) {
    let nodes = [source()], lifetime: object | null = {};
    const document = createGenerationDocumentSession(); document.replace('fixture', false);
    const built: CanvasNode = { ...source(), id: 'export', content: 'exported' };
    const io = { buildPanorama: vi.fn(async () => built), moveConfirmed: vi.fn(() => true), exported: vi.fn() };
    const ports: InputImageSpatialPorts = { node: nodes[0], nodes, documentSession: standalone ? undefined : document,
        updateNode: vi.fn((id, patch) => { replace(nodes.map(node => node.id === id ? { ...node, ...patch } : node)); }),
        setNodes: action => { replace(typeof action === 'function' ? action(nodes) : action); },
        generateId: () => 'generated', createDownstream: vi.fn(), closeMove: vi.fn() };
    const replace = (next: CanvasNode[]) => { nodes = next; ports.nodes = nodes; ports.node = nodes.find(node => node.id === 'source') || ports.node; };
    const commands = createInputImageSpatialCommands(ports.node, () => ports, () => lifetime, io);
    const flush = () => {
        while (bridge.commits.length) {
            const { reduce, receive } = bridge.commits.shift()!;
            const beforeEffects = [io.moveConfirmed.mock.calls.length, io.exported.mock.calls.length];
            reduce(nodes); const result = reduce(nodes);
            expect([io.moveConfirmed.mock.calls.length, io.exported.mock.calls.length]).toEqual(beforeEffects);
            replace(result.nodes); receive(result.result);
        }
    };
    return { ports, io, commands, document, built, replace, flush, nodes: () => nodes, unmount: () => { lifetime = null; } };
}

it('preserves newer unrelated settings, move summary, event and one downstream operation', async () => {
    const f = fixture(); f.commands.onMoveConfirmed('move-json', move);
    f.replace([{ ...f.nodes()[0], settings: { keep: true, changedDuringCommit: 42 } }]);
    expect(f.io.moveConfirmed).not.toHaveBeenCalled(); f.flush();
    expect(f.nodes()[0].settings).toEqual({ keep: true, changedDuringCommit: 42, moveObjectData: 'move-json' });
    expect(f.ports.closeMove).toHaveBeenCalledTimes(1);
    expect(f.io.moveConfirmed).toHaveBeenCalledWith({ nodeId: 'source', json: 'move-json',
        summary: '主体：杯子\n源区域(px)：x=1, y=2, w=3, h=4\n目标区域(px)：x=10, y=20, w=30, h=40' });
    expect(f.ports.createDownstream).not.toHaveBeenCalled(); await Promise.resolve(); f.flush();
    expect(f.ports.createDownstream).toHaveBeenCalledExactlyOnceWith({ settingsPatch: { moveObjectData: 'move-json' },
        valid: expect.any(Function), sourceIdentity: expect.any(String) });
    const guard = vi.mocked(f.ports.createDownstream).mock.calls[0][0].valid;
    expect(guard()).toBe(true); f.document.replace('next', false); expect(guard()).toBe(false);
});

it('platform changes merge with the current source settings', () => {
    const f = fixture(); f.commands.onMovePlatformChange('group-b');
    f.replace([{ ...f.nodes()[0], settings: { keep: true, external: 'later' } }]); f.flush();
    expect(f.nodes()[0].settings).toEqual({ keep: true, external: 'later', moveObjectPlatformGroup: 'group-b' });
});

it.each(['media', 'document', 'unmount'] as const)('rejects an old panel callback after %s changes', async reason => {
    const f = fixture();
    if (reason === 'media') f.replace([{ ...f.nodes()[0], content: 'image-b' }]);
    else if (reason === 'document') f.document.replace('next', false); else f.unmount();
    f.commands.onMoveConfirmed('old-json', move); f.commands.onMovePlatformChange('old-group');
    await f.commands.onPanoramaExport!('data:old', 800, 600); f.flush();
    expect(f.nodes()[0].settings).toEqual({ keep: true }); expect(f.io.buildPanorama).not.toHaveBeenCalled();
    expect(f.io.moveConfirmed).not.toHaveBeenCalled(); expect(f.ports.createDownstream).not.toHaveBeenCalled();
});

it('checks the latest reducer snapshot before delayed move commits and microtask downstream creation', async () => {
    const f = fixture(); f.commands.onMoveConfirmed('json', move); f.flush();
    f.replace([]); await Promise.resolve(); f.flush();
    expect(f.ports.createDownstream).not.toHaveBeenCalled();
    const other = fixture(); other.commands.onMoveConfirmed('json', move); other.replace([]); other.flush();
    expect(other.io.moveConfirmed).not.toHaveBeenCalled(); expect(other.ports.closeMove).not.toHaveBeenCalled();
});

it('keeps panorama naming, dimensions and position and waits for insertion acknowledgement before toast', async () => {
    const f = fixture(); await f.commands.onPanoramaExport!('data:frame', 1920, 1080);
    expect(f.io.buildPanorama).toHaveBeenCalledWith({ dataUrl: 'data:frame', pixelW: 1920, pixelH: 1080,
        nodeName: '主图-全景截图', baseX: 270, baseY: 70, sourceNodeId: 'source', generateId: f.ports.generateId });
    expect(f.nodes()).toHaveLength(1); expect(f.io.exported).not.toHaveBeenCalled(); f.flush();
    expect(f.nodes()).toEqual([f.ports.node, f.built]); expect(f.io.exported).toHaveBeenCalledTimes(1);
});

it.each(['media', 'document', 'unmount', 'deleted'] as const)('drops panorama results after %s invalidates their source', async reason => {
    const f = fixture(), build = deferred<CanvasNode>(); f.io.buildPanorama.mockReturnValue(build.promise);
    const work = f.commands.onPanoramaExport!('data:frame', 800, 600);
    if (reason === 'media') f.replace([{ ...f.nodes()[0], content: 'image-b' }]);
    else if (reason === 'document') f.document.replace('next', false);
    else if (reason === 'unmount') f.unmount(); else f.replace([]);
    build.resolve(f.built); await work; f.flush();
    expect(f.nodes().some(node => node.id === 'export')).toBe(false); expect(f.io.exported).not.toHaveBeenCalled();
});

it('revalidates a queued panorama insertion after async work has completed', async () => {
    const f = fixture(); await f.commands.onPanoramaExport!('data:frame', 800, 600);
    f.replace([]); f.flush(); expect(f.nodes()).toEqual([]); expect(f.io.exported).not.toHaveBeenCalled();
});

it('preserves current export errors but suppresses obsolete errors', async () => {
    const f = fixture(); f.io.buildPanorama.mockRejectedValue(new Error('disk full'));
    await expect(f.commands.onPanoramaExport!('data:frame', 800, 600)).rejects.toThrow('disk full');
    const build = deferred<CanvasNode>(); f.io.buildPanorama.mockReturnValue(build.promise);
    const work = f.commands.onPanoramaExport!('data:old', 800, 600); f.document.replace('next', false);
    build.reject(new Error('obsolete')); await expect(work).resolves.toBeUndefined(); expect(f.io.exported).not.toHaveBeenCalled();
});

it('retains move creation and panorama success for a plain standalone state writer', async () => {
    bridge.enabled = false; const f = fixture(true);
    f.commands.onMoveConfirmed('json', move); await Promise.resolve();
    expect(f.nodes()[0].settings?.moveObjectData).toBe('json'); expect(f.ports.createDownstream).toHaveBeenCalledTimes(1);
    await f.commands.onPanoramaExport!('data:frame', 800, 600);
    expect(f.nodes()).toHaveLength(2); expect(f.io.exported).toHaveBeenCalledTimes(1);
});

it('retains standalone move confirmation when only updateNode is available', async () => {
    const f = fixture(true); f.ports.setNodes = undefined;
    f.commands.onMoveConfirmed('json', move); await Promise.resolve();
    expect(f.nodes()[0].settings?.moveObjectData).toBe('json'); expect(f.ports.createDownstream).toHaveBeenCalledTimes(1);
    expect(f.io.moveConfirmed).toHaveBeenCalledTimes(1);
});
