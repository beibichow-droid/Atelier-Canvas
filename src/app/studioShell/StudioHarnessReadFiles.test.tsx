import { persistableLocalSkillMessages } from './studioHomeLocalSkillMessages';
import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { harnessReadPaths, StudioHarnessReadFiles } from './StudioHarnessReadFiles';
import { contextWindowForModel, harnessInputBudget } from '../../utils/harnessModelCapabilities';
import { compactLocalSkillApiMessages, type LocalSkillApiMessage } from '../../utils/localSkillContext';

it('keeps a 200K-token history and its image intact with the 1M default', () => {
    const messages: LocalSkillApiMessage[] = [
        { role: 'user', content: '分析图片' },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,test' } }] },
        { role: 'assistant', content: '分析'.repeat(100000) },
    ];
    for (const model of ['claude-opus', 'gpt-5.2', undefined]) {
        expect(contextWindowForModel(model)).toBe(1000000);
        const budget = harnessInputBudget({ contextWindow: contextWindowForModel(model) }, 8192, []);
        expect(compactLocalSkillApiMessages(messages, budget, 'tokens').messages).toBe(messages);
    }
    expect(harnessInputBudget({ contextWindow: 32000 }, 8192, [])).toBeLessThan(32000);
});

it('shows successful reads outside the collapsed log and deduplicates Windows paths', () => {
    const steps = [
        { id: 'a', tool: 'view_image', ok: true, summary: '', readPath: 'C:/ref/a.png' },
        { id: 'b', tool: 'view_image', ok: true, summary: '', meta: 'c:/ref/A.png' },
        { id: 'c', tool: 'read_file', ok: true, summary: '', readPath: 'notes.md' },
        { id: 'd', tool: 'view_image', ok: false, summary: '', readPath: 'failed.png' },
        { id: 'e', tool: 'write_file', ok: true, summary: '', readPath: 'output.png' },
    ];
    const saved = persistableLocalSkillMessages([{ id: 'm', role: 'assistant', content: '', timestamp: 1, toolSteps: steps }]);
    expect(saved[0].toolSteps?.[0].readPath).toBe('C:/ref/a.png');
    expect(harnessReadPaths(steps)).toEqual(['c:/ref/A.png']);
    const html = renderToStaticMarkup(createElement(StudioHarnessReadFiles, { steps, workspaceRoot: 'C:/ref', onOpenPath: () => {} }));
    expect(html).toContain('is-image');
    expect(html).not.toContain('notes.md');
    expect(html).toContain('已读取图片');
    expect(renderToStaticMarkup(createElement(StudioHarnessReadFiles, { steps: [steps[2]], workspaceRoot: 'C:/ref' }))).toBe('');
    expect(html).not.toContain('<details');
    expect(html).not.toContain('failed.png');
});
