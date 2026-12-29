import { expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), renames: 0 }));

vi.mock('../../utils/tauriProxy', () => ({ isTauriEnvironment: () => true }));
vi.mock('../../utils/chatSqlite', () => ({ chatSqliteGetMeta: async () => null, chatSqliteSetMeta: async () => {} }));
vi.mock('../../utils/localSkillSessionDb', () => ({ readLocalSkillRecord: async () => undefined, writeLocalSkillRecord: async () => {} }));
vi.mock('@tauri-apps/plugin-fs', () => ({
    mkdir: async () => {},
    exists: async (path: string) => disk.files.has(path),
    remove: async (path: string) => { disk.files.delete(path); },
    // 写入有延迟，几次保存会交错；改名时临时文件不存在就报错，和真实文件系统一样。
    writeTextFile: async (path: string, text: string) => { await new Promise(resolve => setTimeout(resolve, 5)); disk.files.set(path, text); },
    rename: async (from: string, to: string) => {
        await new Promise(resolve => setTimeout(resolve, 1));
        const text = disk.files.get(from);
        if (text === undefined) throw new Error(`os error 2: ${from}`);
        disk.files.delete(from);
        disk.files.set(to, text);
        disk.renames++;
    },
}));

import { writeJsonFile } from './workspaceHarnessPersistence';

it('keeps overlapping saves of one file from failing and lands the latest body', async () => {
    await Promise.all(['checkpoint', 'image', 'final'].map(step => writeJsonFile('C:/cache/.threads/proj', 'pw_1.json', { step })));
    expect(disk.renames).toBe(3);
    expect([...disk.files.keys()].some(key => key.endsWith('.tmp'))).toBe(false);
    // Windows 盘符路径写盘前会换成反斜杠。
    expect(JSON.parse(disk.files.get('C:\\cache\\.threads\\proj\\pw_1.json')!)).toEqual({ step: 'final' });
});
