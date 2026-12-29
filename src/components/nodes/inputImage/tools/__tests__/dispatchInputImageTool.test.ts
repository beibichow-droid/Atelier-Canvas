import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection, ImageMarker } from '../../../../../types';
import { createGenerationDocumentSession } from '../../../../../app/generation/generationDocumentSession';
import { dispatchInputImageTool, type InputImageToolDispatchPorts } from '../dispatchInputImageTool';
import { mediaIdentity } from '../../media/mediaDocument';

type Commit = { reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: boolean }; receive: (result: boolean) => void };
const bridge = vi.hoisted(() => ({ enabled: true, commits: [] as Commit[], opens: [] as string[] }));
vi.mock('../../../../../app/nodeCommands/useCanvasDocumentState', () => ({
    commitCanvasNodes: (writer: unknown, reduce: Commit['reduce'], receive: Commit['receive']) => {
        if (!writer || !bridge.enabled) return false; bridge.commits.push({ reduce, receive }); return true;
    },
}));
vi.mock('../../../../../utils/compactGenPromptAutoOpen', () => ({ requestCompactGenPromptAutoOpen: (id: string) => { bridge.opens.push(id); } }));
beforeEach(() => { bridge.enabled = true; bridge.commits = []; bridge.opens = []; });
function fixture() {
    const source: CanvasNode = { id: 'source', type: 'input-image', content: 'image-a', x: 100, y: 50, width: 300, height: 200,
        settings: { lighting: { isActive: true }, moveObjectData: 'unrelated-source-tool' } };
    let nodes = [source], connections: Connection[] = [
        { id: 'one', from: 'source', to: 'a' }, { id: 'two', from: 'source', to: 'b', inputType: 'default' },
        { id: 'ref', from: 'source', to: 'c', inputType: 'sref' }, { id: 'incoming', from: 'd', to: 'source' },
    ];
    let selected: string | null = 'source', id = 0, deferFollowing = false;
    const pending: Array<() => void> = [];
    const ports: InputImageToolDispatchPorts = { node: source, nodes, connections,
        generateId: vi.fn(() => `generated-${++id}`),
        setNodes: update => { nodes = typeof update === 'function' ? update(nodes) : update; },
        setConnections: update => { const apply = () => { connections = typeof update === 'function' ? update(connections) : update; };
            if (deferFollowing) pending.push(apply); else apply(); },
        setSelectedNodeId: update => { const apply = () => { selected = typeof update === 'function' ? update(selected) : update; };
            if (deferFollowing) pending.push(apply); else apply(); },
    };
    const commit = () => {
        const entry = bridge.commits.shift()!;
        const before = { opens: bridge.opens.length, connections: connections.length, selected, ids: id };
        for (let i = 0; i < 3; i++) entry.reduce(nodes);
        const result = entry.reduce(nodes);
        expect({ opens: bridge.opens.length, connections: connections.length, selected, ids: id }).toEqual(before);
        nodes = result.nodes; return { receipt: () => entry.receive(result.result), result };
    };
    return { source, ports, commit, nodes: () => nodes, connections: () => connections, selected: () => selected,
        replace: (value: CanvasNode[]) => { nodes = value; },
        defer: () => { deferFollowing = true; }, flush: () => { while (pending.length) pending.shift()!(); } };
}

it('preserves placement, numbering, isolated tool settings and marker snapshots', () => {
    const f = fixture(), markers = [{ id: 'mark' }] as ImageMarker[];
    dispatchInputImageTool(f.ports, { settingsPatch: { moveObjectData: 'this-operation' }, markers });
    expect(f.nodes()).toHaveLength(1); expect(bridge.opens).toEqual([]);
    const work = f.commit(), child = f.nodes()[1];
    expect(child).toMatchObject({ id: 'generated-1', type: 'gen-image', x: 480, y: 146, markers,
        settings: { moveObjectData: 'this-operation', acceptedUpstreamTools: [] } });
    expect(child.settings?.lighting).toBeUndefined(); expect(f.connections()).toHaveLength(4);
    work.receipt(); work.receipt();
    expect(f.connections().slice(4)).toEqual([{ id: 'generated-2', from: 'source', to: 'generated-1' }]);
    expect(bridge.opens).toEqual(['generated-1']); expect(f.selected()).toBe('generated-1');
    expect(f.ports.generateId).toHaveBeenCalledTimes(2);
});

it.each(['deleted', 'replaced'] as const)('checks the latest nodes reducer when the guarded source is %s', reason => {
    const f = fixture(); dispatchInputImageTool(f.ports, { sourceIdentity: mediaIdentity(f.source) });
    f.replace(reason === 'deleted' ? [] : [{ ...f.source, content: 'image-b' }]);
    const work = f.commit(); work.receipt();
    expect(f.nodes().some(node => node.type === 'gen-image')).toBe(false); expect(f.connections()).toHaveLength(4);
    expect(bridge.opens).toEqual([]); expect(f.selected()).toBe('source');
});

it('a validity guard alone also binds the source media identity in the reducer', () => {
    const f = fixture(); dispatchInputImageTool(f.ports, { valid: () => true });
    f.replace([{ ...f.source, content: 'image-b' }]); f.commit().receipt();
    expect(f.nodes()).toHaveLength(1); expect(bridge.opens).toEqual([]);
});

it('rejects a project switch before the node update runs', () => {
    const f = fixture(), document = createGenerationDocumentSession(); document.replace('a', false);
    const lease = document.lease(); dispatchInputImageTool(f.ports, { valid: lease.isCurrent, sourceIdentity: mediaIdentity(f.source) });
    document.replace('b', false); f.commit().receipt();
    expect(f.nodes()).toHaveLength(1); expect(bridge.opens).toEqual([]); expect(f.connections()).toHaveLength(4);
});

it('suppresses queued connection and selection publication if cancellation precedes the receipt', () => {
    const f = fixture(); let active = true;
    dispatchInputImageTool(f.ports, { valid: () => active }); const work = f.commit(); active = false; work.receipt();
    expect(f.nodes()).toHaveLength(2); expect(f.connections()).toHaveLength(4);
    expect(bridge.opens).toEqual([]); expect(f.selected()).toBe('source');
});

it('checks guards again inside delayed connection and selection updates', () => {
    const f = fixture(); let active = true; f.defer();
    dispatchInputImageTool(f.ports, { valid: () => active }); f.commit().receipt();
    active = false; f.flush();
    expect(f.connections()).toHaveLength(4); expect(f.selected()).toBe('source');
});

it('keeps unguarded angle/light/text/marker dispatch behavior on a plain standalone writer', () => {
    bridge.enabled = false; const f = fixture();
    for (const settingsPatch of [{ multiAngle: { isActive: true } }, { lighting: { isActive: true } }, { textEditData: 'text' }, {}]) {
        dispatchInputImageTool({ ...f.ports, nodes: f.nodes(), connections: f.connections() }, { settingsPatch });
    }
    expect(f.nodes()).toHaveLength(5); expect(f.connections()).toHaveLength(8); expect(bridge.opens).toHaveLength(4);
    expect(f.nodes().slice(1).every(node => Array.isArray(node.settings?.acceptedUpstreamTools))).toBe(true);
});

it('preserves guarded standalone functionality while rejecting a stale supplied source', () => {
    bridge.enabled = false; const f = fixture();
    dispatchInputImageTool(f.ports, { sourceIdentity: mediaIdentity(f.source), valid: () => true });
    expect(f.nodes()).toHaveLength(2); expect(f.connections()).toHaveLength(5);
    dispatchInputImageTool({ ...f.ports, nodes: [{ ...f.source, content: 'other' }] }, { sourceIdentity: mediaIdentity(f.source) });
    expect(f.nodes()).toHaveLength(2); expect(bridge.opens).toHaveLength(1);
});

it('writes prompt and node name onto the isolated downstream painting node', () => {
    const f = fixture();
    dispatchInputImageTool(f.ports, {
        prompt: '人像质感调节提示词',
        nodeName: '人像质感调节',
        settingsPatch: { portraitTexture: { isActive: true } },
    });
    const child = f.commit().result.nodes[1];
    expect(child).toMatchObject({
        prompt: '人像质感调节提示词',
        nodeName: '人像质感调节',
        settings: { portraitTexture: { isActive: true }, acceptedUpstreamTools: [] },
    });
});

it('creates an isolated mood-adjust child without filling the prompt box', () => {
    const f = fixture();
    dispatchInputImageTool(f.ports, {
        nodeName: '情绪调节',
        settingsPatch: { moodAdjust: { isActive: true } },
    });
    const child = f.commit().result.nodes[1];
    expect(child.prompt).toBeFalsy();
    expect(child).toMatchObject({
        nodeName: '情绪调节',
        settings: { moodAdjust: { isActive: true }, acceptedUpstreamTools: [] },
    });
});

it('does no work without write ports, for an expired callback, or with the wrong bound identity', () => {
    const f = fixture(); dispatchInputImageTool({ ...f.ports, setConnections: undefined });
    dispatchInputImageTool(f.ports, { valid: () => false });
    dispatchInputImageTool(f.ports, { sourceIdentity: 'obsolete' });
    expect(f.ports.generateId).not.toHaveBeenCalled(); expect(bridge.commits).toEqual([]);
});
