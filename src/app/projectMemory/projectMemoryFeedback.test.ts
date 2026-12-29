import { beforeEach, expect, it } from 'vitest';
import type { ChatMessage, HistoryItem } from '../../types';
import { buildChatConversationSystemPrompt } from '../../utils/chatConversationPrompt';
import { buildProjectMemoryPrompt, confirmProjectMemoryCandidate, getProjectMemoryState, mergeProjectMemoryStateSnapshots, purgeProjectMemoryItem, removeProjectMemoryItem, resetProjectMemoryStoreForTests, retrieveProjectMemories, setProjectMemoryEnabled, setProjectMemoryLearning, setProjectMemorySessionDisabled, toggleProjectMemoryItemEnabled, upsertProjectMemoryCandidate, upsertProjectMemoryItem } from '../../stores/projectMemoryStore';
import { captureProjectMemoryUtterances } from './useProjectMemoryAutoCapture';
import { captureRepeatedProjectCorrections, correctionSentences, memoryFeedbackResult, saveProjectMemoryFeedback, type MemoryFeedbackResult } from './projectMemoryFeedback';

const result: MemoryFeedbackResult = { label: '角色海报', task: '角色海报', projectId: 'p', signalId: 'output:1', sourcePrompt: '旧提示词里的特定模型和文字不应被直接复用', evidence: [{ id: 'e1', type: 'history', sourceId: 'h1', label: '结果1' }] };
const rule = '保留参考角色服装与配色，标题放在留白处';
const save = (overrides: Partial<Parameters<typeof saveProjectMemoryFeedback>[0]> = {}) => saveProjectMemoryFeedback({ result, kind: 'approved', task: result.task, rule, reuse: 'project', ...overrides })!;
const messages = (): ChatMessage[] => [
    { id: 'task', role: 'user', content: '制作角色海报' },
    { id: 'a', role: 'user', content: '不要改变参考角色的服装' },
    { id: 'b', role: 'user', content: '请不要再改变参考角色的服装' },
];
beforeEach(() => resetProjectMemoryStoreForTests());

it('uses explicit feedback in real Chat context only for related tasks and its chosen canvas', () => {
    const item = save();
    expect(item.status).toBe('active');
    const prompt = buildChatConversationSystemPrompt({ projectId: 'p', query: '做一张角色海报，这次用横版' });
    expect(prompt).toContain(rule);
    expect(prompt).toContain('当前用户');
    expect(prompt).not.toContain(result.sourcePrompt);
    expect(buildChatConversationSystemPrompt({ projectId: 'other', query: '角色海报' })).not.toContain(rule);
    expect(buildChatConversationSystemPrompt({ projectId: 'p', query: '计算今天的账单' })).not.toContain(rule);
    expect(buildChatConversationSystemPrompt({ projectId: 'p', query: '继续下一张' })).toContain(rule);
    expect(item.useCount).toBe(0); // Retrieval is not a claim that a result followed the lesson.
});

it('reuses across canvases only when explicitly chosen, and persists origin and feedback through recovery', () => {
    save({ reuse: 'similar' });
    const snapshot = JSON.parse(JSON.stringify(getProjectMemoryState()));
    resetProjectMemoryStoreForTests(mergeProjectMemoryStateSnapshots(snapshot, {}));
    expect(getProjectMemoryState().items[0].experience).toMatchObject({ sourceProjectId: 'p', signals: ['output:1'], task: '角色海报' });
    expect(buildProjectMemoryPrompt({ projectId: 'other', query: '角色海报' })).toContain(rule);
    expect(buildProjectMemoryPrompt({ projectId: 'other', query: '计算账单' })).not.toContain(rule);
});

it('deduplicates the same output, merges independent feedback, and preserves edited lessons', () => {
    const item = save();
    save();
    expect(getProjectMemoryState().items).toHaveLength(1);
    expect(getProjectMemoryState().items[0].experience?.signals).toHaveLength(1);
    upsertProjectMemoryItem({ ...item, content: '我修改后的做法：保留完整轮廓', experience: { ...item.experience!, projectId: undefined }, markUserEdited: true });
    save({ result: { ...result, signalId: 'output:2', evidence: [{ id: 'e2', type: 'history', sourceId: 'h2', label: '结果2' }] } });
    expect(getProjectMemoryState().items).toHaveLength(1);
    expect(getProjectMemoryState().items[0]).toMatchObject({ content: '我修改后的做法：保留完整轮廓', experience: { signals: ['output:1', 'output:2'] } });
    expect(getProjectMemoryState().items[0].experience?.projectId).toBeUndefined();
});

it('keeps different scopes and feedback types separate', () => {
    save(); save({ result: { ...result, projectId: 'q' } }); save({ kind: 'correction' });
    expect(getProjectMemoryState().items).toHaveLength(3);
    expect(retrieveProjectMemories({ projectId: 'p', query: '角色海报' })).toHaveLength(2);
});

it('requires independent direct user corrections, keeps candidates out until confirmed, and rescans idempotently', () => {
    expect(captureRepeatedProjectCorrections([messages()[0], messages()[1], messages()[1]], 's', 'p')).toBe(0);
    expect(captureRepeatedProjectCorrections(messages(), 's', 'p')).toBe(1);
    const item = getProjectMemoryState().items[0];
    expect(item.status).toBe('candidate');
    expect(item.experience?.signals).toHaveLength(2);
    expect(buildProjectMemoryPrompt({ projectId: 'p', query: '角色海报' })).not.toContain(item.content);
    confirmProjectMemoryCandidate(item.id);
    expect(buildProjectMemoryPrompt({ projectId: 'p', query: '角色海报' })).toContain(item.content);
    const logCount = getProjectMemoryState().evolutionLog.length;
    captureRepeatedProjectCorrections(messages(), 's', 'p');
    expect(getProjectMemoryState().evolutionLog).toHaveLength(logCount);
    expect(getProjectMemoryState().items[0].experience?.signals).toHaveLength(2);
});

it('does not learn model claims, quotations, vague complaints, or the same correction on different tasks', () => {
    const ignored: ChatMessage[] = [messages()[0], ...['a', 'b'].flatMap(id => [
        { id: `${id}-model`, role: 'assistant' as const, content: '不要改变参考角色的服装' },
        { id: `${id}-quote`, role: 'user' as const, content: '> 不要改变参考角色的服装' },
        { id: `${id}-code`, role: 'user' as const, content: '```\n不要改变参考角色的服装\n```' },
        { id: `${id}-vague`, role: 'user' as const, content: '不好看，重做' },
    ])];
    expect(captureRepeatedProjectCorrections(ignored, 's', 'p')).toBe(0);
    expect(captureRepeatedProjectCorrections([messages()[0], messages()[1], { id: 'new', role: 'user', content: '制作商品主图' }, messages()[2]], 's', 'p')).toBe(0);
});

it('uses the task subject rather than old generation instructions to retrieve repeated corrections', () => {
    const turns: ChatMessage[] = [
        { id: 'brief', role: 'user', content: '【知序真实验收】请直接生成一张狐狸海报：一只橙色小狐狸捧书，奶油白背景。16:9，1K，只生成一张。使用 Nano Banana 2 模型。' },
        { id: 'fix1', role: 'user', content: '背景不要出现文字、水印或装饰花边。' },
        { id: 'fix2', role: 'user', content: '背景不要出现文字、水印或装饰花边。' },
    ];
    captureRepeatedProjectCorrections(turns, 's', 'p');
    const item = getProjectMemoryState().items[0];
    expect(item.experience?.task).toBe('狐狸海报');
    confirmProjectMemoryCandidate(item.id);
    expect(retrieveProjectMemories({ projectId: 'p', query: '请生成一张狐狸海报' })).toHaveLength(1);
    expect(retrieveProjectMemories({ projectId: 'p', query: '台灯产品摄影方案，只给一段文字，不要生成图片。' })).toEqual([]);
});

it('does not turn a one-off correction into a global rule and scopes explicit canvas commitments', () => {
    captureProjectMemoryUtterances([messages()[1]], 's', 'p');
    expect(getProjectMemoryState().items).toHaveLength(0);
    captureProjectMemoryUtterances([{ id: 'long', role: 'user', content: '记住这个画布的角色海报不要改变服装' }], 's', 'p');
    expect(getProjectMemoryState().items[0].experience?.projectId).toBe('p');
    expect(buildProjectMemoryPrompt({ projectId: 'other', query: '角色海报' })).not.toContain('不要改变服装');
});

it('respects learning, global/session recall and item switches without losing feedback', () => {
    setProjectMemoryLearning('workflowEvolution', false);
    expect(captureRepeatedProjectCorrections(messages(), 's', 'p')).toBe(0);
    const item = save();
    setProjectMemoryEnabled(false);
    expect(retrieveProjectMemories({ projectId: 'p', query: '角色海报' })).toEqual([]);
    setProjectMemoryEnabled(true);
    setProjectMemorySessionDisabled('s', true);
    expect(retrieveProjectMemories({ projectId: 'p', sessionId: 's', query: '角色海报' })).toEqual([]);
    toggleProjectMemoryItemEnabled(item.id);
    expect(retrieveProjectMemories({ projectId: 'p', query: '角色海报' })).toEqual([]);
    expect(getProjectMemoryState().items).toHaveLength(1);
});

it('does not resurrect deleted or purged feedback through rescans or recovery', () => {
    captureRepeatedProjectCorrections(messages(), 's', 'p');
    const old = getProjectMemoryState(), item = old.items[0];
    removeProjectMemoryItem(item.id);
    captureRepeatedProjectCorrections(messages(), 's', 'p');
    expect(getProjectMemoryState().items[0].status).toBe('deleted');
    purgeProjectMemoryItem(item.id);
    resetProjectMemoryStoreForTests(mergeProjectMemoryStateSnapshots(getProjectMemoryState(), old));
    captureRepeatedProjectCorrections(messages(), 's', 'p');
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('rejects invalid experience metadata instead of silently turning it into global memory', () => {
    expect(save({ task: '  ' })).toBeNull();
    const experience = { kind: 'correction' as const, task: '  ', projectId: 'p', signals: [] };
    expect(upsertProjectMemoryCandidate({ scope: 'personal', content: rule, experience })).toBeNull();
    expect(upsertProjectMemoryItem({ scope: 'personal', category: 'corrections', content: rule, experience })).toBeNull();
    const valid = save();
    const snapshot = { ...getProjectMemoryState(), items: [{ ...valid, experience }] };
    resetProjectMemoryStoreForTests(mergeProjectMemoryStateSnapshots(snapshot, {}));
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('ties feedback to the clicked image and its actual generation history rather than a later edited node prompt', () => {
    const history = { id: 'h', status: 'completed', modelName: 'model', url: 'grid', prompt: 'actual generation prompt', mjImages: ['first', 'second'], mjThumbnails: ['thumb-first', 'thumb-second'] } as HistoryItem;
    const feedback = memoryFeedbackResult({ url: 'second', history, projectId: 'p' })!;
    expect(feedback.evidence[0]).toMatchObject({ thumbnailUrl: 'thumb-second', label: expect.stringContaining('第 2 张') });
    expect(feedback.sourcePrompt).toBe(history.prompt);
    expect(feedback.signalId).not.toBe(memoryFeedbackResult({ url: 'first', history })!.signalId);
    expect(memoryFeedbackResult({ url: 'second', history: { ...history, status: 'failed' } })).toBeNull();
    expect(memoryFeedbackResult({ url: 'second' })).toBeNull();
});

it('filters multi-clause task briefs out of verbatim corrections and groups normalized task labels', () => {
    const brief = '继续帮我给这四只设计一下，质感我需要参考图的那种2D的感觉，然后幻兽的角色可以小一点，然后背景可以根据幻兽的样式设计，但是不要强过主体，主要凸显幻兽';
    expect(correctionSentences(brief)).toEqual([]);
    const briefWithCleanClause = '继续帮我设计这一组海报，画面质感统一，但是背景不要强过主体和角色';
    expect(correctionSentences(briefWithCleanClause)).toEqual(['背景不要强过主体和角色']);
    const turns: ChatMessage[] = [
        { id: 't1', role: 'user', content: '请生成一张狐狸海报' },
        { id: 'c1', role: 'user', content: '背景不要出现文字或水印。' },
        { id: 't2', role: 'user', content: '狐狸海报' },
        { id: 'c2', role: 'user', content: '背景不要出现文字或水印。' },
    ];
    expect(captureRepeatedProjectCorrections(turns, 's', 'p')).toBe(1);
    expect(getProjectMemoryState().items[0].experience?.signals).toHaveLength(2);
    expect(getProjectMemoryState().items[0].experience?.task).toBe('狐狸海报');
});
