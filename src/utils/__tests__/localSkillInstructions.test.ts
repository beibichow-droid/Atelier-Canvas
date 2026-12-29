import { beforeEach, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({ files: new Map<string, string>(), directories: new Map<string, Array<{ kind: 'dir' | 'file'; name: string; relPath: string }>>() }));
vi.mock('../localSkillWorkspace', async original => ({
    ...await original<typeof import('../localSkillWorkspace')>(),
    findLocalSkillInstructionFile: vi.fn(async (path: string) => ['AGENTS.override.md', 'AGENTS.md'].find(name => fixtures.files.has(`${path.replace('C:/project/', '')}/${name}`)) || null),
    readLocalSkillText: vi.fn(async (_root: string, path: string) => {
        if (!fixtures.files.has(path)) throw new Error('Not found');
        return { content: fixtures.files.get(path)!, truncated: false };
    }),
    listLocalSkillDir: vi.fn(async (_root: string, path: string) => fixtures.directories.get(path) || []),
}));
import { formatBoundSkillPreface, listWorkspaceSkillRecords, listWorkspaceSkills, loadWorkspaceSkill, loadLocalSkillResource, localSkillNestedInstructions, localSkillRootInstructionOverlays, skillModelInvocationDisabled, withSkillModelInvocation, workspaceSkillArchiveSource, workspaceSkillFolderName } from '../localSkillInstructions';
import { findLocalSkillInstructionFile, listLocalSkillDir, readLocalSkillText } from '../localSkillWorkspace';

beforeEach(() => { fixtures.files.clear(); fixtures.directories.clear(); vi.clearAllMocks(); });

it('inlines a short skill and keeps a long skill or package as an index', () => {
    const short = formatBoundSkillPreface({ path: 'canvas:short', name: '短技能', content: '保留用户原图。' });
    expect(short).toContain('保留用户原图。');
    expect(short).toContain('技能正文已完整提供');
    const body = `---\nname: poster\ndescription: 先看参考图再出三版方向\n---\n${'步骤说明\n'.repeat(800)}`;
    const long = formatBoundSkillPreface({ path: 'package:poster', name: '封面海报', content: body, basePath: 'C:/skills/poster' }, '【已选用技能包：封面海报】');
    expect(long).toContain('【已选用技能包：封面海报】');
    expect(long).toContain('package:poster');
    expect(long).toContain('先看参考图再出三版方向');
    expect(long).toContain('load_skill');
    expect(long).not.toContain('步骤说明\n步骤说明');
    expect(long.length).toBeLessThan(body.length / 2);
});

it('reads companion files relative to the skill directory and rejects missing directories or escapes', async () => {
    const skill = { basePath: 'C:/技能/封面设计' };
    fixtures.files.set('references/xiaohongshu.md', '平台规则\n保留全部内容');
    expect(await loadLocalSkillResource(skill, './references/xiaohongshu.md')).toEqual({ resource: 'references/xiaohongshu.md', content: '平台规则\n保留全部内容' });
    expect(readLocalSkillText).toHaveBeenCalledWith(skill.basePath, 'references/xiaohongshu.md', { full: true, coding: true });
    vi.mocked(readLocalSkillText).mockClear();
    for (const resource of ['../private.md', 'C:/other/secret.md', '/other/secret.md']) {
        await expect(loadLocalSkillResource(skill, resource)).rejects.toThrow();
    }
    await expect(loadLocalSkillResource({}, 'references/xiaohongshu.md')).rejects.toThrow('仅保存正文');
    expect(readLocalSkillText).not.toHaveBeenCalled();
    await expect(loadLocalSkillResource(skill, 'references/missing.md')).rejects.toThrow('Not found');
});

it('discovers all project skill roots and flat Markdown without loading bodies into the catalog', async () => {
    for (const directory of ['.dsh/skills', '.agents/skills', '.claude/skills', 'skills']) {
        const name = directory.split('/')[0].replace('.', '');
        const path = `${directory}/${name}/SKILL.md`;
        fixtures.directories.set(directory, [{ kind: 'dir', name, relPath: `${directory}/${name}` }]);
        fixtures.files.set(path, `---\nname: ${name}\ndescription: Run relevant checks\n---\nsecret skill body`);
    }
    fixtures.directories.get('.dsh/skills')!.push({ kind: 'file', name: 'flat.md', relPath: '.dsh/skills/flat.md' });
    fixtures.files.set('.dsh/skills/flat.md', '---\nname: flat\ndescription: Flat skill\n---\nflat secret');
    const catalog = await listWorkspaceSkills('C:/project');
    expect(catalog.map(item => item.name)).toEqual(['dsh', 'flat', 'agents', 'claude', 'skills']);
    expect(JSON.stringify(catalog)).not.toContain('secret');
    for (const entry of catalog) expect((await loadWorkspaceSkill('C:/project', entry.path)).content).toContain('secret');
    expect(vi.mocked(listLocalSkillDir).mock.calls.map(call => call[1])).toEqual(['.dsh/skills', '.agents/skills', '.claude/skills', 'skills']);
});

it('hides a disabled skill from the model catalog and only archives workspace-owned skills', async () => {
    fixtures.directories.set('.agents/skills', [{ kind: 'dir', name: 'poster', relPath: '.agents/skills/poster' }]);
    fixtures.files.set('.agents/skills/poster/SKILL.md', '---\nname: poster\ndescription: Draw a poster\ndisable-model-invocation: true\n---\nsecret');
    expect(await listWorkspaceSkills('C:/project')).toEqual([]);
    expect((await listWorkspaceSkillRecords('C:/project')).map(item => [item.name, item.enabled, item.deletable])).toEqual([['poster', false, true]]);
    await expect(loadWorkspaceSkill('C:/project', '.agents/skills/poster/SKILL.md')).rejects.toThrow('已停用');
    const enabled = withSkillModelInvocation(fixtures.files.get('.agents/skills/poster/SKILL.md')!, true);
    expect(skillModelInvocationDisabled(enabled)).toBe(false);
    expect(enabled).toContain('disable-model-invocation: false');
    expect(enabled).toContain('secret');
    expect(workspaceSkillArchiveSource('.agents/skills/poster/SKILL.md')).toBe('.agents/skills/poster');
    expect(workspaceSkillArchiveSource('.claude/skills/poster/SKILL.md')).toBeNull();
    expect(workspaceSkillArchiveSource('.agents/skills/.trash/poster/SKILL.md')).toBeNull();
    expect(workspaceSkillFolderName('海报_1')).toBe('海报_1');
    expect(() => workspaceSkillFolderName('../poster')).toThrow();
});

it('keeps skill precedence and rejects workspace escapes or unrelated Markdown', async () => {
    for (const directory of ['.dsh/skills', '.agents/skills']) {
        fixtures.directories.set(directory, [{ kind: 'dir', name: 'same', relPath: `${directory}/same` }]);
        fixtures.files.set(`${directory}/same/SKILL.md`, '---\nname: same\ndescription: First wins\n---\nbody');
    }
    expect((await listWorkspaceSkills('C:/project')).map(item => item.path)).toEqual(['.dsh/skills/same/SKILL.md']);
    for (const path of ['../external/SKILL.md', 'C:/external/SKILL.md', 'notes/README.md', '.dsh/skills/a/nested/SKILL.md']) {
        await expect(loadWorkspaceSkill('C:/project', path)).rejects.toThrow();
    }
    expect(vi.mocked(readLocalSkillText).mock.calls.every(call => call[0] === 'C:/project')).toBe(true);
});

it('loads only ancestor rules including CLAUDE and local overlays, deduplicated per directory', async () => {
    fixtures.files.set('src/AGENTS.md', 'Only change this module.');
    fixtures.files.set('src/CLAUDE.md', 'Only change this module.\n');
    fixtures.files.set('src/AGENTS.local.md', 'Use local checks.');
    fixtures.files.set('src/CLAUDE.local.md', 'Keep existing style.');
    fixtures.files.set('src/ui/CLAUDE.md', 'UI instructions.');
    fixtures.files.set('other/CLAUDE.md', 'Unrelated rules.');
    const seen = new Set<string>();
    const rules = await localSkillNestedInstructions('C:/project', 'src/ui/a.ts', seen);
    expect(rules).toContain('src/AGENTS.md');
    expect(rules).not.toContain('src/CLAUDE.md');
    expect(rules).toContain('src/AGENTS.local.md');
    expect(rules).toContain('src/CLAUDE.local.md');
    expect(rules).toContain('src/ui/CLAUDE.md');
    expect(rules).not.toContain('Unrelated rules');
    expect(await localSkillNestedInstructions('C:/project', 'src/ui/b.ts', seen)).toBe('');
    expect(await localSkillNestedInstructions('C:/project', 'C:/external/a.ts', seen)).toBe('');
    expect(vi.mocked(findLocalSkillInstructionFile).mock.calls.map(call => call[0])).toEqual(['C:/project/src', 'C:/project/src/ui']);
});

it('keeps the existing AGENTS.override priority when adding CLAUDE discovery', async () => {
    fixtures.files.set('src/AGENTS.override.md', 'Override rules.');
    fixtures.files.set('src/AGENTS.md', 'Base rules.');
    fixtures.files.set('src/CLAUDE.md', 'Claude rules.');
    const rules = await localSkillNestedInstructions('C:/project', 'src/a.ts', new Set());
    expect(rules).toContain('Override rules');
    expect(rules).toContain('Claude rules');
    expect(rules).not.toContain('Base rules');
});

it('loads root local overlays within the workspace without browsing other files or host folders', async () => {
    fixtures.files.set('AGENTS.local.md', 'Local agent rules.');
    fixtures.files.set('CLAUDE.local.md', 'Local Claude rules.');
    const rules = await localSkillRootInstructionOverlays('C:/project');
    expect(rules).toContain('AGENTS.local.md');
    expect(rules).toContain('CLAUDE.local.md');
    expect(vi.mocked(readLocalSkillText).mock.calls.map(call => [call[0], call[1]])).toEqual([
        ['C:/project', 'AGENTS.local.md'], ['C:/project', 'CLAUDE.local.md'],
    ]);
    expect(listLocalSkillDir).not.toHaveBeenCalled();
});
