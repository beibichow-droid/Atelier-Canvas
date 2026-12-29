import { expect, it, vi } from 'vitest';
import { createEditImageStartPlan, publishEditImageStart } from './editImageStart';
import type { createNode } from '../../../utils/nodeFactory';
import type { CanvasNode, HistoryItem, Connection } from '../../../types';
const source: CanvasNode = { id: 'source', type: 'input-image', x: 10, y: 20, width: 300, height: 200 };
function fixture(region = false) {
    const makeNode = vi.fn<typeof createNode>((id, type, x, y, nodeName, settings) => ({ id, type, x, y, width: 320, height: 240, nodeName, settings } as CanvasNode));
    let id = 0; const generate = vi.fn(() => `id-${++id}`);
    const request = { source, nodes: [source], historyId: 'history', startedAt: 123456, region,
        modelId: 'model', modelName: 'Model', prompt: 'effective', rawPrompt: '@1', ratio: '16:9', resolution: '4K' };
    return { request, generate, makeNode, plan: () => createEditImageStartPlan(request, generate, makeNode) };
}
function target(keepAllHistory = false) {
    let valid = true, nodes: CanvasNode[] = [source], connections: Connection[] = [];
    let history: HistoryItem[] = Array.from({ length: 120 }, (_, i) => ({ id: String(i), type: 'image', url: '', time: '', status: 'completed', progress: 100, modelName: 'old' }));
    const jobs: Array<() => void> = [];
    const ports: Parameters<typeof publishEditImageStart>[1] = { valid: () => valid, keepAllHistory,
        setNodes: update => { jobs.push(() => { nodes = typeof update === 'function' ? update(nodes) : update; }); },
        setConnections: update => { jobs.push(() => { connections = typeof update === 'function' ? update(connections) : update; }); },
        setHistory: update => { jobs.push(() => { history = typeof update === 'function' ? update(history) : update; }); } };
    return { ports, jobs, invalidate() { valid = false; }, flush() { jobs.forEach(job => job()); },
        get nodes() { return nodes; }, get history() { return history; }, get connections() { return connections; } };
}
it('builds existing preview position, settings, pending ownership and connection before publication', () => {
    const f = fixture(), plan = f.plan();
    expect(f.makeNode).toHaveBeenCalledWith('id-1', 'preview', 390, 20, '改图结果', {
        editImageModelId: 'model', editImageModelName: 'Model', editImagePrompt: '@1', editImageRatio: '16:9', editImageResolution: '4K',
    }, [source]);
    expect(plan.preview).toMatchObject({ id: 'id-1', _expandPending: true, _expandTaskStartTime: 123456 });
    expect(plan.connection).toEqual({ id: 'id-2', from: 'source', to: 'id-1' });
    expect(plan.history).toMatchObject({ id: 'history', sourceNodeId: 'source', status: 'generating', progress: 5, prompt: 'effective', startTime: 123456 });
});
it('region start adds history only, without preview/connection IDs or node factory work', () => {
    const f = fixture(true), plan = f.plan(), t = target(); publishEditImageStart(plan, t.ports); t.flush();
    expect(f.generate).not.toHaveBeenCalled(); expect(f.makeNode).not.toHaveBeenCalled();
    expect(plan.preview).toBeNull(); expect(t.nodes).toEqual([source]); expect(t.connections).toEqual([]); expect(t.history[0].id).toBe('history');
});
it.each([false, true])('preserves history cap policy with global OSS=%s', global => {
    const f = fixture(), t = target(global); publishEditImageStart(f.plan(), t.ports); t.flush();
    expect(t.history.length).toBe(global ? 121 : 100); expect(t.nodes[1].id).toBe('id-1'); expect(t.connections[0].to).toBe('id-1');
});
it('invalid before dispatch schedules no updates', () => {
    const t = target(); t.invalidate(); publishEditImageStart(fixture().plan(), t.ports); expect(t.jobs).toHaveLength(0);
});
it('project switch before React consumes any start updater rejects all old writes', () => {
    const t = target(), history = t.history, nodes = t.nodes, connections = t.connections;
    publishEditImageStart(fixture().plan(), t.ports); t.invalidate(); t.flush();
    expect(t.history).toBe(history); expect(t.nodes).toBe(nodes); expect(t.connections).toBe(connections);
});
it('functional updater replay does not regenerate IDs or call the node factory', () => {
    const f = fixture(), plan = f.plan(), calls: Array<(nodes: CanvasNode[]) => CanvasNode[]> = [];
    publishEditImageStart(plan, { valid: () => true, keepAllHistory: false, setNodes: update => { if (typeof update === 'function') calls.push(update); }, setConnections: () => {} });
    expect(calls[0]([source])).toEqual(calls[0]([source])); expect(f.generate).toHaveBeenCalledTimes(2); expect(f.makeNode).toHaveBeenCalledOnce();
});
it('factory failure occurs before any plan can be published', () => {
    const f = fixture(); f.makeNode.mockImplementation(() => { throw new Error('factory'); });
    expect(f.plan).toThrow('factory'); expect(f.generate).toHaveBeenCalledTimes(1);
});
