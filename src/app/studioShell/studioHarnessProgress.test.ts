import { describe, expect, it } from 'vitest';
import { readAgentToolUsage } from '../../utils/chatCompletionStream';
import { accumulateHarnessUsage, harnessCacheHit, harnessMeterFacts, harnessSessionFacts } from './studioHarnessProgress';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { persistableLocalSkillMessages } from './studioHomeLocalSkillMessages';

describe('actual provider token accounting', () => {
    it.each([
        [{ usage: { prompt_tokens: 100, completion_tokens: 20, prompt_cache_hit_tokens: 60 } }, 100, 60, 0],
        [{ usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 60 } } }, 100, 60, 0],
        [{ usage: { input_tokens: 40, output_tokens: 20, cache_read_input_tokens: 60, cache_creation_input_tokens: 10 } }, 110, 60, 10],
        [{ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, cachedContentTokenCount: 60 } }, 100, 60, 0],
    ] as const)('normalizes provider buckets without counting a cached token twice: %j', (raw, input, read, write) => {
        const sample = readAgentToolUsage(raw)!;
        expect(sample).toMatchObject({ inputTokens: input, cachedInputTokens: read, cacheReported: true });
        expect(sample.cacheWriteTokens ?? 0).toBe(write);
        const ledger = accumulateHarnessUsage(undefined, sample);
        expect(ledger.uncachedInput + ledger.cacheRead + (ledger.cacheWrite || 0) + ledger.output).toBe(input + 20);
        expect(harnessCacheHit(ledger)).toBeCloseTo(read / input);
    });
    it('keeps missing cache data unknown and preserves reasoning as a subset of output', () => {
        const sample = readAgentToolUsage({ usage: { prompt_tokens: 100, completion_tokens: 20, completion_tokens_details: { reasoning_tokens: 7 } } })!;
        const ledger = accumulateHarnessUsage(undefined, sample);
        expect(ledger).toMatchObject({ output: 20, reasoning: 7, cacheReported: false });
        expect(harnessCacheHit(ledger)).toBeNull();
        expect(readAgentToolUsage({ usage: { input_tokens: 1, cache_read_input_tokens: 'bad', output_tokens: 1 } })).toBeNull();
        expect(readAgentToolUsage({ usage: { prompt_tokens: -1, completion_tokens: 10 } })).toBeNull();
    });
    it('counts an explicit cache zero as reported and degrades mixed unknown samples honestly', () => {
        const sample = readAgentToolUsage({ usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 0 } } })!;
        const known = accumulateHarnessUsage(undefined, sample);
        expect(harnessCacheHit(known)).toBe(0);
        const mixed = accumulateHarnessUsage(known, { inputTokens: 50, outputTokens: 10, cachedInputTokens: 0, cacheReported: false });
        expect(harnessCacheHit(mixed)).toBeNull();
    });
});

describe('durable session metrics', () => {
    const message: StudioHomeLocalSkillMessage = {
        id: 'a', role: 'assistant', content: '完成', timestamp: 1000, endedAt: 21000, outcome: 'answered', modelName: 'test', contextWindow: 10000,
        modelCalls: [{ id: '1', startedAt: 1000, firstTokenAt: 2000, endedAt: 4000, outputTokens: 100 }, { id: '2', startedAt: 10000, firstTokenAt: 13000, endedAt: 17000, outputTokens: 200 }],
        usageLedger: { uncachedInput: 700, cacheRead: 300, cacheWrite: 0, output: 300, latestPrompt: 600, cacheReported: true },
        contextParts: { system: 100, tools: 50, messages: 450 },
        agentMindTrace: [{ id: 'tool', kind: 'observe', label: '读取', startedAt: 4000, endedAt: 6000, status: 'done' }],
    };
    it('counts conversation turns separately from model steps, excludes idle time from TPS and persists samples', () => {
        const restored = persistableLocalSkillMessages([message, { ...message, id: 'b' }]);
        const facts = harnessSessionFacts(restored);
        expect(facts).toMatchObject({ rounds: 2, steps: 4, total: 2600, hit: 0.3, windowTokens: 10000, pressure: 600 });
        expect(facts.durations).toMatchObject({ modelMs: 20000, toolMs: 4000, ttftMs: 2000, tps: 50 });
        expect(restored[0].modelCalls).toEqual(message.modelCalls);
        expect(restored[0].usageLedger).toEqual(message.usageLedger);
    });
    it('uses explicitly labeled context estimates when no billed usage exists', () => {
        const facts = harnessMeterFacts({ ...message, usageLedger: undefined, modelCalls: undefined, contextParts: { system: 100, tools: 50, messages: 450 } });
        expect(facts).toMatchObject({ estimated: true, ratio: 0.06, total: 0 });
        expect(facts.hit).toBeNull();
    });
    it('does not inherit context pressure from a different model or count a compact notification as a turn', () => {
        const facts = harnessSessionFacts([message, { id: 'notice', role: 'assistant', content: '已压缩', timestamp: 22000, outcome: 'answered', modelName: 'other' }]);
        expect(facts).toMatchObject({ rounds: 1, steps: 2, total: 1300, ratio: null });
    });
});


it('labels unreported model usage as incomplete and estimates the latest context honestly', () => {
    const sample: StudioHomeLocalSkillMessage = { id: 'x', role: 'assistant', content: '答', timestamp: 1, modelName: 'test', contextWindow: 10000,
        usageLedger: { uncachedInput: 100, cacheRead: 100, output: 10, latestPrompt: 200, cacheReported: true },
        modelCalls: [{ id: 'a', startedAt: 1, endedAt: 2, outputTokens: 10 }, { id: 'b', startedAt: 3, endedAt: 4 }],
        contextParts: { system: 10, tools: 10, messages: 280 } };
    expect(harnessSessionFacts([sample])).toMatchObject({ usageIncomplete: true, hit: null, total: 210, estimated: true, pressure: 300 });
});
