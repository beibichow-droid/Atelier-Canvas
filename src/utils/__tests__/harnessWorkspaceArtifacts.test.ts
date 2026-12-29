import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), directories: new Set<string>(), mkdir: vi.fn(), exists: vi.fn(), blob: vi.fn() }));
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/'), appDataDir: async () => 'C:/app' }));
vi.mock('@tauri-apps/plugin-fs', () => ({
    exists: f.exists, mkdir: f.mkdir,
    lstat: async (p: string) => ({ isDirectory: f.directories.has(p), isFile: f.files.has(p), isSymlink: false, size: f.files.get(p)?.length }),
    readFile: async (p: string) => f.files.get(p),
    writeFile: async (p: string, bytes: Uint8Array) => { f.files.set(p, bytes); },
}));
vi.mock('../localSkillInstructions', () => ({}));
vi.mock('../localSkillFileEvents', () => ({ emitLocalSkillFileWrite: vi.fn() }));
vi.mock('../historyLocalAssetResolve', () => ({ readLocalOriginalAssetBlob: f.blob }));
import { ensureHarnessDirectory } from '../harnessSkillImport';
import { hasHarnessArtifacts, saveHarnessImageArtifacts } from '../harnessWorkspaceArtifacts';
beforeEach(() => {
    vi.clearAllMocks(); f.files.clear(); f.directories.clear(); f.directories.add('C:/work');
    f.exists.mockImplementation(async p => f.directories.has(p) || f.files.has(p));
    f.mkdir.mockImplementation(async p => { if (f.directories.has(p)) throw Error('already exists'); f.directories.add(p); });
});
it('accepts a directory created by a concurrent reference download, but preserves real mkdir failures', async () => {
    const paths = await Promise.all([ensureHarnessDirectory('C:/work', 'inputs/references'), ensureHarnessDirectory('C:/work', 'inputs/references')]);
    expect(paths).toEqual(['C:/work/inputs/references', 'C:/work/inputs/references']);
    f.mkdir.mockRejectedValueOnce(Error('disk full'));
    await expect(ensureHarnessDirectory('C:/work', 'missing')).rejects.toThrow('disk full');
});
it('saves a verified video and the actual prompt without submitting another generation', async () => {
    const bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]);
    f.blob.mockResolvedValue(new Blob([bytes], { type: 'video/mp4' }));
    const paths = await saveHarnessImageArtifacts({ id: 'video-one', type: 'video', status: 'completed', url: '', time: '', _assetId: 'original', prompt: '蓝色圆球滚动', harnessImage: { workspaceRoot: 'C:/work', scope: 'studio-home:C%3A%2Fwork:test', messageId: 'reply', requestId: 'video-one', modelId: 'video-model', ratio: '16:9', resolution: '720p', duration: '6', phase: 'running' } });
    expect(paths).toEqual(['outputs/videos/video-one-1.mp4', 'outputs/videos/video-one.prompt.md', 'outputs/videos/video-one.json']);
    expect(f.files.get(`C:/work/${paths[0]}`)).toEqual(bytes);
    expect(new TextDecoder().decode(f.files.get(`C:/work/${paths[1]}`))).toContain('蓝色圆球滚动');
    f.blob.mockResolvedValue(new Blob(['not a video']));
    await expect(saveHarnessImageArtifacts({ id: 'bad', type: 'video', status: 'completed', url: '', time: '', _assetId: 'bad', harnessImage: { scope: 'studio-home:C%3A%2Fwork:test', messageId: 'reply', requestId: 'bad', modelId: 'v', ratio: '', resolution: '', phase: 'running' } })).rejects.toThrow('不是可识别');
});
it('saves the complete submitted prompt when the history list only retains a preview', async () => {
    f.blob.mockResolvedValue(new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], { type: 'video/mp4' }));
    const prompt = '完整提示词：蓝球缓慢滚动，保持白底，镜头固定，最后停在画面中央。';
    const paths = await saveHarnessImageArtifacts({ id: 'full-prompt', type: 'video', status: 'completed', url: '', time: '', _assetId: 'video', prompt: '完整提示词：蓝球…',
        harnessImage: { prompt, scope: 'studio-home:C%3A%2Fwork:test', messageId: 'reply', requestId: 'video', modelId: 'v', ratio: '', resolution: '', phase: 'running' } });
    expect(new TextDecoder().decode(f.files.get(`C:/work/${paths[1]}`))).toContain(prompt);
    expect(JSON.parse(new TextDecoder().decode(f.files.get(`C:/work/${paths[2]}`))).prompt).toBe(prompt);
});
it('saves real audio and its full narration text, rejecting mislabeled data',async()=>{
    const bytes=new TextEncoder().encode('RIFF0000WAVEfmt actual-audio');f.blob.mockResolvedValue(new Blob([bytes],{type:'audio/wav'}));
    const item={id:'voice',type:'audio' as const,status:'completed' as const,url:'',time:'',modelName:'speech',progress:100,_audioAssetId:'voice-asset',prompt:'旁白完整文字',harnessImage:{scope:'studio-home:C%3A%2Fwork:test',messageId:'reply',requestId:'voice',modelId:'speech',ratio:'',resolution:'',phase:'running' as const}};
    const paths=await saveHarnessImageArtifacts(item);expect(paths[0]).toBe('outputs/audio/voice-1.wav');expect(new TextDecoder().decode(f.files.get(`C:/work/${paths[1]}`))).toContain('旁白完整文字');
    f.blob.mockResolvedValue(new Blob(['<html>not audio</html>']));await expect(saveHarnessImageArtifacts({...item,id:'bad-audio'})).rejects.toThrow('不是可识别');
});
it('saves a real GLB plus tool archives, requiring the original bytes of every artifact', async () => {
    const model = new Blob(['glTF-model']), archive = new Blob(['actual-zip']);
    f.blob.mockImplementation(async id => id === 'glb' ? model : id === 'zip' ? archive : null);
    const item = { id: 'model', type: '3d' as const, status: 'completed' as const, url: '', time: '', _assetId: 'glb', harnessImage: { scope: 'studio-home:C%3A%2Fwork:test', messageId: 'reply', requestId: 'model', modelId: 'local', ratio: '', resolution: '', phase: 'running' as const, toolbox: { id: 'hd2d-optimize', parameters: {}, files: [{ name: 'project.zip', assetId: 'zip', url: '', bytes: archive.size, mimeType: 'application/zip' }] } } };
    const paths = await saveHarnessImageArtifacts(item);
    expect(paths).toContain('outputs/models/model-1.glb');
    expect(paths).toContain('outputs/tools/model/project.zip');
    expect(new TextDecoder().decode(f.files.get('C:/work/outputs/tools/model/project.zip'))).toBe('actual-zip');
    f.blob.mockImplementation(async id => id === 'glb' ? model : null);
    await expect(saveHarnessImageArtifacts(item)).rejects.toThrow('原始文件无法回读');
});
it('saves partial tool artifacts while leaving an ordinary failed generation ineligible', async () => {
    const blob = new Blob([new Uint8Array([137, 80, 78, 71, 0])], { type: 'image/png' });
    f.blob.mockResolvedValue(blob);
    const item = { id: 'partial', type: 'image' as const, status: 'failed' as const, url: 'blob:layer', time: '', _assetId: 'layer', harnessImage: { workspaceRoot: 'C:/work', scope: 'studio-home:C%3A%2Fwork:test', messageId: 'reply', requestId: 'partial', modelId: 'local', ratio: '', resolution: '', phase: 'running' as const, toolbox: { id: 'layers', parameters: {}, files: [{ name: 'layer.png', assetId: 'layer', url: '', bytes: blob.size, mimeType: 'image/png' }] } } };
    expect(hasHarnessArtifacts(item)).toBe(true);
    expect(hasHarnessArtifacts({ ...item, harnessImage: { ...item.harnessImage, toolbox: undefined } })).toBe(false);
    expect(await saveHarnessImageArtifacts(item)).toContain('outputs/tools/partial/layer.png');
    expect(item.status).toBe('failed');
});
