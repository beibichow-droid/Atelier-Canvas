import { beforeEach, expect, it, vi } from 'vitest';
const files = vi.hoisted(() => new Map<string, string>());
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => '') }));
vi.mock('@tauri-apps/api/path', () => ({ appDataDir: async () => 'C:/AppData/Atelier' }));
vi.mock('@tauri-apps/plugin-fs', () => ({ mkdir: vi.fn(async () => {}),
    stat: vi.fn(async () => ({ isDirectory: true })),
    exists: vi.fn(async (path: string) => files.has(path.replace(/\\/g, '/'))),
    rename: vi.fn(async (from: string, to: string) => { const key = from.replace(/\\/g, '/'); files.set(to.replace(/\\/g, '/'), files.get(key)!); files.delete(key); }),
    remove: vi.fn(async (path: string) => { files.delete(path.replace(/\\/g, '/')); }),
    readTextFile: vi.fn(async (path: string) => { const content = files.get(path.replace(/\\/g, '/')); if (content === undefined) throw new Error('missing'); return content; }),
    writeTextFile: vi.fn(async (path: string, content: string) => { files.set(path.replace(/\\/g, '/'), content); }),
}));
import { persistLocalSkillWorkspaceMarker, persistLocalSkillWorkspaceSessions, readLocalSkillWorkspaceMarker } from '../localSkillWorkspaceRecord';
import { stat } from '@tauri-apps/plugin-fs';
beforeEach(() => files.clear());

it('uses independent workspace identities and session index files even when both surfaces select the same directory', async () => {
    const canvasMarker = JSON.stringify({ kind: 'qiaodoumayi-local-skill-workspace', version: 1, id: 'canvas-id', path: 'D:/same', title: '画布名称', createdAt: 1, updatedAt: 2, lastOpenedAt: 3 });
    const canvasSessions = '{"version":1,"sessions":[{"id":"canvas-thread","title":"画布历史","updatedAt":1}]}';
    files.set('D:/same/.local-skill/workspace.json', canvasMarker);
    files.set('D:/same/.local-skill/sessions.json', canvasSessions);
    expect(await readLocalSkillWorkspaceMarker('D:/same', 'studio-home')).toBeNull();
    const home = await persistLocalSkillWorkspaceMarker('D:/same', 'studio-home');
    expect(home?.id).not.toBe('canvas-id');
    expect(home?.title).toBe('same');
    await persistLocalSkillWorkspaceSessions('D:/same', [{ id: 'home-thread', title: '首页记录', updatedAt: 10 }], 'studio-home');
    expect(files.get('D:/same/.local-skill/workspace.json')).toBe(canvasMarker);
    expect(files.get('D:/same/.local-skill/sessions.json')).toBe(canvasSessions);
    const homeIndex = [...files].find(([path]) => path.startsWith('C:/AppData/Atelier/harness/storages/workspace/studio-home/') && path.endsWith('/sessions.json'));
    expect(homeIndex).toBeDefined();
    expect(JSON.parse(homeIndex![1]).sessions.map((item: { id: string }) => item.id)).toEqual(['home-thread']);
    expect(files.has('D:/same/.local-skill/studio-home-sessions.json')).toBe(false);
    expect((await readLocalSkillWorkspaceMarker('D:/same', 'studio-home'))?.id).toBe(home?.id);
    expect((await readLocalSkillWorkspaceMarker('D:/same'))?.id).toBe('canvas-id');
});

it('migrates the old identity once and writes only application data for new sessions', async () => {
    const legacy = JSON.stringify({ kind: 'qiaodoumayi-local-skill-workspace', version: 1, id: 'existing', path: 'D:/project', title: '原工作区' });
    files.set('D:/project/.local-skill/workspace.json', legacy);
    const results = await Promise.all([persistLocalSkillWorkspaceMarker('D:/project'), persistLocalSkillWorkspaceMarker('D:/project')]);
    expect(results.map(item => item?.id)).toEqual(['existing', 'existing']);
    expect(files.get('D:/project/.local-skill/workspace.json')).toBe(legacy);
    expect([...files.keys()].filter(path => path.startsWith('D:/'))).toEqual(['D:/project/.local-skill/workspace.json']);
    files.delete('D:/project/.local-skill/workspace.json');
    expect((await readLocalSkillWorkspaceMarker('D:/project'))?.id).toBe('existing');
});

it('keeps the full session index and stable identity across Windows path spellings', async () => {
    const first = await persistLocalSkillWorkspaceMarker('D:/Many');
    const second = await persistLocalSkillWorkspaceMarker('d:\\Many\\');
    expect(second?.id).toBe(first?.id);
    await persistLocalSkillWorkspaceSessions('D:/Many', Array.from({ length: 100 }, (_, index) => ({ id: `thread-${index}`, title: `${index}`, updatedAt: index + 1 })));
    const index = [...files].find(([path]) => path.endsWith('/sessions.json'));
    expect(JSON.parse(index![1]).sessions).toHaveLength(100);
    expect([...files.keys()].every(path => path.startsWith('C:/AppData/Atelier/'))).toBe(true);
});

it('does not create the selected workspace when the directory no longer exists', async () => {
    vi.mocked(stat).mockRejectedValueOnce(new Error('directory missing'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
        expect(await persistLocalSkillWorkspaceMarker('D:/missing')).toBeNull();
        expect(files.size).toBe(0);
    } finally { warning.mockRestore(); }
});
