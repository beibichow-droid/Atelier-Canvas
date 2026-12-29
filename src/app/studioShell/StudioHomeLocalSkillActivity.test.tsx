import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildStudioLocalSkillActivity, StudioHomeLocalSkillActivity } from './StudioHomeLocalSkillActivity';
import { accumulateHarnessUsage, contextWindowForModel, harnessCacheHit, harnessMeterFacts, harnessProgressRows } from './studioHarnessProgress';
import { StudioHarnessMeter } from './StudioHarnessMeter';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { persistableLocalSkillMessages, studioLocalSkillAnswerContent } from './studioHomeLocalSkillMessages';

const message: StudioHomeLocalSkillMessage = {
    id: 'm', role: 'assistant', content: '', timestamp: 1,
    agentMindTrace: [
        { id: 'read', kind: 'observe', label: '读取', status: 'done' },
        { id: 'text', kind: 'thought', label: '进展', preview: '开始修改', status: 'done' },
        { id: 'write', kind: 'execute', label: '写入', status: 'done' },
        { id: 'noop', kind: 'execute', label: '写入', status: 'done' },
        { id: 'cmd', kind: 'execute', label: '命令', status: 'error' },
    ],
    toolSteps: [
        { id: 'read', tool: 'read_file', summary: '已读取 a.ts', ok: true },
        { id: 'write', tool: 'write_file', summary: '已写入 a.ts', ok: true },
        { id: 'noop', tool: 'edit_file', summary: '无变化', ok: true },
        { id: 'cmd', tool: 'run_command', summary: '测试', command: 'npm test', preview: 'test failure', ok: false, status: 'error' },
    ],
    localSkillEdits: [
        { undoId: 'w', toolCallId: 'write', path: 'a.ts', relPath: 'a.ts', added: 1, removed: 0 },
        { undoId: 'n', toolCallId: 'noop', path: 'a.ts', relPath: 'a.ts', added: 0, removed: 0 },
    ],
};
describe('home coding activity', () => {
    it('keeps narrative and operations in order and removes duplicate/no-op file cards', () => {
        const items = buildStudioLocalSkillActivity(message);
        expect(items.map(i => i.kind)).toEqual(['steps', 'text', 'edit', 'command']);
        const legacy = { ...message, localSkillEdits: message.localSkillEdits?.map(({ toolCallId, ...edit }) => edit) };
        expect(buildStudioLocalSkillActivity(legacy).map(i => i.kind)).toEqual(items.map(i => i.kind));
    });
    it('replaces draft with actual edit using the same activity id', () => {
        const draft = { id: 'write', path: 'a.ts', content: 'const a = 1;', operation: 'write_file' as const };
        const pending = buildStudioLocalSkillActivity({ ...message, localSkillEdits: [], codeDrafts: [draft] });
        expect(pending.find(i => i.id === 'write')?.kind).toBe('draft');
        const finished = buildStudioLocalSkillActivity({ ...message, codeDrafts: [draft] });
        expect(finished.find(i => i.id === 'write')?.kind).toBe('edit');
        expect(finished.filter(i => i.id === 'write')).toHaveLength(1);
    });
    it('shows the flat coding log and a failed command in that list', () => {
        const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: { ...message, endedAt: 90_000 }, streaming: false, renderMarkdown: text => text }));
        expect(html).toContain('已完成，用时');
        expect(html).toContain('已写入文件，已读取文件等');
        expect(html).toContain('test failure');
        expect(html).toContain('失败');
        expect(html).toContain('进展');
        expect(html).not.toContain('思考');
        expect(html).toContain('开始修改');
        expect(html).toContain('运行命令');
        expect(html).toContain('a.ts +1 -0');
        expect(html).toContain('harness-row is-error');
        expect(html).not.toContain('open=""');
        expect(html).not.toContain('studio-home-command-output');
        expect(html).not.toContain('studio-home-code-diff');
    });
    it('retains internal result evidence without adding a result card', () => {
        const completed: StudioHomeLocalSkillMessage = { ...message, outcome: 'partial', taskResult: { status: 'partial', kind: 'artifact', summary: '汇报文件已保存', artifacts: ['outputs/汇报.docx'], evidence: ['write', 'read'], remaining: ['排版尚未核对'] } };
        const restored = JSON.parse(JSON.stringify(persistableLocalSkillMessages([completed])))[0];
        expect(restored.taskResult).toEqual(completed.taskResult);
        const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: restored, streaming: false, renderMarkdown: text => text, onOpenPath: () => {} }));
        expect(html).not.toContain('aria-label="任务成果"');
        expect(html).toContain('部分完成');
        expect(html).not.toContain('outputs/汇报.docx');
        const interrupted = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: { ...restored, outcome: 'interrupted' }, streaming: false, renderMarkdown: text => text }));
        expect(interrupted).not.toContain('aria-label="任务成果"');
    });
    it('does not report a failed write as a saved file or a completed task', () => {
        const failed: StudioHomeLocalSkillMessage = { id: 'failed', role: 'assistant', content: '', timestamp: 1, endedAt: 1001, outcome: 'partial', toolSteps: [{ id: 'write', tool: 'write_file', summary: '写入 a.html', ok: false, status: 'error', preview: '缺少 content' }] };
        const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: failed, streaming: false, renderMarkdown: text => text }));
        expect(html).toContain('部分完成，用时');
        expect(html).toContain('失败');
        expect(html).not.toContain('已写入文件');
        expect(html).not.toContain('已完成，用时');
    });
    it('shows incoming code as an escaped unsaved draft and replaces it with a saved diff', () => {
        const draft = { id: 'write', path: 'a.html', content: '<script>alert(1)</script>', operation: 'write_file' as const };
        const pending: StudioHomeLocalSkillMessage = { id: 'draft', role: 'assistant', content: '', timestamp: 1, codeDrafts: [draft] };
        const render = (message: StudioHomeLocalSkillMessage) => renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message, streaming: true, renderMarkdown: text => text }));
        expect(render(pending)).toContain('正在接收代码 · 尚未写入');
        expect(render(pending)).toContain('&lt;script&gt;');
        expect(render(pending)).not.toContain('<script>');
        const saved = render({ ...pending, localSkillEdits: [{ undoId: 'edit', toolCallId: 'write', path: 'a.html', relPath: 'a.html', added: 1, removed: 0, created: true }] });
        expect(saved).toContain('已编辑 1 个文件');
        expect(saved).toContain('HTML · 新增 1 行');
        const absolute = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, {
            message: { ...pending, localSkillEdits: [{ undoId: 'edit', toolCallId: 'write', path: 'C:/Users/zxyew/Desktop/摆荡.html', relPath: 'C:/Users/zxyew/Desktop/摆荡.html', added: 4, removed: 0, created: true }] },
            streaming: false, renderMarkdown: text => text, workspaceRoot: 'C:/Users/zxyew/Desktop',
        }));
        expect(absolute).toContain('摆荡.html');
        expect(absolute).not.toContain('C:/Users/zxyew/Desktop/摆荡.html');
        expect(saved).not.toContain('尚未写入');
    });
    it('lists the live coding trace and the usage meter', () => {
        const live: StudioHomeLocalSkillMessage = {
            ...message,
            timestamp: Date.now() - 20_000,
            endedAt: Date.now(),
            modelName: 'gemini-3.8-flash',
            firstTokenAt: Date.now() - 18_000,
            contextParts: { system: 1500, tools: 5600, messages: 97600 },
            toolSteps: [
                { id: 'read', tool: 'read_file', summary: 'handler.js', ok: true, status: 'done' },
                { id: 'write', tool: 'write_file', summary: '写入 build-src.mjs', ok: true, status: 'running' },
            ],
        };
        expect(harnessProgressRows(live).map((row) => row.verb)).toEqual(['读取', '进展', '写入']);
        const ledger = accumulateHarnessUsage(undefined, { inputTokens: 13_029, cachedInputTokens: 0, outputTokens: 8_585 });
        expect(harnessCacheHit(ledger)).toBe(0);
        expect(contextWindowForModel('gemini-3.8-flash')).toBe(1_048_576);
        expect(harnessMeterFacts({ ...live, modelName: 'gemini-3.8-flash', usageLedger: ledger }).ratio).toBeCloseTo(13_029 / 1_048_576, 5);
        const facts = harnessMeterFacts({
            ...live,
            usageLedger: accumulateHarnessUsage(ledger, { inputTokens: 362_000_000, cachedInputTokens: 360_900_000, outputTokens: 1_200 }),
        });
        expect(facts.hit).toBeCloseTo(360_900_000 / (13_029 + 362_000_000), 6);
        expect(facts.ratio).toBe(1);
        const meter = renderToStaticMarkup(createElement(StudioHarnessMeter, {
            sending: false,
            message: { ...live, usageLedger: facts.ledger || undefined, modelName: 'gemini-3.8-flash' },
        }));
        expect(meter).toContain('tok/s');
        expect(meter).toContain('缓存命中');
        expect(meter).toContain('轮');
        expect(meter).not.toContain('border-radius: 999px');
    });
});

it('renders full public reasoning in an independent fold and preserves chronological tool rows', () => {
    const full = '真实公开摘要'.repeat(100) + '全文结尾';
    const value: StudioHomeLocalSkillMessage = { ...message, outcome: 'failed', endedAt: 5000,
        agentMindTrace: [{ id: 'read', kind: 'observe', label: '读取', status: 'done' },
            { id: 'reasoning-model-0-0', kind: 'thought', label: '模型公开思考', preview: full, status: 'error', startedAt: 1000, endedAt: 3000 },
            { id: 'cmd', kind: 'execute', label: '命令', status: 'error' }] };
    const rows = harnessProgressRows(value);
    expect(rows.slice(0, 3).map(row => row.id)).toEqual(['read', 'reasoning-model-0-0', 'cmd']);
    expect(rows[1]).toMatchObject({ verb: '思考', content: full, elapsedMs: 2000, status: 'error' });
    expect(rows[1].detail.length).toBeLessThan(full.length);
    const restored = JSON.parse(JSON.stringify(persistableLocalSkillMessages([value])))[0];
    expect(restored.agentMindTrace[1].preview).toBe(full);
    const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: restored, streaming: false, renderMarkdown: text => text }));
    expect(html).toContain('class="harness-log"');
    expect(html).not.toContain('class="harness-log" open=""');
    expect(html).toContain('class="harness-reasoning is-error"');
    expect(html).toContain('全文结尾');
    expect(html).toContain('<small>2秒</small>');
});
it('does not synthesize reasoning before any provider or tool event', () => {
    const empty: StudioHomeLocalSkillMessage = { id: 'empty', role: 'assistant', content: '', timestamp: 1, outcome: 'running' };
    expect(harnessProgressRows(empty)).toEqual([]);
    const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: empty, streaming: true, renderMarkdown: text => text }));
    expect(html).toContain('等待模型响应或工具结果');
    expect(html).not.toContain('harness-reasoning');
    expect(html).not.toContain('已完成');
});

it('defaults to a single latest line while streaming and keeps the full process available', () => {
    const value: StudioHomeLocalSkillMessage = { id: 'live', role: 'assistant', content: '', outcome: 'running',
        agentMindTrace: [
            { id: 'earlier', kind: 'thought', label: '思考', preview: '之前的步骤', status: 'done' },
            { id: 'latest', kind: 'thought', label: '思考', preview: '当前步骤的开始' + '。'.repeat(120) + '\n正在检查最新结果\n', status: 'running' },
        ] };
    const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: value, streaming: true, renderMarkdown: text => text }));
    expect(html).not.toContain('open=""');
    const summary = html.slice(html.indexOf('<summary>'), html.indexOf('</summary>'));
    expect(summary).toContain('正在检查最新结果');
    expect(html).toMatch(/class="harness-reasoning__preview">…[^<]*正在检查最新结果</);
    expect(summary).not.toContain('当前步骤的开始');
    expect(summary).not.toContain('之前的步骤');
    expect(html).toContain('之前的步骤');
    expect(html).toContain('当前步骤的开始');
});

it('keeps the completed compact process expandable instead of deleting its rows', () => {
    const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message, streaming: false, transcriptView: 'compact', renderMarkdown: text => text }));
    expect(html).toContain('harness-log__process');
    expect(html).toContain('开始修改');
    expect(html).toContain('npm test');
    expect(html).toContain('harness-reasoning');
    expect(html).not.toContain('harness-reasoning__preview');
});

it('shows actual model calls when there is no public reasoning or visible tool history', () => {
    const value: StudioHomeLocalSkillMessage = { id: 'only-plan', role: 'assistant', content: '答复', timestamp: 1000, endedAt: 3000,
        modelCalls: [{ id: 'model-0-0', startedAt: 1000, endedAt: 3000 }],
        toolSteps: [{ id: 'todo', tool: 'todo_write', summary: '更新任务列表', ok: true, status: 'done' }] };
    const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: value, streaming: false, renderMarkdown: text => text }));
    expect(html).toContain('模型调用');
    expect(html).toContain('第 1 次响应');
    expect(html).toContain('2秒');
    expect(html).not.toContain('harness-reasoning');
    expect(harnessProgressRows({ ...value, modelCalls: [] })).toEqual([]);
});

it('keeps failed internal tool calls visible and allows standard-mode tool output inspection', () => {
    const failure: StudioHomeLocalSkillMessage = { id: 'failure', role: 'assistant', content: '', timestamp: 1,
        toolSteps: [{ id: 'bad-plan', tool: 'todo_write', summary: '更新任务失败', ok: false, status: 'error', preview: '重复任务' }] };
    const html = renderToStaticMarkup(createElement(StudioHomeLocalSkillActivity, { message: failure, streaming: false, renderMarkdown: text => text }));
    expect(html).toContain('harness-step-detail');
    expect(html).toContain('重复任务');
    expect(html).toContain('失败');
});

it('never removes a final answer merely because it matches a public reasoning summary', () => {
    const value: StudioHomeLocalSkillMessage = { id: 'same', role: 'assistant', content: '已验证文件',
        agentMindTrace: [{ id: 'reasoning-model', kind: 'thought', label: '模型公开思考', preview: '已验证文件', status: 'done' }] };
    expect(studioLocalSkillAnswerContent(value)).toBe('已验证文件');
    expect(studioLocalSkillAnswerContent({ ...value, content: '开始处理\n\n已验证文件', agentMindTrace: [
        { id: 'intro', kind: 'thought', label: '进展', preview: '开始处理', status: 'done' }, ...value.agentMindTrace!,
    ] })).toBe('已验证文件');
});
