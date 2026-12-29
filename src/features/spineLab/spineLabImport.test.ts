import { expect, it } from 'vitest';
import { collectSpineDrop, spineAtlasImage, spineSkeletonFile } from './spineLabImport';
import { emptySpineProject, readSpineProject, type SpineSource } from './spineLab';

const file = (name: string, path = '') => { const result = new File(['test'], name); Object.defineProperty(result, 'webkitRelativePath', { value: path, configurable: true }); return result; };
it('traverses all directory batches, retains nested paths, and pairs Unity Spine files without mixing same-named textures', async () => {
    const a = file('pet.png'), b = file('pet.skel.bytes'), c = file('pet.atlas.txt');
    const entry = (f: File) => ({ name: f.name, isFile: true, isDirectory: false, file: (done: (f: File) => void) => done(f) });
    const batches = [[entry(a)], [entry(b), entry(c)], []];
    const directory = { name: 'pet', isDirectory: true, isFile: false, createReader: () => ({ readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() || []) }) };
    const data = { files: [], items: [{ kind: 'file', webkitGetAsEntry: () => directory }] } as unknown as DataTransfer;
    const files = await collectSpineDrop(data, new AbortController().signal);
    expect(files.map(f => f.webkitRelativePath)).toEqual(['pet/pet.png', 'pet/pet.skel.bytes', 'pet/pet.atlas.txt']);
    expect(spineSkeletonFile(b)).toBe(true); expect(spineSkeletonFile(file('pet.skel'))).toBe(true); expect(spineSkeletonFile(file('pet.json'))).toBe(true);
    const other = file('pet.png', 'other/pet.png');
    expect(spineAtlasImage([...files, other], 'pet/pet.atlas.txt', 'pet.png')).toBe(a);
    expect(() => spineAtlasImage([other], 'pet/pet.atlas.txt', 'pet.png')).toThrow('缺少');
    expect(() => spineAtlasImage(files, 'pet/pet.atlas.txt', '../pet.png')).toThrow('路径');
    expect(() => spineAtlasImage([file('pet.png'), file('pet.png')], 'pet.atlas', 'pet.png')).toThrow('重复');
    const controller = new AbortController(); controller.abort();
    await expect(collectSpineDrop(data, controller.signal)).rejects.toThrow();
});

it('restores original Spine source and long animation durations, and rejects broken source without modifying the draft', () => {
    const source: SpineSource = { skeletonName: 'pet.skel.bytes', skeletonData: 'AA==', binary: true, atlasName: 'pet.atlas.txt', atlasText: 'pet.png\nsize:64,64\n', version: '4.2.43', boneCount: 55, slotCount: 13,
        bounds: { x: -30, y: 0, width: 60, height: 80 }, pages: [{ name: 'pet.png', media: { width: 64, height: 64, assetId: 'original-atlas', url: '' } }] };
    const original = { ...emptySpineProject(), source, clips: [{ id: 'source-0', name: 'idle', duration: 45, loop: true, enabled: true, tracks: {} }] };
    expect(readSpineProject(JSON.parse(JSON.stringify(original)))).toMatchObject(original);
    expect(readSpineProject({ ...original, source: { ...source, version: '4.2' } }).source?.version).toBe('4.2');
    expect(() => readSpineProject({ ...original, source: { ...source, pages: [] } })).toThrow('原始工程');
    expect(() => readSpineProject({ ...original, source: { ...source, version: '3.8.99' } })).toThrow('4.2');
    expect(() => readSpineProject({ ...original, source: { ...source, pages: [{ ...source.pages[0], name: '../pet.png' }] } })).toThrow('图集');
    expect(original.source.pages[0].media.assetId).toBe('original-atlas');
});
