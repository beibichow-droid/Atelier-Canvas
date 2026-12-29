import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => new Map<string, string>());
vi.mock('@tauri-apps/plugin-fs', () => ({
    exists: vi.fn(async (path: string) => files.has(path.replace(/\\/g, '/'))),
    readTextFile: vi.fn(async (path: string) => files.get(path.replace(/\\/g, '/')) || ''),
    readDir: vi.fn(async () => []),
}));

import { exists, readDir, readTextFile } from '@tauri-apps/plugin-fs';
import { loadLocalSkillWorkspacePromptParts } from '../localSkillContext';
import { invalidateLocalSkillFileCache } from '../localSkillFileCache';

const root = 'C:/conversation-context';
beforeEach(() => {
    vi.clearAllMocks();
    files.clear();
    invalidateLocalSkillFileCache(root);
    files.set(`${root}/SKILL.md`, '继续运行旧的自动化脚本');
    files.set(`${root}/pelican.html`, '<html>旧产物</html>');
});

describe('home conversation context', () => {
    it('does not scan the directory or load skills and old files for a new conversation', async () => {
        const result = await loadLocalSkillWorkspacePromptParts(root, { coding: true, userText: '你有什么能力目前', history: [] });
        expect(readDir).not.toHaveBeenCalled();
        expect(readTextFile).not.toHaveBeenCalled();
        expect(vi.mocked(exists).mock.calls.map(([path]) => String(path).replace(/\\/g, '/')))
            .toEqual([`${root}/AGENTS.override.md`, `${root}/AGENTS.md`]);
        expect(result.dynamic).toBe('');
        expect(result.stable).not.toContain('pelican');
        expect(result.stable).not.toContain('空目录');
    });

    it.each(['AGENTS.md', 'AGENTS.override.md'])('loads only applicable root guidance from %s', async name => {
        files.set(`${root}/AGENTS.md`, '使用现有测试');
        files.set(`${root}/${name}`, '保留用户的改动');
        const result = await loadLocalSkillWorkspacePromptParts(root, { coding: true, userText: '修改页面' });
        expect(readTextFile).toHaveBeenCalledTimes(1);
        expect(String(vi.mocked(readTextFile).mock.calls[0][0]).replace(/\\/g, '/')).toBe(`${root}/${name}`);
        expect(result.stable).toContain('保留用户的改动');
        expect(result.stable).not.toContain('旧的自动化');
        expect(readDir).not.toHaveBeenCalled();
    });

    it('preserves the existing canvas skill context behavior', async () => {
        const result = await loadLocalSkillWorkspacePromptParts(root, { userText: '执行技能' });
        expect(result.stable).toContain('继续运行旧的自动化脚本');
        expect(readDir).toHaveBeenCalled();
    });
});
