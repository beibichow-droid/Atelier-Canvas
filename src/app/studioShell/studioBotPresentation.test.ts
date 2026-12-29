import { expect, it } from 'vitest';
import type { BotRun, BotTask } from './studioBots';
import { botChatText, botRunNotice, botRunResources, botTranscriptEntries, formatBotArtifactName, isInternalBotArtifact } from './studioBotPresentation';

function fixture(): BotTask {
    const run: BotRun = { id: 'run', botId: 'image', input: '', content: '两张图已完成。', status: 'completed', detail: '', modelId: 'fixture', startedAt: 1, finishedAt: 30000, images: [{ requestId: 'request-1', historyIds: ['image-1'] }], artifacts: ['outputs/bots/image/design.json'], edits: [], steps: [], events: [
        { id: 'intro', kind: 'message', at: 1, text: '我先看看参考图。' },
        ...Array.from({ length: 7 }, (_, index) => [
            { id: `thinking-${index}`, kind: 'reasoning' as const, at: 1000 + index * 3000, endedAt: 3000 + index * 3000, text: `第 ${index + 1} 段思考` },
            { id: `tool-${index}`, kind: 'tool' as const, at: 3001 + index * 3000, stepId: `step-${index}` },
        ]).flat(),
        { id: 'final', kind: 'message', at: 25000, text: '两张图已完成。' },
    ] };
    return { id: 'task', botId: 'image', conversationId: 'direct:image', prompt: '参考图片做游戏 UI', files: [], rootPath: 'C:/workspace', outputDir: 'outputs/bots/image', createdAt: 1, status: 'completed', runs: [run] };
}

it('combines interleaved reasoning into one entry before the reply without changing stored events or images', () => {
    const task = fixture(), original = structuredClone(task), entries = botTranscriptEntries(task);
    expect(entries.map(entry => entry.event.kind)).toEqual(['message', 'thinking', 'message', 'delivery']);
    expect(entries[1].event).toMatchObject({ duration: 14000, live: false, text: Array.from({ length: 7 }, (_, index) => `第 ${index + 1} 段思考`).join('\n\n') });
    expect(task).toEqual(original);
});

it('keeps delegated Bots separate and preserves chronological public updates', () => {
    const task = fixture();
    task.runs.push({ ...task.runs[0], id: 'child', botId: 'ui', events: [{ id: 'child-thought', kind: 'reasoning', at: 23000, endedAt: 24000, text: '设计页面' }, { id: 'child-reply', kind: 'message', at: 24001, text: '页面好了' }], images: [], finishedAt: 24002 });
    const entries = botTranscriptEntries(task);
    expect(entries.filter(entry => entry.event.kind === 'thinking').map(entry => entry.run.botId)).toEqual(['image', 'ui']);
    expect(entries.map(entry => entry.event.at)).toEqual(entries.map(entry => entry.event.at).sort((a, b) => a - b));
});

it('updates one stable reasoning entry while live and stops the indicator when tools start', () => {
    const task = fixture(), run = task.runs[0];
    run.status = 'running'; run.finishedAt = undefined;
    run.events = [{ id: 'r', kind: 'reasoning', at: 1, text: '正在考虑' }];
    expect(botTranscriptEntries(task)[0].event).toMatchObject({ id: 'thinking', live: true });
    run.events.push({ id: 't', kind: 'tool', at: 1001, stepId: 's' });
    expect(botTranscriptEntries(task)[0].event).toMatchObject({ id: 'thinking', live: false, duration: 1000 });
});

it('hides old delivery receipts while retaining the result, limitations and follow-up text', () => {
    const task = fixture();
    const text = '两张图已完成。\n\n**技术依据与交付文件**\n- 提示词：outputs/bots/image/design.prompt.txt\n- 布局：outputs/bots/image/design.json — 每个元素的\n  id、坐标与层级。\n**两点说明：** 本轮没有图片输入，未做逐像素检查。\n\n如果要调整，可以继续描述。';
    expect(botChatText(text, task)).toBe('两张图已完成。\n\n**两点说明：** 本轮没有图片输入，未做逐像素检查。\n\n如果要调整，可以继续描述。');
    expect(botChatText('已落盘\nC:/workspace/page.html\n\n页面还需要你确认。', task)).toBe('页面还需要你确认。');
});

it('preserves paths when explicitly requested and preserves code blocks', () => {
    const task = fixture(), text = '**交付文件**\noutputs/bots/image/design.json';
    task.prompt = '告诉我文件路径';
    expect(botChatText(text, task)).toBe(text);
    task.prompt = '写一个页面';
    const code = '```html\n<img src="outputs/images/test.png">\n```';
    expect(botChatText(code, task)).toBe(code);
});

it('keeps legacy replies and failures, but does not create an empty file-delivery row', () => {
    const task = fixture(), run = task.runs[0];
    run.events = undefined; run.images = [];
    expect(botTranscriptEntries(task).map(entry => entry.event.kind)).toEqual(['message']);
    run.status = 'failed'; run.detail = '文件保存失败，请重试';
    expect(botTranscriptEntries(task).at(-1)).toMatchObject({ run: { detail: '文件保存失败，请重试' }, event: { kind: 'delivery' } });
});

it('does not repeat an assistant reply as a raw failure report', () => {
    const run = fixture().runs[0];
    run.detail = run.content = '已经完成界面方案。'.repeat(20);
    expect(botRunNotice(run)).not.toContain(run.content);
    run.detail = 'HTTP 401：当前 Key 无效';
    expect(botRunNotice(run)).toBe(run.detail);
});

it('opens web, document and prompt deliverables without listing internal auxiliary files', () => {
    const task = fixture(), run = task.runs[0]; run.images = [];
    run.content = '页面在 http://127.0.0.1:8899/，可以预览。';
    run.artifacts = ['outputs/bots/ui/index.html', 'outputs/bots/ui/spec.pdf', 'outputs/bots/ui/brief.docx', 'outputs/bots/ui/prompt.txt', 'outputs/bots/ui/layout.json'];
    expect(botRunResources(task, run).map(resource => resource.kind)).toEqual(['browser', 'files', 'files', 'files']);
    expect(botRunResources(task, run)[0]).toMatchObject({ url: 'http://127.0.0.1:8899/', runId: run.id, rootPath: task.rootPath });
    expect(botTranscriptEntries(task).at(-1)?.event.kind).toBe('delivery');
    run.content = '页面已完成。';
    expect(botRunResources(task, run)[0].path).toContain('index.html');
});

it('shows prompt files written during the run even when the final artifact list omitted them', () => {
    const task = fixture(), run = task.runs[0]; run.images = []; run.artifacts = ['outputs/prompt.md'];
    const edit = { undoId: 'write-1', path: 'C:/workspace/outputs/prompt.md', relPath: 'outputs/prompt.md', added: 10, removed: 0 };
    run.edits = [edit, { ...edit, undoId: 'write-2', relPath: 'outputs/分镜提示词.txt' }, { ...edit, undoId: 'write-3', relPath: 'outputs/removed.md', undone: true }, { ...edit, undoId: 'write-4', relPath: 'outputs/layout.json' }];
    expect(botRunResources(task, run).map(resource => resource.path)).toEqual(['outputs/prompt.md', 'outputs/分镜提示词.txt']);
    expect(botTranscriptEntries(task).at(-1)?.event.kind).toBe('delivery');
});
it('shows real command-created images verified before a context failure without exposing inputs or foreign paths', () => {
    const task = fixture(), run = task.runs[0]; run.images = []; run.artifacts = []; run.status = 'failed'; task.status = 'failed';
    run.steps = [
        ...Array.from({ length: 9 }, (_, index) => ({ id: String(index), tool: 'view_image', summary: '', meta: `C:\\workspace\\outputs\\cards\\${index + 1}.png`, ok: true, status: 'done' as const })),
        { id: 'source', tool: 'view_image', summary: '', meta: 'C:/workspace/inputs/bot-references/original.png', ok: true, status: 'done' },
        { id: 'foreign', tool: 'view_image', summary: '', meta: 'D:/other/outputs/private.png', ok: true, status: 'done' },
        { id: 'failed', tool: 'view_image', summary: '', meta: 'C:/workspace/outputs/missing.png', ok: false, status: 'error' },
    ];
    expect(botRunResources(task, run).map(file => file.path)).toEqual(Array.from({ length: 9 }, (_, index) => `outputs/cards/${index + 1}.png`));
    expect(botTranscriptEntries(task).some(entry => entry.event.kind === 'delivery')).toBe(true);
    expect(run.status).toBe('failed');
});

it('shows a composed MP4 as a conversation artifact and retains its prompt document', () => {
    const task = fixture();
    task.runs[0].artifacts = ['outputs/bots/test/film.mp4', 'outputs/bots/test/storyboard.md', 'outputs/bots/test/film.json'];
    expect(botRunResources(task, task.runs[0]).map(r => r.path)).toEqual(['outputs/bots/test/film.mp4', 'outputs/bots/test/storyboard.md']);
});

it('hides internal himg sidecars while preserving authored prompts and friendly media labels', () => {
    const task = fixture(), run = task.runs[0]; run.images = [];
    const hash = '283c515c2a1cf2a5fcda9bb5527b58f1';
    run.artifacts = [`outputs/images/himg-${hash}-0.prompt.md`, `outputs/images/himg-${hash}-0-2.json`, `outputs/images/himg-${hash}-0-1-1.jpg`, 'outputs/prompt.md'];
    expect(isInternalBotArtifact(`outputs/images/himg-${hash}-0.prompt.md`)).toBe(true);
    expect(isInternalBotArtifact(`outputs/images/himg-${hash}-0-2.json`)).toBe(true);
    expect(isInternalBotArtifact('outputs/prompt.md')).toBe(false);
    expect(formatBotArtifactName(`outputs/images/himg-${hash}-0-1-1.jpg`)).toBe('生成图片.jpg');
    expect(formatBotArtifactName('outputs/prompt.md')).toBe('prompt.md');
    expect(botRunResources(task, run).map(r => r.path)).toEqual([`outputs/images/himg-${hash}-0-1-1.jpg`, 'outputs/prompt.md']);
});
