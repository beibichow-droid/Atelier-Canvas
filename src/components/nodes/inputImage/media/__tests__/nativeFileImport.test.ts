import { expect, it, vi } from 'vitest';
import { mediaFixture, deferred } from './mediaFixture';
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function fixture() {
    const f = mediaFixture(), choose = deferred<string | null>(), read = deferred<Blob>();
    f.ports.io.ossEnabled = () => false; f.ports.io.localMode = () => false;
    const remember = vi.fn(), nativeRead = vi.fn(() => read.promise);
    f.ports.nativeIO = { choose: () => choose.promise, remember, read: nativeRead };
    f.ports.fileIO = { describe: async file => ({ nodeName: file.name.replace('.png', ''), mediaType: 'image' }),
        read: async () => 'data:image/png;base64,AA', dimensions: async () => ({ width: 512, height: 256 }) };
    return { ...f, get nodes() { return f.nodes; }, choose, read, remember, nativeRead };
}
it('canceling the native dialog leaves an existing upload alive', async () => {
    const f = fixture(); f.ports.io.ossEnabled = () => true;
    const upload = f.commands.uploadFile(new File(['image'], 'a.png')), dialog = f.commands.pickNativeFile();
    f.choose.resolve(null); await dialog; expect(f.nativeRead).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    f.uploads[0].resolve({ remoteUrl: 'https://test/images/a.png', displayUrl: 'https://test/thumbnails/a.webp', mediaType: 'image' });
    await upload; expect(f.nodes[0].content).toBe('https://test/thumbnails/a.webp');
});
it('native path, title and native-only color reset survive shared import, without duplicate disk reads', async () => {
    const f = fixture(); f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, settings: { colorAdjust: 'old', lutColor: 'keep' } } : n));
    const work = f.commands.pickNativeFile(); f.choose.resolve('D:\\images\\test.png'); await tick(); f.read.resolve(new Blob(['png'], { type: 'image/png' })); await work;
    expect(f.nativeRead).toHaveBeenCalledTimes(1); expect(f.remember).toHaveBeenCalledWith('D:\\images\\test.png');
    expect(f.nodes[0]).toMatchObject({ _localFilePath: 'D:\\images\\test.png', nodeName: 'test', settings: { lutColor: 'keep' } });
    expect(f.nodes[0].settings?.colorAdjust).toBeUndefined();
});
it.each(['switch', 'unmount', 'replace'] as const)('%s while choosing rejects selection before disk read', async mode => {
    const f = fixture(), work = f.commands.pickNativeFile();
    if (mode === 'switch') f.ports.document!.replace('next', false); if (mode === 'unmount') f.dispose();
    if (mode === 'replace') f.commands.commit({ content: 'new' });
    const before = f.nodes; f.choose.resolve('D:\\image.png'); await work;
    expect(f.nodes).toBe(before); expect(f.nativeRead).not.toHaveBeenCalled();
});
it('switch while reading rejects the file before upload or content decode', async () => {
    const f = fixture(), work = f.commands.pickNativeFile(); f.choose.resolve('D:\\image.png'); await tick();
    f.ports.document!.replace('next', false); f.read.resolve(new Blob(['image'])); await work;
    expect(f.nodes[0].content).toBe('https://test/old.png'); expect(f.uploads).toHaveLength(0);
});
it('a manual resize while dialog is open survives selected image autofit', async () => {
    const f = fixture(), work = f.commands.pickNativeFile();
    f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, width: 777, height: 444, settings: { hasCustomSize: true } } : n));
    f.choose.resolve('D:\\image.png'); await tick(); f.read.resolve(new Blob(['image'])); await work;
    expect(f.nodes[0]).toMatchObject({ width: 777, height: 444, settings: { hasCustomSize: true, imageSize: '512×256' } });
});
it('only the newest overlapping dialog may start a disk read', async () => {
    const f = fixture(), second = deferred<string | null>();
    f.ports.nativeIO!.choose = vi.fn().mockReturnValueOnce(f.choose.promise).mockReturnValueOnce(second.promise);
    const old = f.commands.pickNativeFile(), newer = f.commands.pickNativeFile();
    second.resolve(null); await newer; f.choose.resolve('D:\\old.png'); await old;
    expect(f.nativeRead).not.toHaveBeenCalled();
});
it('a disk read failure is reported without replacing the existing media', async () => {
    const f = fixture(), work = f.commands.pickNativeFile(); f.choose.resolve('D:\\image.png'); await tick();
    f.read.reject(new Error('disk')); await work;
    expect(f.nodes[0].content).toBe('https://test/old.png'); expect(f.warnings).toEqual(['选择本地图片失败']);
});
