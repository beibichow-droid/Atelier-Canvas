import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import type { BotProfile, BotTask } from './studioBots';
vi.mock('./studioBotCompletion', () => ({ requestBotText: vi.fn() }));
vi.mock('./studioHomeChat', () => ({ getStudioHomeChat: () => ({ modelId: 'chat' }), listStudioHomeChatModels: () => [{ id: 'chat', provider: '用户聊天别名', modelName: 'actual-chat', key: 'SECRET', chatCapabilities: { tools: true } }] }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getConfigsByType: (type: string) => [{ id: type, provider: `用户${type}模型`, modelName: `actual-${type}`, key: 'SECRET' }] } }));
import { requestBotText } from './studioBotCompletion';
import { suggestBotRole } from './studioBotRole';
import { isBotPromptFailure, rewriteBotGenerationPrompt } from './studioBotGenerationRecovery';
import { botHistoryTasks, botRecentHistory, readBotHistory } from './studioBotHistory';
const bot: BotProfile = { id: 'one', name: '分镜师', role: '视频分镜', instructions: '按原节奏，不加字幕', modelId: 'chat', imageModelId: 'Image', videoModelId: 'Video', skills: [{ name: '分镜', path: 'canvas:one' }] };
const signal = () => new AbortController().signal;
const failed = (errorMsg = 'Your request was rejected by the safety system.'): HistoryItem => ({ id: 'image', type: 'image', url: '', status: 'failed', errorMsg, prompt: '原始合法创意', progress: 0, time: '', modelName: 'Image' });
beforeEach(() => vi.clearAllMocks());

describe('Bot generation recovery and role drafting', () => {
    it.each(['network timeout', 'quota exceeded', 'HTTP 429', '保存失败', '安全审核失败，但积分不足', 'unknown error'])('does not resubmit non-prompt or uncertain errors: %s', error => expect(isBotPromptFailure(failed(error))).toBe(false));
    it('reads the actual error, rewrites once without permitting safety evasion, and rejects unusable drafts', async () => {
        vi.mocked(requestBotText).mockResolvedValueOnce('{"prompt":"清晰的合规创意，保留构图","reason":"消除歧义"}');
        expect(await rewriteBotGenerationPrompt(bot, failed(), '用户生成要求', signal())).toContain('保留构图');
        expect(vi.mocked(requestBotText).mock.calls[0][1]).toContain('绝不通过');
        expect(vi.mocked(requestBotText).mock.calls[0][2]).toContain('safety system');
        vi.mocked(requestBotText).mockResolvedValueOnce('{"prompt":null,"reason":"需要用户调整核心要求"}');
        await expect(rewriteBotGenerationPrompt(bot, failed(), '', signal())).rejects.toThrow('未自动重交');
        vi.mocked(requestBotText).mockResolvedValueOnce('{"prompt":"原始合法创意"}');
        await expect(rewriteBotGenerationPrompt(bot, failed(), '', signal())).rejects.toThrow('未改变');
        expect(isBotPromptFailure({ ...failed(), status: 'generating' })).toBe(false);
        expect(isBotPromptFailure({ ...failed(), url: 'https://saved.test/image.png' })).toBe(false);
        expect(isBotPromptFailure({ ...failed(), harnessImage: { retryOf: 'original' } as never })).toBe(false);
    });
    it('uses configured names, model identities and skills without leaking keys or mutating the role', async () => {
        vi.mocked(requestBotText).mockResolvedValue('负责按原片节奏拆镜，交付分镜与提示词。');
        const original = structuredClone(bot);
        expect(await suggestBotRole(bot, signal())).toContain('分镜');
        const [selected, system, input] = vi.mocked(requestBotText).mock.calls[0];
        expect(selected).toEqual(bot); expect(input).toContain('用户聊天别名'); expect(input).toContain('actual-Video');
        expect(input).toContain('按原节奏'); expect(input).not.toContain('SECRET'); expect(system).toContain('完整口播');
        expect(bot).toEqual(original);
        vi.mocked(requestBotText).mockResolvedValueOnce(''); await expect(suggestBotRole(bot, signal())).rejects.toThrow('原职责已保留');
        const aborted = new AbortController(); aborted.abort();
        await expect(suggestBotRole(bot, aborted.signal)).rejects.toThrow();
    });
});

const task = (id: string, chat = 'direct:one', content = '历史正文'): BotTask => ({ id, conversationId: chat, botId: 'one', rootPath: 'C:/work', createdAt: 1, prompt: `问题${id}`, files: [], outputDir: '', status: 'completed', runs: [{ id: `run-${id}`, botId: 'one', input: '', modelId: 'chat', status: 'completed', content, detail: '完成', images: [], artifacts: ['outputs/结果.md'], edits: [], steps: [], startedAt: 1 }] });
describe('bounded Bot history', () => {
    it('caps initial messages and pages full originals without crossing conversation, workspace or future boundaries', () => {
        const all = Array.from({ length: 40 }, (_, i) => task(String(i), 'group:one', '长正文'.repeat(5000)));
        const current = task('now', 'group:one');
        const tasks = [...all, task('private'), { ...task('other-root', 'group:one'), rootPath: 'C:/elsewhere' }, current, task('future', 'group:one')];
        const history = botHistoryTasks(tasks, current);
        expect(history).toHaveLength(40);
        const recent = botRecentHistory(history, [bot]);
        expect(recent.length).toBeLessThanOrEqual(12); expect(JSON.stringify(recent).length).toBeLessThan(27000);
        expect(botRecentHistory(history, [bot], { contextWindow: 4096 }).map(row => row.content).join('').length).toBeLessThan(2500);
        const search = readBotHistory(tasks, current, [bot], { query: '问题0' }); expect(search.entries?.map(row => row.taskId)).toEqual(['0']);
        const page = readBotHistory(tasks, current, [bot], { task_id: '0' }); expect(page.text?.length).toBe(12000); expect(page.nextOffset).toBe(12000);
        const end = readBotHistory(tasks, current, [bot], { task_id: '0', offset: page.nextOffset }); expect(end.text).toContain('outputs/结果.md');
        for (const id of ['private', 'other-root', 'future']) expect(() => readBotHistory(tasks, current, [bot], { task_id: id })).toThrow('不在');
        expect(() => readBotHistory(tasks, current, [bot], { offset: -1 })).toThrow('非负');
        expect(all[0].runs[0].content.length).toBe(15000);
    });
});
