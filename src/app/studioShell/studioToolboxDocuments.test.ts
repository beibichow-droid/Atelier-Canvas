import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ files: new Map<string, Uint8Array>() }));
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: async (path: string) => f.files.has(path), readFile: async (path: string) => f.files.get(path), lstat: async (path: string) => { if (!f.files.has(path)) throw new Error('missing file'); return { isFile: true, isSymlink: false, size: f.files.get(path)!.length }; } }));
vi.mock('../../utils/harnessWorkspaceArtifacts', () => ({ harnessWorkspaceFromScope: () => 'C:/work', saveHarnessWorkspaceFile: async (root: string, path: string, bytes: Uint8Array) => { f.files.set(`${root}/${path}`, bytes); return path; } }));
import { readToolboxDocument, saveToolboxDocument } from './studioToolboxDocuments';
const context = { scope: 'studio-home:C%3A%2Fwork:test', workspaceRoot: 'C:/work', messageId: 'reply', files: [], prefs: { auto: true }, onCreated: async () => {} };
beforeEach(() => f.files.clear());
it('reuses a persisted document receipt after restart only when every original file still matches', async () => {
    expect(await readToolboxDocument(context, 'receipt')).toBeUndefined();
    const reference = await saveToolboxDocument(context, 'receipt', { files: [{ name: 'story.md', blob: new Blob(['actual story']) }], details: { title: 'story' } });
    expect(reference).toMatchObject({ status: 'completed', historyIds: [], files: ['outputs/tools/receipt/story.md'] });
    expect(await readToolboxDocument(context, 'receipt')).toEqual(reference);
    f.files.set('C:/work/outputs/tools/receipt/story.md', new TextEncoder().encode('edited story'));
    await expect(readToolboxDocument(context, 'receipt')).rejects.toThrow('被修改');
});
it('refuses a document receipt from another workspace', async () => {
    await expect(saveToolboxDocument({ ...context, workspaceRoot: 'D:/other' }, 'receipt', { files: [], details: {} })).rejects.toThrow('不一致');
});
