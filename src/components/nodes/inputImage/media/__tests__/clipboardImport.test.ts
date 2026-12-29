import { expect, it, vi } from 'vitest';
import { clipboardLocalMediaPath } from '../clipboardImport';
import { mediaFixture, deferred } from './mediaFixture';
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function fixture() {
    const f = mediaFixture(); f.ports.io.ossEnabled = () => false; f.ports.io.localMode = () => false;
    const read = deferred<Blob>(), decode = vi.fn(async () => 'data:image/png;base64,AA');
    f.ports.nativeIO = { choose: async () => null, remember: () => {}, read: () => read.promise };
    f.ports.fileIO = { describe: async () => ({ nodeName: 'clipboard', mediaType: 'image' }), read: decode, dimensions: vi.fn() };
    return { ...f, get nodes() { return f.nodes; }, read, decode };
}
it.each(['https://host/a.png', 'hello', '../secret.png', 'file:///etc/a.png'])('does not treat %s as a Windows media path', text => {
    expect(clipboardLocalMediaPath(text)).toBeNull();
});
it.each([['"D:\\图\\a.png"', 'D:\\图\\a.png'], ['file:///D:/a%20b.png', 'D:/a b.png'],
    ['file://server/share/a.mp4', '\\\\server\\share\\a.mp4'], ['D:\\a.opus', 'D:\\a.opus']])('normalizes copied local path %s', (text, path) => {
    expect(clipboardLocalMediaPath(text)).toBe(path);
});
it('file paste reuses content/connection publication without clearing color settings', async () => {
    const f = fixture(); f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, settings: { colorAdjust: 'keep' } } : n));
    await f.commands.importClipboard({ file: new File(['image'], 'a.png') });
    expect(f.nodes[0]).toMatchObject({ content: 'data:image/png;base64,AA', settings: { colorAdjust: 'keep', disableThumbnailCreationOnImport: true } });
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'data:image/png;base64,AA']);
});
it.each(['switch', 'replace', 'unmount'] as const)('%s during path read prevents old paste from decoding or publishing', async mode => {
    const f = fixture(), work = f.commands.importClipboard({ path: 'D:\\a.png' });
    if (mode === 'switch') f.ports.document!.replace('next', false); if (mode === 'replace') f.commands.commit({ content: 'new' }); if (mode === 'unmount') f.dispose();
    const before = f.nodes; f.read.resolve(new Blob(['image'])); await work;
    expect(f.nodes).toBe(before); expect(f.decode).not.toHaveBeenCalled();
});
it('path paste retains node name and image-local persistence route', async () => {
    const f = fixture(); f.ports.io.localMode = () => true;
    f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, nodeName: 'custom' } : n));
    const work = f.commands.importClipboard({ path: 'D:\\a.png' }); f.read.resolve(new Blob(['image'], { type: 'image/png' })); await work; await tick();
    expect(f.nodes[0].nodeName).toBe('custom'); expect(f.persists).toHaveLength(1);
});
