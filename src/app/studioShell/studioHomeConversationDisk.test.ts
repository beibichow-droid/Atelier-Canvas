import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { readLocalSkillRecord, writeLocalSkillRecord } from '../../utils/localSkillSessionDb';
import { removeLocalSkillOutputFiles } from '../../utils/localSkillWorkspace';
import { conversationFolderName, conversationTranscript, getStudioHomeConversationDirectory, getStudioHomeLocalSkillCreatedFiles, registerStudioHomeLocalSkillWorkspace, removeStudioHomeLocalSkillThread, revealStudioHomeConversationFolder } from './studioHomeLocalSkill';
import { getStudioHomeThreads, upsertStudioHomeThread } from './studioHomeThreads';
import { STUDIO_HOME_LOCAL_SKILL_LS_KEY } from './studioHomeLocalSkillMessages';

const bridge = vi.hoisted(() => ({ invoke: vi.fn(), history: vi.fn() }));
vi.mock('@tauri-apps/api/core', async original => ({ ...await original<typeof import('@tauri-apps/api/core')>(), invoke: bridge.invoke }));
vi.mock('../../utils/historySqlite', async original => ({ ...await original<typeof import('../../utils/historySqlite')>(), historySqliteGetById: bridge.history }));
vi.mock('../../utils/localSkillWorkspaceRecord', () => ({ schedulePersistLocalSkillWorkspaceSessions: vi.fn(), persistLocalSkillWorkspaceMarker: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({
    exists: async (path: string) => fs.stat(path).then(() => true, () => false),
    readTextFile: (path: string) => fs.readFile(path, 'utf8'),
    mkdir: (path: string) => fs.mkdir(path, { recursive: true }),
    writeTextFile: (path: string, content: string) => fs.writeFile(path, content),
    rename: (from: string, to: string) => fs.rename(from, to),
    readDir: (path: string) => fs.readdir(path),
    lstat: async (path: string) => {
        const info = await fs.lstat(path);
        return { size: info.size, birthtime: info.birthtime, mtime: info.mtime, isDirectory: info.isDirectory(), isFile: info.isFile(), isSymlink: info.isSymbolicLink() };
    },
    remove: async (path: string) => {
        if (!resolve(path).startsWith(resolve(root) + (process.platform === 'win32' ? '\\' : '/'))) throw new Error('Outside fixture');
        if ((await fs.lstat(path)).isDirectory()) await fs.rmdir(path);
        else await fs.unlink(path);
    },
}));

let root: string;
const values = new Map<string, string>();
beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'atelier-conversation-'));
    values.clear();
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { __TAURI__: {}, localStorage: storage, setTimeout, clearTimeout, dispatchEvent: vi.fn() });
    bridge.invoke.mockResolvedValue(undefined);
});
afterEach(async () => {
    vi.unstubAllGlobals();
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !root.includes('atelier-conversation-')) throw new Error('Invalid fixture');
    await fs.rm(root, { recursive: true, force: true });
});

it('uses the clicked legacy thread and removes its on-disk transcript, saved media and checkpoints', async () => {
    const id = 'disk-fixture';
    const time = new Date(2026, 10, 16).getTime();
    const messages = [{ role: 'user', content: '海报 设计', timestamp: time, id: 'u' }, { role: 'assistant', content: '已生成', id: 'a', timestamp: time, imageGenerations: [{ historyIds: ['poster'] }] }];
    const relative = conversationFolderName('海报 设计', new Date(time));
    const directory = join(root, relative);
    const file = 'outputs/images/poster-1.png';
    const peer = { rootPath: root, threadId: 'peer', modelId: '', messages: [{ role: 'user', content: '另外一条', timestamp: time }] };
    values.set(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ activeRoot: root, activeThread: peer.threadId, byRoot: { peer, [id]: { rootPath: root, threadId: id, messages, modelId: '' } } }));
    await fs.mkdir(directory);
    await fs.mkdir(dirname(join(root, file)), { recursive: true });
    await fs.writeFile(join(root, file), 'test image');
    await fs.writeFile(join(root, '自己的文件.txt'), 'keep');
    await fs.writeFile(join(directory, '对话.md'), conversationTranscript(messages));
    const transcript = join(root, conversationFolderName('另外一条', new Date(time)), '对话.md');
    await fs.mkdir(dirname(transcript));
    await fs.writeFile(transcript, 'peer transcript');
    await writeLocalSkillRecord('result:' + id + ':abcdef', 'old result');
    await writeLocalSkillRecord('result:peer:abcdef', 'keep');
    bridge.history.mockResolvedValue({ id: 'poster', status: 'completed', harnessImage: { scope: conversationScopeKey('studio-home', root, id), workspaceRoot: root, workspaceFiles: [file], workspaceSaveState: 'saved' } });

    const target = await getStudioHomeConversationDirectory(root, id);
    expect(resolve(target)).toBe(resolve(directory));
    await revealStudioHomeConversationFolder(target);
    expect(bridge.invoke).toHaveBeenCalledWith('open_folder_in_explorer', { path: target });
    const files = await getStudioHomeLocalSkillCreatedFiles(root, id);
    expect(files).toEqual([{ relPath: file, historyId: 'poster' }]);
    await removeStudioHomeLocalSkillThread(root, id, files);
    for (const gone of [file, relative]) await expect(fs.stat(join(root, gone))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(transcript, 'utf8')).toBe('peer transcript');
    expect(await fs.readFile(join(root, '自己的文件.txt'), 'utf8')).toBe('keep');
    expect(await readLocalSkillRecord('result:' + id + ':abcdef')).toBeUndefined();
    expect(await readLocalSkillRecord('result:peer:abcdef')).toBe('keep');
    expect(Object.keys(JSON.parse(values.get(STUDIO_HOME_LOCAL_SKILL_LS_KEY)!).byRoot)).toEqual(['peer']);
});

it('removes the selected conversation in one attempt while keeping a changed output also listed in history', async () => {
    const id = 'changed-file-fixture';
    const title = '修改日期';
    const time = Date.now();
    const changed = 'tools/fit_stroke.py';
    const other = 'poster.txt';
    const edits = [changed, other].map(relPath => ({
        relPath, path: join(root, relPath), created: true, undoId: id + relPath, added: 1, removed: 0,
    }));
    for (const edit of edits) {
        await fs.mkdir(dirname(edit.path), { recursive: true });
        await fs.writeFile(edit.path, 'generated');
        await writeLocalSkillRecord('undo:' + edit.undoId, { rootPath: root, absPath: edit.path, existed: false, writtenContent: 'generated' });
    }
    const messages = [{ role: 'user', content: title, timestamp: time }, {
        role: 'assistant', content: '完成', timestamp: time, localSkillEdits: edits, imageGenerations: [{ historyIds: ['duplicate-output'] }],
    }];
    bridge.history.mockResolvedValue({ id: 'duplicate-output', status: 'completed', harnessImage: { scope: conversationScopeKey('studio-home', root, id), workspaceFiles: [changed] } });
    values.set(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ byRoot: { [id]: { rootPath: root, threadId: id, messages } } }));
    upsertStudioHomeThread({ id, rootPath: root, kind: 'local-skill', title });
    const directory = join(root, conversationFolderName(title, new Date(time)));
    await fs.mkdir(directory);
    await fs.writeFile(join(directory, '对话.md'), conversationTranscript(messages));
    const files = await getStudioHomeLocalSkillCreatedFiles(root, id);
    await fs.writeFile(join(root, changed), 'manual change');

    expect(await removeStudioHomeLocalSkillThread(root, id, files)).toEqual([changed]);
    expect(await fs.readFile(join(root, changed), 'utf8')).toBe('manual change');
    for (const gone of [join(root, other), directory]) await expect(fs.stat(gone)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(JSON.parse(values.get(STUDIO_HOME_LOCAL_SKILL_LS_KEY)!).byRoot).not.toHaveProperty(id);
    expect(getStudioHomeThreads().some(thread => thread.id === id)).toBe(false);
});

it('preserves changed transcripts and refuses file deletion through a junction', async () => {
    const shared = join(root, 'shared');
    const linked = join(root, 'link');
    await fs.mkdir(shared);
    await fs.symlink(shared, linked, 'junction');
    await fs.writeFile(join(shared, '对话.md'), 'manual change');
    await expect(removeLocalSkillOutputFiles(root, { paths: [], transcript: { relPath: 'shared/对话.md', content: 'original' } })).rejects.toThrow('与会话内容不同');
    await expect(removeLocalSkillOutputFiles(root, { paths: ['link/对话.md'] })).rejects.toThrow('链接目录');
    expect(await fs.readFile(join(shared, '对话.md'), 'utf8')).toBe('manual change');
});


it('cleans a dedicated folder including a verified command output while preserving pre-existing inputs', async () => {
    const id = 'command-fixture';
    registerStudioHomeLocalSkillWorkspace(root);
    const directory = join(root, '生成文件_20261116');
    await fs.mkdir(directory);
    const rel = '作品/片头.mp4';
    await fs.mkdir(dirname(join(directory, rel)));
    await fs.writeFile(join(directory, rel), 'temporary film');
    const input = join(directory, '参考图.png');
    await fs.writeFile(input, 'original');
    await fs.utimes(input, new Date(2000, 0), new Date(2000, 0));
    const time = (await fs.stat(join(directory, rel))).birthtimeMs;
    const messages = [{ role: 'user', content: '生成文件', timestamp: time - 500 },
        { role: 'assistant', content: '完成', timestamp: time - 100, endedAt: time + 2000, toolSteps: [{ ok: true, tool: 'run_command' }], taskResult: { artifacts: [rel, '参考图.png'] } }];
    values.set(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ byRoot: { [id]: { rootPath: directory, threadId: id, messages } } }));
    await fs.writeFile(join(directory, '对话.md'), conversationTranscript(messages));
    expect(resolve(await getStudioHomeConversationDirectory(directory, id))).toBe(directory);
    const files = await getStudioHomeLocalSkillCreatedFiles(directory, id);
    expect(files).toEqual([{ relPath: rel, stamp: expect.any(String) }]);
    await removeStudioHomeLocalSkillThread(directory, id, files);
    expect(await fs.readdir(directory)).toEqual(['参考图.png']);
    expect(await fs.readFile(input, 'utf8')).toBe('original');
});

it('keeps the transcript that another branch shares, and declines to open a workspace without a conversation folder', async () => {
    const messages = [{ role: 'user', content: '同一标题', timestamp: Date.now() }];
    registerStudioHomeLocalSkillWorkspace(root);
    const dir = join(root, conversationFolderName('同一标题'));
    await fs.mkdir(dir);
    await fs.writeFile(join(dir, '对话.md'), conversationTranscript(messages));
    const byRoot = Object.fromEntries(['branch-a', 'branch-b', 'empty'].map(id => [id, { rootPath: root, threadId: id, messages: id === 'empty' ? [] : messages }]));
    values.set(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ byRoot }));
    await expect(getStudioHomeConversationDirectory(root, 'empty')).rejects.toThrow('尚无独立');
    await removeStudioHomeLocalSkillThread(root, 'branch-a', []);
    expect(await fs.readFile(join(dir, '对话.md'), 'utf8')).toBe(conversationTranscript(messages));
    await removeStudioHomeLocalSkillThread(root, 'branch-b', []);
    await expect(fs.stat(dir)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await fs.stat(root)).isDirectory()).toBe(true);
});

it('materializes a legacy transcript on first reveal without switching conversations', async () => {
    const id = 'before-transcripts';
    registerStudioHomeLocalSkillWorkspace(root);
    const messages = [{ role: 'user', content: '旧会话', timestamp: new Date(2026, 10, 1).getTime() }];
    upsertStudioHomeThread({ id, rootPath: root, kind: 'local-skill', title: '重命名之后' });
    values.set(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ activeThread: 'other', byRoot: { [id]: { rootPath: root, threadId: id, messages } } }));
    const copy = await getStudioHomeConversationDirectory(root, id);
    await expect(fs.stat(copy)).rejects.toMatchObject({ code: 'ENOENT' });
    const target = await getStudioHomeConversationDirectory(root, id, true);
    expect(target).toBe(copy);
    expect(await fs.readFile(join(target, '对话.md'), 'utf8')).toBe(conversationTranscript(messages));
    expect(JSON.parse(values.get(STUDIO_HOME_LOCAL_SKILL_LS_KEY)!).activeThread).toBe('other');
});
