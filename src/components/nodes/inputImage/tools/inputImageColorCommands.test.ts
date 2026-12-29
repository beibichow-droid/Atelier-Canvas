import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../../types';
import type { LutColorState } from '../../../../utils/lutProcessor';
import { commitCanvasNodes } from '../../../../app/nodeCommands/useCanvasDocumentState';
import { createGenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { createInputMediaCommands } from '../media/createInputMediaCommands';
import type { InputMediaPorts } from '../media/mediaPorts';
import { mergeMediaPatch } from '../media/mediaDocument';
import { createInputImageColorCommands, type InputImageColorIO, type InputImageColorPorts, type InputImageColorResult } from './inputImageColorCommands';

vi.mock('../../../../app/nodeCommands/useCanvasDocumentState', () => ({ commitCanvasNodes: vi.fn() }));
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const lut = { presetId: 'film', intensity: 75 } as unknown as LutColorState;
beforeEach(() => vi.mocked(commitCanvasNodes).mockReset());

function fixture(writer: 'receipt' | 'plain' | 'update' = 'receipt') {
    let nodes: CanvasNode[] = [{ id: 'source', type: 'input-image', content: 'old', x: 0, y: 0, width: 200, height: 100,
        settings: { prompt: 'keep', mediaRevision: 4, _ossRemoteUrl: 'old-remote', colorAdjustDraft: { exposure: 20 } } }];
    const document = createGenerationDocumentSession(); document.replace('one', false);
    const queue: Array<{ reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: any }; receive: (result: any) => void }> = [];
    const writes: Array<() => void> = [], publications: InputImageColorResult[] = [];
    const ports: InputMediaPorts = {
        node: nodes[0], document, connections: [], onLocalPreview: () => {}, onIntrinsic: () => {},
        updateNode: (id, patch) => writes.push(() => { nodes = nodes.map(node => node.id === id ? mergeMediaPatch(node, patch) : node); }),
        setNodes: writer === 'update' ? undefined : update => writes.push(() => { nodes = typeof update === 'function' ? update(nodes) : update; }),
        io: {
            localMode: () => false, ossEnabled: () => false, persist: async () => null,
            upload: async () => { throw new Error('Color commands must not upload media'); },
            ossPatch: () => { throw new Error('Color commands must not build OSS patches'); },
            invalidate: () => {}, warn: () => {},
        },
    };
    const media = createInputMediaCommands(() => ports); media.session.activate();
    document.subscribe(media.session.clear);
    const color: InputImageColorPorts & { scope: object } = {
        node: nodes[0], mediaCommands: media, sources: { baseImageSafeSrc: 'safe', displayContent: 'display' },
        colorOpen: true, lutOpen: true, scope: {}, publishResult: value => { publications.push(value); },
        closeColor: vi.fn(), closeLut: vi.fn(),
    };
    const io: InputImageColorIO = {
        store: vi.fn(async () => 'content_ref:result'), persist: vi.fn(async () => ({ assetId: 'result-asset', displayUrl: 'blob:result-preview' })),
        original: vi.fn(async () => 'crop-original'), thumbnail: vi.fn(async () => {}), resultId: () => 'unique-result-key',
        release: vi.fn(), warn: vi.fn(),
    };
    vi.mocked(commitCanvasNodes).mockImplementation((_writer, reduce, receive) => {
        if (writer !== 'receipt') return false;
        queue.push({ reduce, receive }); return true;
    });
    const commands = createInputImageColorCommands(() => color, io);
    const sync = () => { ports.node = nodes.find(node => node.id === 'source') ?? ports.node; color.node = ports.node; media.session.observe(); };
    return { media, ports, color, io, queue, writes, publications, document,
        callbacks: () => commands.capture(color.node, { ...color.sources }, color.scope),
        get nodes() { return nodes; },
        replace(next: CanvasNode[], updateProps = true) { nodes = next; if (updateProps) sync(); },
        commit(acknowledge = true) {
            const job = queue.shift()!;
            const first = job.reduce(nodes), second = job.reduce(nodes);
            expect(second).toEqual(first); // React updater replay cannot publish or mutate session state.
            nodes = second.nodes; sync();
            const receipt = () => job.receive(second.result);
            if (acknowledge) receipt();
            return receipt;
        },
        flushPlain() { while (writes.length) writes.shift()!(); sync(); },
        dispose() { media.session.dispose(); },
    };
}

describe('input image color commands', () => {
    it('commits against current settings and publishes only after the actual document receipt', async () => {
        const f = fixture(), work = f.callbacks().onColorApply({ exposure: 10 }, 'data:image/new');
        await tick(); expect(f.queue).toHaveLength(1); expect(f.publications).toEqual([]);
        f.replace(f.nodes.map(node => ({ ...node, width: 700, settings: { ...node.settings, prompt: 'concurrent' } })), false);
        const receipt = f.commit(false); await tick(); expect(f.publications).toEqual([]);
        expect(f.nodes[0]).toMatchObject({ content: 'content_ref:result', width: 700, settings: {
            prompt: 'concurrent', mediaRevision: 5, colorAdjustOriginal: 'crop-original', colorAdjustHideCompare: true,
            colorAdjustLocalAssetId: 'result-asset', _localCacheAssetId: 'result-asset',
        } });
        expect(f.nodes[0].settings?._ossRemoteUrl).toBeUndefined();
        expect(f.nodes[0].settings?.colorAdjustDraft).toBeUndefined();
        receipt(); await work;
        expect(f.publications).toEqual([{ kind: 'color', storedContent: 'content_ref:result', displayUrl: 'data:image/new', localDisplayUrl: 'blob:result-preview' }]);
        expect(f.color.closeColor).toHaveBeenCalledOnce(); expect(f.io.release).not.toHaveBeenCalled();
    });

    it.each(['replace', 'delete'] as const)('rejects actual reducer %s even while the component props still show the original source', async kind => {
        const f = fixture(), work = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        f.replace(kind === 'delete' ? [] : [{ ...f.nodes[0], content: 'newer' }], false);
        f.commit(); await work;
        expect(f.nodes[0]?.content).toBe(kind === 'delete' ? undefined : 'newer');
        expect(f.publications).toEqual([]); expect(f.io.release).toHaveBeenCalledWith('blob:result-preview');
    });

    it.each(['project', 'unmount', 'media'] as const)('rejects late persistence after %s changes', async reason => {
        const f = fixture(), persistence = deferred<{ assetId: string; displayUrl: string } | null>();
        vi.mocked(f.io.persist).mockReturnValue(persistence.promise);
        const work = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        if (reason === 'project') f.document.replace('other', false);
        else if (reason === 'unmount') f.dispose();
        else f.replace([{ ...f.nodes[0], content: 'newer' }]);
        persistence.resolve({ assetId: 'late', displayUrl: 'blob:late' }); await work;
        expect(f.queue).toHaveLength(0); expect(f.publications).toEqual([]);
        expect(f.io.release).toHaveBeenCalledWith('blob:late');
    });

    it('rejects a panel callback captured before replacement, even if invoked only after panel-side async work', async () => {
        const f = fixture(), old = f.callbacks();
        f.replace([{ ...f.nodes[0], content: 'newer' }]);
        await old.onColorApply({}, 'data:image/old');
        expect(f.io.store).not.toHaveBeenCalled(); expect(f.queue).toHaveLength(0);
    });

    it('a newer color operation supersedes an older pending LUT result', async () => {
        const f = fixture(), oldStore = deferred<string>();
        vi.mocked(f.io.store).mockReturnValueOnce(oldStore.promise);
        const old = f.callbacks().onLutApply(lut, 'data:image/old');
        const newer = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        f.commit(); await newer; oldStore.resolve('content_ref:old'); await old;
        expect(f.publications.map(value => value.kind)).toEqual(['color']);
        expect(f.nodes[0].content).toBe('content_ref:result');
    });

    it('manual close cancels a pending apply and saves only the draft delta', async () => {
        const f = fixture(), store = deferred<string>(), callbacks = f.callbacks();
        vi.mocked(f.io.store).mockReturnValue(store.promise);
        const work = callbacks.onColorApply({}, 'data:image/new');
        callbacks.onColorClose({ exposure: 30 });
        f.replace([{ ...f.nodes[0], settings: { ...f.nodes[0].settings, prompt: 'concurrent' } }], false);
        f.commit(); await tick(); store.resolve('content_ref:late'); await work;
        expect(f.nodes[0].settings).toMatchObject({ colorAdjustDraft: { exposure: 30 }, prompt: 'concurrent' });
        expect(f.nodes[0].content).toBe('old'); expect(f.publications).toEqual([]);
        expect(f.color.closeColor).toHaveBeenCalledOnce();
    });

    it('rejects an old panel result after close/reopen with the same image', async () => {
        const f = fixture(), old = f.callbacks(); f.color.scope = {};
        await old.onLutApply(lut, 'data:image/old');
        expect(f.io.store).not.toHaveBeenCalled();
    });

    it('LUT preserves original priority and binds a result-owned thumbnail instead of the node ID', async () => {
        const f = fixture(); f.color.sources = { lutColorSourceUrl: 'lut-original', originalContent: 'fallback' };
        const work = f.callbacks().onLutApply(lut, 'data:image/lut'); await tick();
        expect(f.io.thumbnail).toHaveBeenCalledWith('result-asset', 'blob:result-preview');
        f.commit(); await work;
        expect(f.nodes[0]).toMatchObject({ thumbnailUrl: 'blob:result-preview', settings: {
            lutColor: lut, lutColorOriginal: 'lut-original', lutColorLocalAssetId: 'result-asset',
            _canvasDisplayPreviewUrl: 'blob:result-preview', _useCanvasPreviewDisplay: true,
        } });
        expect(f.nodes[0].settings?.colorAdjustOriginal).toBeUndefined();
        expect(f.publications[0].displayUrl).toBe('blob:result-preview');
    });

    it('late LUT thumbnail completion cannot publish to a replacement image', async () => {
        const f = fixture(), thumbnail = deferred<void>(); vi.mocked(f.io.thumbnail).mockReturnValue(thumbnail.promise);
        const work = f.callbacks().onLutApply(lut, 'data:image/lut'); await tick();
        f.replace([{ ...f.nodes[0], content: 'replacement' }]); thumbnail.resolve(); await work;
        expect(f.io.thumbnail).toHaveBeenCalledWith('result-asset', 'blob:result-preview');
        expect(f.queue).toHaveLength(0); expect(f.publications).toEqual([]);
    });

    it('retains the no-local-cache result and contentStore failure fallback', async () => {
        const f = fixture(); vi.mocked(f.io.store).mockRejectedValue(new Error('quota'));
        vi.mocked(f.io.persist).mockResolvedValue(null);
        const work = f.callbacks().onLutApply(lut, 'data:image/fallback'); await tick(); f.commit(); await work;
        expect(f.nodes[0].content).toBe('data:image/fallback');
        expect(f.io.thumbnail).toHaveBeenCalledWith('unique-result-key', 'data:image/fallback');
        expect(f.publications[0].displayUrl).toBe('data:image/fallback');
        expect(f.io.warn).toHaveBeenCalledOnce();
    });

    it('keeps the local original ahead of crop resolution for basic color adjustment', async () => {
        const f = fixture(); f.color.sources.localCacheOriginalUrl = 'local-original';
        const work = f.callbacks().onColorApply({}, 'data:image/new'); await tick(); f.commit(); await work;
        expect(f.io.original).not.toHaveBeenCalled(); expect(f.nodes[0].settings?.colorAdjustOriginal).toBe('local-original');
    });

    it.each(['plain', 'update'] as const)('preserves %s standalone writes and waits for layout observation before UI publication', async writer => {
        const f = fixture(writer), work = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        expect(f.writes).toHaveLength(1); expect(f.publications).toEqual([]);
        f.flushPlain(); await work;
        expect(f.nodes[0].content).toBe('content_ref:result'); expect(f.publications).toHaveLength(1);
    });

    it.each(['close', 'project', 'replacement'] as const)('does not revoke a committed result when %s invalidates its later UI receipt', async reason => {
        const f = fixture(), work = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        const receipt = f.commit(false);
        if (reason === 'close') { f.color.colorOpen = false; f.color.scope = {}; }
        else if (reason === 'project') f.document.replace('second', false);
        else f.replace([{ ...f.nodes[0], content: 'newer' }]);
        receipt(); await work;
        expect(f.publications).toEqual([]); expect(f.io.release).not.toHaveBeenCalled();
    });

    it.each(['plain', 'update'] as const)('closes an unchanged draft with a %s writer that would not rerender a no-op', async writer => {
        const f = fixture(writer);
        f.callbacks().onColorClose({ exposure: 20 }); await tick();
        expect(f.writes).toHaveLength(0); expect(f.color.closeColor).toHaveBeenCalledOnce();
    });

    it.each(['receipt', 'plain'] as const)('settles a queued %s command when its component disappears before acknowledgement', async writer => {
        const f = fixture(writer), work = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        f.dispose(); await work;
        expect(f.publications).toEqual([]);
        // Ownership is unknown until a cancelled writer's receipt; do not revoke a possibly shared result.
        expect(f.io.release).not.toHaveBeenCalled();
    });

    it('does not spread old settings through the legacy updateNode-only media patch', async () => {
        const f = fixture('update'), work = f.callbacks().onColorApply({}, 'data:image/new'); await tick();
        f.replace([{ ...f.nodes[0], settings: { ...f.nodes[0].settings, prompt: 'concurrent' } }], false);
        f.flushPlain(); await work;
        expect(f.nodes[0].settings?.prompt).toBe('concurrent');
    });
});
