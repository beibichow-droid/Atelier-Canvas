import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ listeners: new Set<(e: MessageEvent) => void>(), actions: [] as Record<string, unknown>[], frame: undefined as unknown as { contentWindow: { postMessage: (message: Record<string, unknown>) => void }; style: { cssText: string }; setAttribute: () => void; remove: ReturnType<typeof vi.fn>; src?: string }, output: { project: new Blob(['project']), preview: new Blob(['png']), model: new Blob(['zip']), seed: 42, worldMode: 'terrain' } }));
vi.mock('./terrainAssets', () => ({ prepareTerrainAssets: async () => '/tools/procedural-terrains/index.html?embed=atelier' }));
vi.mock('./proceduralTerrainNetwork', () => ({ fetchTerrainResource: vi.fn() }));
import { runProceduralTerrain } from './proceduralTerrainAgent';
const deliver = (data: object, origin = 'https://app') => f.listeners.forEach(listener => listener({ source: f.frame.contentWindow, origin, data: { channel: 'atelier-procedural-terrain-v1', ...data } } as MessageEvent));
beforeEach(() => {
    f.actions.length = 0; f.listeners.clear();
    f.frame = { contentWindow: { postMessage: message => { f.actions.push(message); if (message.id) queueMicrotask(() => deliver({ type: 'response', id: message.id, result: message.action === 'capture' ? f.output : null })); } }, style: { cssText: '' }, setAttribute: () => {}, remove: vi.fn() };
    vi.stubGlobal('window', { location: { origin: 'https://app' }, addEventListener: (_: string, fn: (e: MessageEvent) => void) => f.listeners.add(fn), removeEventListener: (_: string, fn: (e: MessageEvent) => void) => f.listeners.delete(fn) });
    vi.stubGlobal('document', { createElement: () => f.frame, body: { append: () => queueMicrotask(() => deliver({ type: 'ready' })) } });
});
it('configures and captures the isolated original engine, retaining project and model then disposing', async () => {
    const project = new Blob(['source project']);
    expect(await runProceduralTerrain(project, 'model', new AbortController().signal, { seed: 42, preset: 'archipelago' })).toBe(f.output);
    expect(f.actions.map(x => x.action)).toEqual(['init', 'configure', 'active', 'capture', 'dispose']);
    expect(f.actions[0].blob).toBe(project);
    expect(f.actions[1].settings).toEqual({ seed: 42, preset: 'archipelago' });
    expect(f.frame.remove).toHaveBeenCalledOnce(); expect(f.listeners.size).toBe(0);
});
it('rejects incomplete exports and removes the background instance', async () => {
    const original = f.output; f.output = { ...original, model: undefined as unknown as Blob };
    try { await expect(runProceduralTerrain(undefined, 'model', new AbortController().signal)).rejects.toThrow('完整真实产物'); }
    finally { f.output = original; }
    expect(f.frame.remove).toHaveBeenCalledOnce(); expect(f.listeners.size).toBe(0);
});
