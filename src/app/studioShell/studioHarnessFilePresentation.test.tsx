import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ChatLocalSkillFileEdit } from '../../types';
import { StudioHomeLocalSkillActivity } from './StudioHomeLocalSkillActivity';
import { harnessDelimitedPreview, harnessFileLabel, harnessFileSummary, harnessFileType, harnessResultFiles } from './studioHarnessFilePresentation';

const edit = (path: string, content: string, extra: Partial<ChatLocalSkillFileEdit> = {}): ChatLocalSkillFileEdit => ({
    path, relPath: path, undoId: path, added: content.split('\n').length, removed: 0, created: true,
    preview: `--- ${path}\n+++ ${path}\n@@ 1 @@\n${content.split('\n').map(line => `+ ${line}`).join('\n')}`, ...extra,
});

describe('Harness file presentation', () => {
    it('distinguishes document, code, image, spreadsheet and media files', () => {
        expect(['README.md', 'page.HTML', 'preview.png', 'prompts.csv', 'book.xlsx', 'report.pdf', 'deck.pptx', 'clip.mp4', 'sound.wav', 'files.zip'].map(path => harnessFileType(path).kind))
            .toEqual(['document', 'code', 'image', 'sheet', 'sheet', 'pdf', 'slides', 'video', 'audio', 'archive']);
        expect(harnessFileLabel('E:\\work\\docs\\README.md', 'E:/work')).toBe('docs/README.md');
        expect(harnessFileLabel('E:/other/private/file.ts', 'E:/work')).toBe('file.ts');
    });
    it('counts quoted multiline CSV records and limits the visible table without losing totals', () => {
        const parsed = harnessDelimitedPreview('name,prompt,count\r\na,"line 1\nline 2, with ""quotes""",2\r\nb,simple,3\r\n', ',');
        expect(parsed).toEqual({ rows: [['name', 'prompt', 'count'], ['a', 'line 1\nline 2, with "quotes"', '2'], ['b', 'simple', '3']], rowCount: 3, columnCount: 3 });
        const large = harnessDelimitedPreview(Array.from({ length: 10 }, () => '1\t2\t3\t4\t5\t6\t7').join('\n'), '\t');
        expect(large.rowCount).toBe(10);
        expect(large.columnCount).toBe(7);
        expect(large.rows).toHaveLength(6);
        expect(large.rows[0]).toHaveLength(6);
    });
    it('uses saved descriptions and does not claim full CSV dimensions from a truncated diff', () => {
        expect(harnessFileSummary({ path: 'readme.md', edit: edit('readme.md', '# 项目\n\n**说明**：[接口](./api.md) 与工作区') })).toBe('说明：接口 与工作区');
        expect(harnessFileSummary({ path: 'a.html', edit: edit('a.html', '<title>动画预览</title>') })).toBe('动画预览');
        const csv = edit('data.csv', 'a,b\n1,2');
        expect(harnessFileSummary({ path: csv.relPath, edit: csv })).toBe('主表 2 行 × 2 列');
        expect(harnessFileSummary({ path: csv.relPath, edit: { ...csv, preview: `${csv.preview}\n…（预览已截断）` } })).toBe('CSV 表格');
    });
    it('keeps the latest saved edit and includes binary results without accepting remote URL cards', () => {
        const first = edit('docs/README.md', 'first'), latest = edit('docs/README.md', 'latest', { undoId: 'latest' });
        const files = harnessResultFiles([first, latest], ['docs/README.md', 'outputs/preview.png', 'https://example.test/file.png', 'javascript:alert(1)']);
        expect(files).toEqual([{ path: 'docs/README.md', edit: latest }, { path: 'outputs/preview.png' }]);
    });
    it('renders completed binary artifacts with distinct file UI and retains their preview action', () => {
        const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, {
            message: { id: 'files', role: 'assistant', content: '', timestamp: 1, taskResult: { status: 'completed', kind: 'artifact', summary: '已保存', artifacts: ['outputs/image.png', 'outputs/prompts.csv'] } },
            streaming: false, renderMarkdown: text => text, onOpenPath: () => {}, workspaceRoot: 'E:/work',
        }));
        expect(html).toContain('data-file-kind="image"');
        expect(html).toContain('data-file-kind="sheet"');
        expect(html).toContain('预览 image.png');
        expect(html).toContain('在文件夹中显示 prompts.csv');
        expect(html).not.toContain('已编辑');
    });
});
