import { expect, it, vi } from 'vitest';
import { createEditImageCompositeCommands } from './useEditImageCompositeCommands';
import { mediaFixture, deferred } from '../media/__tests__/mediaFixture';
import type { HistoryItem } from '../../../../types';

function fixture(cloud = true) {
    const f = mediaFixture(), persisted: string[] = [];
    let history: HistoryItem[] = [], sequence = 0;
    const io: NonNullable<Parameters<typeof createEditImageCompositeCommands>[1]> = {
        read: async () => new Blob(['image'], { type: 'image/png' }), uploadEnabled: () => cloud,
        upload: async () => ({ remoteUrl: 'https://test/full.png', displayUrl: 'https://test/thumb.webp', mediaType: 'image' }),
        thumbnail: vi.fn(), persist: async id => { persisted.push(id); },
    };
    const capture = () => createEditImageCompositeCommands({ node: f.ports.node, mediaCommands: f.commands,
        generateIdProp: () => `history-${++sequence}`,
        setHistory: cloud ? update => { history = typeof update === 'function' ? update(history) : update; } : undefined,
    }, io);
    return { f, io, command: capture(), capture, persisted, get history() { return history; } };
}
const params = { contentRef: 'content_ref:composite', layers: [], width: 200, height: 100 };
async function finish(f: ReturnType<typeof mediaFixture>, promise: Promise<unknown>) {
    let done = false; promise.finally(() => { done = true; });
    await vi.waitFor(() => { f.flush(); expect(done).toBe(true); }, { interval: 1 });
    return promise;
}
it('publishes cloud history after document acknowledgement and preserves concurrent prompt edits', async () => {
    const t = fixture(); t.f.defer();
    const pending = t.command.commitEditImageCompositePreview(params);
    t.f.replace(t.f.nodes.map(n => n.id === 'source' ? { ...n, settings: { prompt: 'concurrent' } } : n));
    expect(t.history).toHaveLength(0);
    await finish(t.f, pending);
    expect(t.f.ports.node.settings).toMatchObject({ prompt: 'concurrent', editImageCommittedPreview: 'https://test/thumb.webp', editImageCommittedOssRemote: 'https://test/full.png' });
    expect(t.history).toHaveLength(1);
});
it.each(['project', 'image', 'unmount'])('rejects a cloud upload completing after %s', async reason => {
    const t = fixture(), slow = deferred<Awaited<ReturnType<typeof t.io.upload>>>(); t.io.upload = () => slow.promise;
    const pending = t.command.commitEditImageCompositePreview(params);
    await Promise.resolve(); await Promise.resolve();
    if (reason === 'project') t.f.ports.document!.replace('another', false);
    else if (reason === 'image') t.f.replace(t.f.nodes.map(n => ({ ...n, content: 'changed' })));
    else t.f.dispose();
    slow.resolve({ remoteUrl: 'https://test/old.png', displayUrl: 'https://test/old-thumb.webp', mediaType: 'image' });
    expect(await pending).toBeUndefined(); expect(t.history).toHaveLength(0);
});
it('a newer composite supersedes an older upload without the old result overwriting it', async () => {
    const t = fixture(), slow = deferred<Awaited<ReturnType<typeof t.io.upload>>>();
    let calls = 0; t.io.upload = () => ++calls === 1 ? slow.promise : Promise.resolve({ remoteUrl: 'https://test/new.png', displayUrl: 'https://test/new-thumb.webp', mediaType: 'image' });
    const old = t.command.commitEditImageCompositePreview(params); await Promise.resolve(); await Promise.resolve();
    await finish(t.f, t.command.commitEditImageCompositePreview({ ...params, contentRef: 'content_ref:new' }));
    slow.resolve({ remoteUrl: 'https://test/old.png', displayUrl: 'https://test/old-thumb.webp', mediaType: 'image' });
    expect(await old).toBeUndefined(); expect(t.f.ports.node.settings?.editImageCommittedPreview).toBe('https://test/new-thumb.webp');
    expect(t.history).toHaveLength(1);
});
it('uses distinct local asset keys for different composite results', async () => {
    const t = fixture(false);
    await finish(t.f, t.command.commitEditImageCompositePreview(params));
    await finish(t.f, t.capture().commitEditImageCompositePreview({ ...params, contentRef: 'content_ref:second' }));
    expect(new Set(t.persisted).size).toBe(2);
    expect(t.f.ports.node.settings?.editImageCommittedLocalAssetId).toBe(t.persisted[1]);
});
