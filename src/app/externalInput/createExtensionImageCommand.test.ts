import { expect, it } from 'vitest';
import { createExtensionImageCommand, type ExtensionImagePorts } from './createExtensionImageCommand';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import type { CanvasNode, Connection } from '../../types';
import { deferred } from '../../components/nodes/inputImage/media/__tests__/mediaFixture';
function fixture() {
    const document = createGenerationDocumentSession(); document.replace('p', false);
    let nodes: CanvasNode[] = [], connections: Connection[] = [], selected: string | null = null, id = 0, active = true;
    const refs: Array<{ url: string; label?: string; work: ReturnType<typeof deferred<Awaited<ReturnType<ExtensionImagePorts['resolve']>>>> }> = [];
    const setters: Array<() => void> = [];
    const ports: ExtensionImagePorts = { document, active: () => active,
        viewport: () => ({ view: { x: 0, y: 0, zoom: 1 }, size: { width: 1000, height: 800 } }),
        defaultSettings: () => ({ model: 'test' }), generateId: () => 'id-' + ++id,
        resolve: (url, options) => { const work = deferred<Awaited<ReturnType<ExtensionImagePorts['resolve']>>>(); refs.push({ url, label: options?.nodeName, work }); return work.promise; },
        setNodes: update => { setters.push(() => { nodes = typeof update === 'function' ? update(nodes) : update; }); },
        setConnections: update => { setters.push(() => { connections = typeof update === 'function' ? update(connections) : update; }); },
        select: update => { setters.push(() => { selected = typeof update === 'function' ? update(selected) : update; }); },
    };
    return { command: createExtensionImageCommand(() => ports), refs, document, ports,
        flush: () => { while (setters.length) setters.shift()!(); },
        dispose: () => { active = false; }, get nodes() { return nodes; }, get connections() { return connections; }, get selected() { return selected; } };
}
it('extension creates references and generation node with preserved names, assets and links', async () => {
    const f = fixture();
    const work = f.command({ nodePrompt: 'English prompt', zh: '中文', referenceImages: ['', 'url'], referenceImageNames: ['invalid', 'reference-name'] });
    expect(f.refs[0].label).toBe('reference-name');
    f.refs[0].work.resolve({ content: 'thumb', settings: { _localCacheAssetId: 'asset' }, mediaType: 'image' });
    await work; f.flush();
    expect(f.nodes).toHaveLength(2); expect(f.nodes[0]._contentAssetId).toBe('asset');
    expect(f.nodes[1]).toMatchObject({ prompt: 'English prompt', x: 340, y: 240, width: 320, height: 320 });
    expect(f.connections[0]).toMatchObject({ from: f.nodes[0].id, to: f.nodes[1].id }); expect(f.selected).toBe(f.nodes[1].id);
});
it('empty prompt does not resolve media or write nodes', async () => {
    const f = fixture(); await f.command({ referenceImages: ['url'] }); f.flush(); expect(f.refs).toEqual([]); expect(f.nodes).toEqual([]);
});
it('same-project replacement rejects already queued document and connection writes', async () => {
    const f = fixture(); await f.command({ zh: 'prompt' }); f.document.replace('p', false); f.flush(); expect(f.nodes).toEqual([]); expect(f.selected).toBe(null);
});
it.each(['switch', 'unmount'] as const)('%s during reference resolve rejects stale insertion', async mode => {
    const f = fixture(), work = f.command({ zh: 'prompt', referenceImages: ['url'] });
    if (mode === 'switch') f.document.replace('other', false); else f.dispose();
    f.refs[0].work.resolve({ content: 'thumb', settings: {}, mediaType: 'image' });
    await work; f.flush(); expect(f.nodes).toEqual([]); expect(f.connections).toEqual([]);
});

