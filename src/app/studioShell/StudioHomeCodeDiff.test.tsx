import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { parseStudioCodeDiff, StudioHomeCodeDiff } from './StudioHomeCodeDiff';
import { buildLocalSkillDiffPreview } from '../../utils/localSkillWorkspace';

describe('home code review', () => {
    it('keeps correct excerpt line numbers and escapes source code', () => {
        const before = ['0', '1', '2', '3', '4', '<script>old</script>', '6', '7', '8'].join('\n');
        const after = before.replace('old', 'new');
        const preview = buildLocalSkillDiffPreview('src/code.ts', before, after);
        expect(parseStudioCodeDiff(preview)).toMatchObject({ start: 4, prefix: 2, suffix: 2, truncated: false });
        const html = renderToStaticMarkup(createElement(StudioHomeCodeDiff, { edit: { undoId: 'test', path: 'src/code.ts', relPath: 'src/code.ts', added: 1, removed: 1, preview } }));
        expect(html.replace(/<[^>]*>/g, '')).toContain('&lt;script&gt;new&lt;/script&gt;');
        expect(html).not.toContain('<script>');
        expect(html.match(/class="local-skill-code-line is-added"/g)).toHaveLength(1);
        expect(html.match(/class="local-skill-code-line is-removed"/g)).toHaveLength(1);
    });
    it('labels truncated excerpts and ignores non-diff content', () => {
        const diff = parseStudioCodeDiff(buildLocalSkillDiffPreview('a', 'a\n'.repeat(100), 'b\n'.repeat(100), 90));
        expect(diff?.truncated).toBe(true);
        expect(diff?.before).toContain('a');
        expect(diff?.after).toContain('b');
        expect(parseStudioCodeDiff('command output')).toBeNull();
    });
    it('shows new file code immediately without an empty before column', () => {
        const html = renderToStaticMarkup(createElement(StudioHomeCodeDiff, { edit: { undoId: 'new', path: 'a.ts', relPath: 'a.ts', created: true, added: 1, removed: 0, preview: buildLocalSkillDiffPreview('a.ts', '', 'const a = 1;') } }));
        expect(html).toContain('新建文件代码');
        expect(html).not.toContain('studio-home-code-diff__badge">新建');
        expect(html).not.toContain('修改前');
        expect(html).not.toContain('studio-home-code-diff__columns');
    });
});
