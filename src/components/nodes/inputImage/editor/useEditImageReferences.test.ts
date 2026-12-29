import { expect, it, vi } from 'vitest';
import { mediaFixture, deferred } from '../media/__tests__/mediaFixture';
import { appendReferencePatch, createEditImageReferenceCommands } from './useEditImageReferences';
import { EDIT_IMAGE_MAX_REFERENCES } from './editImageDomain';

function fixture(uploadEnabled = false) {
    const f = mediaFixture(), errors: Array<string | null> = [];
    let connected: string[] = [];
    const io: NonNullable<Parameters<typeof createEditImageReferenceCommands>[1]> = {
        uploadEnabled: () => uploadEnabled, store: async value => value, paste: async () => 'data:image/png;base64,AA', material: async () => null,
    };
    const ports = () => ({ ...f.ports, nodes: f.nodes, mediaCommands: f.commands,
        getConnectedInputImages: () => connected, resolveEditImageMediaForApi: async (url: string) => url,
        setEditImageError: (message: string | null) => { errors.push(message); } });
    return { f, io, ports, errors, connect: (urls: string[]) => { connected = urls; },
        capture: () => createEditImageReferenceCommands(ports, io) };
}
async function finish(f: ReturnType<typeof mediaFixture>, task: Promise<unknown>) {
    let done = false; task.then(() => { done = true; });
    await vi.waitFor(() => { f.flush(); expect(done).toBe(true); }, { interval: 1 });
    await task;
}
it('merges concurrent reference imports into the actual document and preserves concurrent settings', async () => {
    const { f, capture } = fixture(); f.defer();
    const commands = capture(), a = commands.appendEditImageUploadedRefs(['one']), b = commands.appendEditImageUploadedRefs(['two']);
    f.replace(f.nodes.map(node => node.id === 'source' ? { ...node, settings: { prompt: 'new prompt' } } : node));
    await finish(f, Promise.all([a, b]));
    expect(f.ports.node.settings).toMatchObject({ prompt: 'new prompt', editImageReferenceImages: ['one', 'two'] });
});
it.each(['project', 'image', 'unmount'])('rejects late reference data after %s', async reason => {
    const { f, io, capture } = fixture(), slow = deferred<string | null>(); io.paste = () => slow.promise;
    const task = capture().handleEditImageRefPaste('https://test/image');
    if (reason === 'project') f.ports.document!.replace('other', false);
    else if (reason === 'image') f.replace(f.nodes.map(node => ({ ...node, content: 'replacement' })));
    else f.dispose();
    slow.resolve('data:image/png;base64,AA');
    expect(await task).toBe(false); expect(f.ports.node.settings?.editImageReferenceImages).toBeUndefined();
});
it('applies the total cap using connected references plus current document uploads', () => {
    const { f } = fixture();
    const current = { ...f.ports.node, settings: { editImageReferenceImages: ['existing'] } };
    expect(appendReferencePatch(current, ['new', 'extra'], EDIT_IMAGE_MAX_REFERENCES - 2).settings.editImageReferenceImages).toEqual(['existing', 'new']);
});
it('retains fallback URLs on upload failure and returns a visible cap error', async () => {
    const { f, capture, ports, connect, errors } = fixture(true);
    const p = ports(); p.resolveEditImageMediaForApi = async () => { throw Error('offline'); };
    await finish(f, createEditImageReferenceCommands(() => p, {
        uploadEnabled: () => true, store: async x => x, paste: async () => null, material: async () => null,
    }).appendEditImageUploadedRefs(['fallback']));
    expect(f.ports.node.settings?.editImageReferenceImages).toEqual(['fallback']);
    connect(Array.from({ length: EDIT_IMAGE_MAX_REFERENCES }, () => 'linked'));
    await capture().appendEditImageUploadedRefs(['excess']);
    expect(errors[errors.length - 1]).toContain('参考图最多');
});
it('rejects non-image pasted content without a document write', async () => {
    const { f, io, capture } = fixture(); io.paste = async () => null;
    expect(await capture().handleEditImageRefPaste('https://test/text')).toBe(false);
    expect(await capture().handleEditImageRefPaste('not a URL')).toBe(false);
    expect(f.ports.node.settings?.editImageReferenceImages).toBeUndefined();
});
