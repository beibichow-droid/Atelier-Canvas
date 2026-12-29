import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import type { HistoryItem } from '../../types';
import { creatorDate, creatorDateOffset, creatorHistoryActivity, creatorSavedUsageActivity, creatorTokenActivity, summarizeCreatorActivity, type CreatorActivity } from '../creatorStats';
import { openCreatorDatabase, putCreatorActivities, readCreatorActivities } from '../creatorStatsStore';
import { consumeOpenAiAgentToolCompletionStream } from '../chatCompletionStream';
import { readAgentChatStream } from '../agentChatStream';

const now = new Date(2026, 9, 8, 12);
const history = (patch: Partial<HistoryItem> = {}): HistoryItem => ({ id: 'image-1', type: 'image', url: 'local-result', time: '', status: 'completed', progress: 100, modelName: 'test', timestamp: now.getTime(), ...patch });
const activity = (id: string, daysAgo: number, images = 1): CreatorActivity => ({ id, at: creatorDateOffset(now, -daysAgo).getTime(), images, videos: 0, input: 0, output: 0, reported: 0 });
beforeAll(() => { vi.stubGlobal('indexedDB', indexedDB); vi.stubGlobal('window', new EventTarget()); });
beforeEach(async () => { const db = await openCreatorDatabase(); await new Promise<void>((resolve, reject) => { const tx = db.transaction('activity', 'readwrite'); tx.objectStore('activity').clear(); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); });
afterAll(() => vi.unstubAllGlobals());

describe('local creator statistics', () => {
    it('counts only completed media, handles batch slots and preserves unknown dates', () => {
        expect(creatorHistoryActivity(history({ status: 'failed' }))).toBeNull();
        expect(creatorHistoryActivity(history({ status: 'generating' }))).toBeNull();
        expect(creatorHistoryActivity(history({ type: 'audio' }))).toBeNull();
        expect(creatorHistoryActivity(history({ url: '' }))).toBeNull();
        expect(creatorHistoryActivity(history({ mjImages: ['a', 'b', 'b'], _mjAssetIds: ['1', '2', '3', '4'] }))?.images).toBe(4);
        expect(creatorHistoryActivity(history({ type: 'video' }))?.videos).toBe(1);
        const row = creatorHistoryActivity(history({ timestamp: undefined, time: '12:00:00' }))!;
        expect(row.at).toBe(0);
        const all = summarizeCreatorActivity([row], 'all', now);
        expect(all.total.images).toBe(1); expect(all.undated).toBe(1); expect(all.activeDays).toBe(0);
        expect(summarizeCreatorActivity([row], '30', now).total.images).toBe(0);
    });
    it('upserts concurrent snapshots without doubling results or losing a completed batch', async () => {
        const row = creatorHistoryActivity(history())!;
        await Promise.all([putCreatorActivities([row, row]), putCreatorActivities([{ ...row, images: 4 }]), putCreatorActivities([row])]);
        expect(await readCreatorActivities()).toEqual([{ ...row, images: 4 }]);
        await putCreatorActivities([]); // Removing a history item does not remove its achievement.
        expect((await readCreatorActivities())[0].images).toBe(4);
    });
    it('uses actual input and output without double-counting cache and reasoning', () => {
        const row = creatorTokenActivity('call', { inputTokens: 120, cachedInputTokens: 60, cacheWriteTokens: 20, outputTokens: 40, reasoningOutputTokens: 30 }, now.getTime());
        expect(row.input + row.output).toBe(160);
        const invalid = creatorTokenActivity('invalid', { inputTokens: NaN, cachedInputTokens: -1, outputTokens: Infinity }, now.getTime());
        expect(invalid.input + invalid.output).toBe(0);
    });
    it('backfills settled old model usage without counting current or unfinished rounds again', () => {
        const message = { id: 'old-round', role: 'assistant', timestamp: 100, endedAt: 200, usageLedger: { uncachedInput: 30, cacheRead: 50, cacheWrite: 20, output: 40 }, usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 } };
        const old = creatorSavedUsageActivity(message, 300)!;
        expect(old.input + old.output).toBe(140);
        expect(creatorSavedUsageActivity(message, 150)).toBeNull();
        expect(creatorSavedUsageActivity({ ...message, endedAt: undefined }, 300)).toBeNull();
        expect(creatorSavedUsageActivity({ ...message, role: 'user' }, 300)).toBeNull();
    });
    it('filters dates consistently and handles yesterday grace, gaps and future records', () => {
        const rows = [activity('yesterday', 1), activity('previous', 2), activity('gap', 4), activity('old', 45), activity('future', -1)];
        const summary = summarizeCreatorActivity(rows, '30', now);
        expect(summary.total.images).toBe(3); expect(summary.current).toBe(2); expect(summary.longest).toBe(2);
        expect(summary.heatmap).toHaveLength(371);
        expect(new Date(`${summary.heatmap[0].date}T12:00:00`).getDay()).toBe(1);
        expect(summarizeCreatorActivity(rows.filter(row => row.id !== 'future'), '30', creatorDateOffset(now, 1)).current).toBe(0);
        expect(creatorDate(creatorDateOffset(new Date(2026, 0, 1), -1))).toBe('2025-12-31');
    });
    it('counts today by local midnight and advances to the next calendar day', () => {
        const rows = [
            { ...activity('yesterday', 1), at: new Date(2026, 9, 7, 23, 59, 59, 999).getTime() },
            { ...activity('midnight', 0, 2), at: new Date(2026, 9, 8).getTime(), videos: 1, input: 100, output: 20, reported: 1 },
            { ...activity('evening', 0, 3), at: new Date(2026, 9, 8, 23, 59, 59, 999).getTime() },
            { ...activity('tomorrow', -1, 7), at: new Date(2026, 9, 9).getTime() },
            { ...activity('undated', 0, 50), at: 0 },
        ];
        const today = summarizeCreatorActivity(rows, '1', now);
        expect(today.total).toMatchObject({ images: 5, videos: 1, input: 100, output: 20, reported: 1 });
        expect([...today.days.keys()]).toEqual(['2026-10-08']);
        expect(today.heatmap.reduce((sum, day) => sum + day.images, 0)).toBe(5);
        expect(today.undated).toBe(0);
        const tomorrow = summarizeCreatorActivity(rows, '1', new Date(2026, 9, 9));
        expect(tomorrow.total.images).toBe(7);
        expect([...tomorrow.days.keys()]).toEqual(['2026-10-09']);
    });
    it('records real stream usage once per response, including repeated cumulative usage events', async () => {
        const chunk = { choices: [{ delta: { content: 'hello' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } };
        const response = new Response(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify({ usage: chunk.usage })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
        await consumeOpenAiAgentToolCompletionStream(response);
        await vi.waitFor(async () => { const rows = await readCreatorActivities(); expect(rows).toHaveLength(1); expect(rows[0].input + rows[0].output).toBe(120); });
        await readAgentChatStream({ response: new Response(JSON.stringify({ choices: [{ message: { content: 'next' } }], usage: { prompt_tokens: 25, completion_tokens: 5 } }), { headers: { 'content-type': 'application/json' } }), format: 'openai', onDelta: () => {} });
        await vi.waitFor(async () => { const rows = await readCreatorActivities(); expect(rows).toHaveLength(2); expect(rows.reduce((total, row) => total + row.input + row.output, 0)).toBe(150); });
    });
    it('retains reported usage when a stream fails and leaves missing usage unestimated', async () => {
        const body = `data: ${JSON.stringify({ usage: { prompt_tokens: 12, completion_tokens: 3 }, error: { message: 'stream failed' } })}\n\n`;
        await expect(consumeOpenAiAgentToolCompletionStream(new Response(body))).rejects.toThrow();
        await consumeOpenAiAgentToolCompletionStream(new Response(JSON.stringify({ choices: [{ message: { content: 'no usage' } }] }), { headers: { 'content-type': 'application/json' } }));
        await vi.waitFor(async () => { const rows = await readCreatorActivities(); expect(rows).toHaveLength(1); expect(rows[0].input + rows[0].output).toBe(15); });
    });
});
