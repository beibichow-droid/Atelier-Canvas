import { beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
const disk = vi.hoisted(() => ({ files: new Map<string, string | Uint8Array>(), reads: 0 }));
vi.mock('@tauri-apps/plugin-fs', () => ({
    readDir: async () => [...disk.files.keys()].map(name => ({ name, isDirectory: false })),
    readTextFile: async (path: string) => { disk.reads += 1; return disk.files.get(path.split(/[\\/]/).pop()!); },
    readFile: async (path: string) => disk.files.get(path.split(/[\\/]/).pop()!),
}));
import { readLocalSkillText, grepLocalSkillFiles, LOCAL_SKILL_TEXT_READ_LIMIT } from '../localSkillWorkspace';
import { invalidateLocalSkillFileCache } from '../localSkillFileCache';
import { loadWorkspaceSkill } from '../localSkillInstructions';
const root = 'C:/format-test';
beforeEach(() => { disk.files.clear(); disk.reads = 0; invalidateLocalSkillFileCache(root); });

it('reads source formats in both tool profiles and honors offset without a limit', async () => {
    disk.files.set('app.vue', '<template>first</template>\n<script>second</script>\nthird');
    expect((await readLocalSkillText(root, 'app.vue', { offset: 1 })).content).toBe('<script>second</script>\nthird');
    expect((await readLocalSkillText(root, 'app.vue', { offset: 2, coding: true })).content).toBe('third');
    expect(disk.reads).toBe(1);
    expect((await readLocalSkillText(root, 'app.vue', { coding: true, fresh: true })).content).toContain('first');
    expect(disk.reads).toBe(2);
});
it('searches large source files with original line numbers and Office by default', async () => {
    const lines = Array.from({ length: 4000 }, (_, i) => i === 2900 ? 'needle-in-the-middle' : 'x'.repeat(100));
    expect(lines.join('\n').length).toBeGreaterThan(LOCAL_SKILL_TEXT_READ_LIMIT);
    disk.files.set('app.cjs', lines.join('\n'));
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document><w:p><w:r><w:t>needle-in-office</w:t></w:r></w:p></w:document>');
    disk.files.set('brief.docx', await zip.generateAsync({ type: 'uint8array' }));
    const results = await grepLocalSkillFiles(root, 'needle');
    expect(results).toEqual(expect.arrayContaining([
        { relPath: 'app.cjs', line: 2901, text: 'needle-in-the-middle' },
        { relPath: 'brief.docx', line: 1, text: 'needle-in-office' },
    ]));
});

it('loads a skill larger than the normal text preview limit in full', async () => {
    const content = `---\nname: long\ndescription: Long skill\n---\n${'完整规则\n'.repeat(100000)}最后一条规则`;
    disk.files.set('SKILL.md', content);
    expect(content.length).toBeGreaterThan(LOCAL_SKILL_TEXT_READ_LIMIT);
    expect((await loadWorkspaceSkill(root, '.agents/skills/long/SKILL.md')).content).toBe(content);
});
