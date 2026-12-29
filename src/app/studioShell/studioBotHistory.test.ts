import { expect, it } from 'vitest';
import { botRecentHistory, readBotHistory } from './studioBotHistory';
import type { BotRun, BotTask } from './studioBots';

const run = (id: string): BotRun => ({ id, botId: 'chief', input: '', modelId: '', status: 'completed', content: `回复 ${id}`, detail: '', artifacts: [], images: [], steps: [], edits: [], startedAt: 1 });
const task = (id: string): BotTask => ({ id, botId: 'chief', prompt: '用户原话', rootPath: 'C:/test', outputDir: '', files: [], runs: [], status: 'completed', createdAt: 1 });

it('keeps the original request even when a team produces more than twelve replies', () => {
    const prior = { ...task('prior'), prompt: '开头要求' + '正文'.repeat(5000) + '结尾纠正：禁止重新生成', runs: Array.from({ length: 20 }, (_, i) => run(String(i))) };
    const recent = botRecentHistory([prior], []);
    expect(recent).toHaveLength(12);
    expect(recent[0].role).toBe('user');
    expect(recent[0].content).toContain('开头要求');
    expect(recent[0].content).toContain('禁止重新生成');
    expect(recent.at(-1)!.content).toContain('回复 19');
    expect(recent[0].content).toContain('read_chat_history');
    expect(botRecentHistory([prior], [], { contextWindow: 2048 }).reduce((sum, row) => sum + row.content.length, 0)).toBeLessThanOrEqual(1000);
});

it('searches and pages complete question answers, attachments and artifact paths within the current chat', () => {
    const answer = '自填原话'.repeat(4000) + '结尾决定';
    const prior = task('prior');
    prior.files = [{ name: '参考布局.png', isImage: true, url: 'data:image/png;base64,DO_NOT_INJECT' }];
    prior.runs = [{ ...run('reply'), artifacts: ['outputs/final-scene.mp4'], questionAnswers: [{ id: 'question-1', at: 2, questions: [{ id: 'layout', question: '采用哪种布局？', options: [{ label: '整屏绿幕' }], multiSelect: false }], answers: [{ id: 'layout', selected: ['整屏绿幕'], custom: answer }] }] }];
    const current = task('current');
    const privateTask = { ...task('private'), conversationId: 'other-group', prompt: '整屏绿幕' };
    for (const query of ['整屏绿幕', '参考布局', 'final-scene']) {
        expect(readBotHistory([prior, privateTask, current], current, [], { query }).entries?.map(entry => entry.taskId)).toEqual(['prior']);
    }
    let full = '', offset: number | undefined = 0;
    while (offset !== undefined) {
        const page = readBotHistory([prior, privateTask, current], current, [], { task_id: 'prior', offset });
        full += page.text;
        offset = page.nextOffset;
    }
    expect(full).toContain('采用哪种布局？');
    expect(full).toContain(answer);
    expect(full).toContain('参考布局.png');
    expect(full).not.toContain('DO_NOT_INJECT');
    expect(botRecentHistory([prior], []).some(row => row.role === 'user' && row.content.includes('整屏绿幕'))).toBe(true);
    expect(() => readBotHistory([prior, privateTask, current], current, [], { task_id: 'private' })).toThrow('可读历史');
});
