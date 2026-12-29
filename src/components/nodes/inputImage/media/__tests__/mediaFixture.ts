import type { CanvasNode, Connection } from '../../../../../types';
import type { InputMediaPorts } from '../mediaPorts';
import { createInputMediaCommands } from '../createInputMediaCommands';
import { createGenerationDocumentSession } from '../../../../../app/generation/generationDocumentSession';
import { buildUrlOnlyNodePatch, type GlobalMaterialUploadResult } from '../../../../../utils/globalOssMaterial';
import type { PersistReplacedInputImageOptions, ReplacedInputImageLocalCacheResult } from '../../../../../utils/inputImageReplaceLocalCache';

export function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
export const imageNode = (id = 'source', patch: Partial<CanvasNode> = {}): CanvasNode =>
    ({ id, type: 'input-image', content: 'https://test/old.png', x: 0, y: 0, width: 260, height: 280, ...patch });
export function mediaFixture() {
    let nodes = [imageNode(), imageNode('target', { type: 'gen-image', settings: {
        inputImageOrder: ['other', 'https://test/old.png'], referenceImages: ['https://test/old.png'] } })];
    const document = createGenerationDocumentSession(); document.replace('fixture', false);
    let deferredWrites = false;
    const writes: Array<() => void> = [], uploads: ReturnType<typeof deferred<GlobalMaterialUploadResult>>[] = [];
    const persists: Array<ReturnType<typeof deferred<ReplacedInputImageLocalCacheResult | null>> & { options?: PersistReplacedInputImageOptions }> = [];
    const previews: string[] = [], warnings: string[] = [];
    const ports: InputMediaPorts = {
        node: nodes[0], connections: [{ id: 'edge', from: 'source', to: 'target' }] as Connection[], document,
        updateNode: () => { throw new Error('Atomic document endpoint expected'); },
        setNodes: update => {
            const write = () => { nodes = typeof update === 'function' ? update(nodes) : update; ports.node = nodes.find(n => n.id === 'source') || ports.node; };
            if (deferredWrites) writes.push(write); else write();
        },
        onLocalPreview: url => { previews.push(url); }, onIntrinsic: () => {},
        io: {
            localMode: () => true, ossEnabled: () => true, ossPatch: buildUrlOnlyNodePatch,
            upload: () => { const d = deferred<GlobalMaterialUploadResult>(); uploads.push(d); return d.promise; },
            persist: (_id, _source, options) => { const d = { ...deferred<ReplacedInputImageLocalCacheResult | null>(), options }; persists.push(d); return d.promise; },
            invalidate: () => {}, warn: message => { warnings.push(message); },
        },
    };
    const commands = createInputMediaCommands(() => ports); commands.session.activate();
    const off = document.subscribe(commands.session.clear);
    return { ports, commands, uploads, persists, previews, warnings,
        get nodes() { return nodes; },
        defer() { deferredWrites = true; },
        flush() { while (writes.length) writes.shift()!(); commands.session.observe(); },
        replace(value: CanvasNode[]) { nodes = value; ports.node = nodes.find(n => n.id === 'source') || ports.node; commands.session.observe(); },
        dispose() { off(); commands.session.dispose(); },
    };
}

