import { expect, it, vi } from 'vitest';
vi.mock('../localSkillWorkspace', async original => ({ ...await original<typeof import('../localSkillWorkspace')>(), probeLocalSkillPathKind: async () => 'file', readLocalSkillText: vi.fn(async () => ({ relPath: 'src/code.cjs', content: '<script>unsafe</script>\n```', truncated: false })) }));
import { loadLocalSkillPreview } from '../localSkillPreview';
import { readLocalSkillText } from '../localSkillWorkspace';
it('previews source code as escaped text only in the home coding profile', async () => {
    const options = { rootPath: 'C:/workspace', relPath: 'src/code.cjs', renderMarkdown: vi.fn() };
    expect((await loadLocalSkillPreview(options)).kind).toBe('other');
    expect(readLocalSkillText).not.toHaveBeenCalled();
    const preview = await loadLocalSkillPreview({ ...options, coding: true });
    expect(preview).toMatchObject({ kind: 'text', html: '<pre><code>&lt;script&gt;unsafe&lt;/script&gt;\n```</code></pre>' });
    expect(options.renderMarkdown).not.toHaveBeenCalled();
});

it('shows the saved write when the workspace file is already gone', async () => {
    vi.mocked(readLocalSkillText).mockRejectedValueOnce(new Error('failed to open file at path: C:/workspace/skills/probe-skill.md with error: 系统找不到指定的文件。(os error 2)'));
    const preview = await loadLocalSkillPreview({
        rootPath: 'C:/workspace',
        relPath: 'skills/probe-skill.md',
        renderMarkdown: (text) => text,
        coding: true,
        fallbackText: '# probe',
    });
    expect(preview).toMatchObject({ kind: 'text', raw: '# probe', notice: 'recovered' });
});
