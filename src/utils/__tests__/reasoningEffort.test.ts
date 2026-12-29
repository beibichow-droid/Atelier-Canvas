import { describe, expect, it } from 'vitest';
import { buildResponsesBody } from '../webSearchChat';
import {
    CLAUDE_THINKING_TOGGLE_OPTIONS,
    GEMINI_31_VARIANT_OPTIONS,
    GEMINI_35_VARIANT_OPTIONS,
    GEMINI_THINKING_EFFORT_OPTIONS,
    REASONING_EFFORT_OPTIONS,
    applyReasoningEffortToChatCompletionsBody,
    applyReasoningEffortToResponsesBody,
    buildGeminiOfficialThinkingConfig,
    DEEPSEEK_REASONING_EFFORT_OPTIONS,
    getReasoningEffortOptionsForModel,
    normalizeReasoningEffort,
    normalizeReasoningEffortForModel,
    recommendedFirstByteTimeoutMs,
    recommendedStreamTimeoutMs,
    resolveChatMaxTokensForModel,
    resolveGeminiOfficialThinkingBudget,
    resolveMergedChatModelSelection,
    resolveReasoningEffortForModel,
    resolveThinkingSendModelName,
    supportsReasoningEffortForModel,
    usesClaudeThinkingSendModel,
    MIMO_THINKING_TOGGLE_OPTIONS,
    usesDeepSeekOfficialThinking,
    usesMimoOfficialThinking,
    usesGeminiThinkingSendModel,
    usesGeminiVariantSendModel,
    usesReasoningEffortApiField,
    usesThinkingSendModel,
} from '../reasoningEffort';

describe('GPT 5.6 reasoning effort', () => {
    it('supports Terra / Luna / Sol and Astra aliases', () => {
        expect(supportsReasoningEffortForModel('gpt-5.6-terra')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-5.6-luna')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-5.6-sol')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-6-astra')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-6-astra', 'gpt-6-astra')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-6-luna')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-6-sol', 'gpt-6-sol')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-6.1-sol', 'gpt-6.1-sol')).toBe(true);
        expect(supportsReasoningEffortForModel('gpt-6.3-astra', 'gpt-6.3-astra')).toBe(true);
        expect(supportsReasoningEffortForModel('gemini-3.6-flash')).toBe(false);
    });

    it('normalizes unknown values to high and rejects ultra', () => {
        expect(normalizeReasoningEffort('high')).toBe('high');
        expect(normalizeReasoningEffort('xhigh')).toBe('xhigh');
        expect(normalizeReasoningEffort('max')).toBe('max');
        expect(normalizeReasoningEffort('ultra')).toBe('high');
        expect(normalizeReasoningEffort('none')).toBe('none');
        expect(normalizeReasoningEffort(undefined)).toBe('high');
    });

    it('exposes five menu levels ending at 最大 (API max), without Ultra', () => {
        expect(REASONING_EFFORT_OPTIONS.map((opt) => opt.value)).toEqual([
            'low',
            'medium',
            'high',
            'xhigh',
            'max',
        ]);
        expect(REASONING_EFFORT_OPTIONS.at(-1)).toEqual(
            expect.objectContaining({ value: 'max', label: '最大' }),
        );
        expect(REASONING_EFFORT_OPTIONS.some((opt) => opt.label === 'Ultra' || opt.value === 'ultra')).toBe(
            false,
        );
    });

    it('only resolves effort for supported models', () => {
        expect(resolveReasoningEffortForModel('gpt-5.6-sol', 'max')).toBe('max');
        expect(resolveReasoningEffortForModel('gpt-6-astra', 'high')).toBe('high');
        expect(resolveReasoningEffortForModel('gpt-6-luna', 'max')).toBe('max');
        expect(resolveReasoningEffortForModel('gpt-6.3-astra', 'persistent')).toBe('high');
        expect(resolveReasoningEffortForModel('gemini-3.6-flash', 'high')).toBeUndefined();
    });

    it('writes reasoning.effort on Responses bodies including max', () => {
        const body = buildResponsesBody({
            modelName: 'gpt-5.6-sol',
            input: [{ role: 'user', content: 'hi' }],
            reasoningEffort: 'max',
        });
        expect(body.reasoning).toEqual({ effort: 'max' });
        expect(buildResponsesBody({
            modelName: 'gpt-6-astra',
            input: [{ role: 'user', content: 'hi' }],
            reasoningEffort: 'high',
        }).reasoning).toEqual({ effort: 'high' });
    });

    it('writes reasoning_effort on Chat Completions bodies', () => {
        const body = applyReasoningEffortToChatCompletionsBody(
            { model: 'gpt-5.6-luna', messages: [] },
            'low',
        );
        expect(body.reasoning_effort).toBe('low');
        const responses = applyReasoningEffortToResponsesBody({ model: 'gpt-5.6-terra' }, 'high');
        expect(responses.reasoning).toEqual({ effort: 'high' });
        const astra = applyReasoningEffortToResponsesBody({ model: 'gpt-6-astra' }, 'high');
        expect(astra.reasoning).toEqual({ effort: 'high' });
        expect(usesReasoningEffortApiField('gpt-6-astra')).toBe(true);
    });

    it('gives xhigh / max more stream idle time than the old 240s Local Skill cutoff', () => {
        expect(recommendedStreamTimeoutMs('high')).toBeGreaterThan(240_000);
        expect(recommendedStreamTimeoutMs('xhigh')).toBeGreaterThan(recommendedStreamTimeoutMs('high'));
        expect(recommendedStreamTimeoutMs('max')).toBeGreaterThan(recommendedStreamTimeoutMs('xhigh'));
        expect(recommendedStreamTimeoutMs(undefined, { thirdParty: true })).toBe(600_000);
        expect(recommendedFirstByteTimeoutMs(undefined, { thirdParty: true })).toBe(1_800_000);
        expect(recommendedFirstByteTimeoutMs()).toBe(300_000);
        expect(recommendedStreamTimeoutMs('max', { thirdParty: true })).toBe(600_000);
        expect(recommendedStreamTimeoutMs()).toBe(300_000);
    });
});

describe('Gemini Flash thinking send model', () => {
    it('supports Gemini 3.7 / 3.8 Flash and not other Gemini chat models', () => {
        expect(supportsReasoningEffortForModel('gemini-3.7-flash')).toBe(true);
        expect(supportsReasoningEffortForModel('gemini-3.8-flash')).toBe(true);
        expect(supportsReasoningEffortForModel('gemini-3.8-flash', 'gemini-3.8-flash')).toBe(true);
        expect(usesGeminiThinkingSendModel('gemini-3.7-flash')).toBe(true);
        expect(usesGeminiThinkingSendModel(undefined, 'google/gemini-3.8-flash')).toBe(true);
        expect(supportsReasoningEffortForModel('gemini-3.6-flash')).toBe(false);
        expect(usesGeminiThinkingSendModel('gemini-3.5-flash')).toBe(false);
        expect(usesGeminiThinkingSendModel('gemini-3.6-flash')).toBe(false);
        expect(usesGeminiThinkingSendModel('gemini-4-carbon')).toBe(false);
        expect(supportsReasoningEffortForModel('gemini-4-carbon')).toBe(false);
        expect(resolveReasoningEffortForModel('gemini-4-carbon', 'high')).toBeUndefined();
        expect(usesReasoningEffortApiField('gemini-3.8-flash')).toBe(false);
        expect(usesReasoningEffortApiField('gpt-5.6-sol')).toBe(true);
    });

    it('exposes off plus low / medium / high for Gemini Flash', () => {
        expect(getReasoningEffortOptionsForModel('gemini-3.8-flash').map((opt) => opt.value)).toEqual([
            'none',
            'low',
            'medium',
            'high',
        ]);
        expect(GEMINI_THINKING_EFFORT_OPTIONS).toHaveLength(4);
        expect(getReasoningEffortOptionsForModel('gpt-5.6-sol')).toEqual(REASONING_EFFORT_OPTIONS);
    });

    it('rewrites send model by thinking level', () => {
        expect(resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'high')).toBe(
            'gemini-3.8-flash-thinking-high',
        );
        expect(resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'low')).toBe(
            'gemini-3.8-flash-thinking-low',
        );
        expect(resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'medium')).toBe(
            'gemini-3.8-flash-thinking-medium',
        );
        expect(resolveThinkingSendModelName('gemini-3.7-flash', 'gemini-3.7-flash', 'high')).toBe(
            'gemini-3.7-flash-thinking-high',
        );
        expect(resolveThinkingSendModelName('gemini-3.7-flash', 'gemini-3.7-flash', 'low')).toBe(
            'gemini-3.7-flash-thinking-low',
        );
        expect(resolveThinkingSendModelName('gemini-3.7-flash', 'gemini-3.7-flash', 'medium')).toBe(
            'gemini-3.7-flash-thinking-medium',
        );
        expect(resolveThinkingSendModelName(undefined, 'google/gemini-3.8-flash', 'high')).toBe(
            'google/gemini-3.8-flash-thinking-high',
        );
        expect(
            resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash-thinking-low', 'high'),
        ).toBe('gemini-3.8-flash-thinking-high');
        expect(resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'max')).toBe(
            'gemini-3.8-flash-thinking-high',
        );
        expect(resolveThinkingSendModelName('gpt-5.6-sol', 'gpt-5.6-sol', 'high')).toBe('gpt-5.6-sol');
        expect(resolveThinkingSendModelName('gemini-4-argon', 'gemini-4-argon', 'low')).toBe(
            'gemini-4-argon-thinking-low',
        );
        expect(resolveThinkingSendModelName('gemini-4-argon', 'gemini-4-argon', 'medium')).toBe(
            'gemini-4-argon-thinking-medium',
        );
        expect(resolveThinkingSendModelName('gemini-4-argon', 'gemini-4-argon', 'high')).toBe(
            'gemini-4-argon-thinking-high',
        );
        expect(resolveThinkingSendModelName('gemini-4-argon', 'gemini-4-argon-thinking-low', 'high')).toBe(
            'gemini-4-argon-thinking-high',
        );
        expect(resolveThinkingSendModelName('openrouter:google/gemini-4-argon', 'google/gemini-4-argon', 'high')).toBe(
            'google/gemini-4-argon',
        );
        expect(resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'none')).toBe(
            'gemini-3.8-flash',
        );
        expect(resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash-thinking-high', 'none')).toBe(
            'gemini-3.8-flash',
        );
        expect(resolveThinkingSendModelName('gemini-4-argon', 'gemini-4-argon-thinking-low', 'none')).toBe(
            'gemini-4-argon',
        );
        expect(resolveThinkingSendModelName('gemini-4-carbon', 'gemini-4-carbon', 'high')).toBe(
            'gemini-4-carbon',
        );
        expect(resolveThinkingSendModelName('gemini-4-carbon', 'gemini-4-carbon', 'none')).toBe(
            'gemini-4-carbon',
        );
    });

    it('rewrites body.model and does not write reasoning.effort', () => {
        const chat = applyReasoningEffortToChatCompletionsBody(
            { model: 'gemini-3.8-flash', messages: [] },
            'medium',
        );
        expect(chat.model).toBe('gemini-3.8-flash-thinking-medium');
        expect(chat.reasoning_effort).toBeUndefined();
        const argon = applyReasoningEffortToChatCompletionsBody(
            { model: 'gemini-4-argon', messages: [] },
            'high',
        );
        expect(argon.model).toBe('gemini-4-argon-thinking-high');
        expect(argon.reasoning_effort).toBeUndefined();
        expect(getReasoningEffortOptionsForModel('gemini-4-argon').map((opt) => opt.value)).toEqual([
            'none',
            'low',
            'medium',
            'high',
        ]);
        expect(usesReasoningEffortApiField('gemini-4-argon')).toBe(false);
        const off = applyReasoningEffortToChatCompletionsBody(
            { model: 'gemini-3.8-flash-thinking-high', messages: [] },
            'none',
        );
        expect(off.model).toBe('gemini-3.8-flash');
        expect(off.reasoning_effort).toBeUndefined();

        const responses = applyReasoningEffortToResponsesBody({ model: 'gemini-3.7-flash' }, 'low');
        expect(responses.model).toBe('gemini-3.7-flash-thinking-low');
        expect(responses.reasoning).toBeUndefined();

        const viaResponses = buildResponsesBody({
            modelName: 'gemini-3.8-flash',
            input: [{ role: 'user', content: 'hi' }],
            reasoningEffort: 'high',
        });
        expect(viaResponses.model).toBe('gemini-3.8-flash-thinking-high');
        expect(viaResponses.reasoning).toBeUndefined();
    });

    it('clamps GPT-only max to high when resolving Gemini effort', () => {
        expect(resolveReasoningEffortForModel('gemini-3.8-flash', 'max')).toBe('high');
        expect(resolveReasoningEffortForModel('gemini-3.7-flash', 'xhigh')).toBe('high');
        expect(resolveReasoningEffortForModel('gemini-3.8-flash', 'low')).toBe('low');
        expect(resolveReasoningEffortForModel('gemini-3.8-flash', 'none')).toBe('none');
    });

    it('maps official thinking budget by menu level instead of a fixed 128', () => {
        expect(resolveGeminiOfficialThinkingBudget('low')).toBe(2048);
        expect(resolveGeminiOfficialThinkingBudget('medium')).toBe(8192);
        expect(resolveGeminiOfficialThinkingBudget('high')).toBe(16384);
        expect(buildGeminiOfficialThinkingConfig('gemini-3.8-flash-thinking-low', 'low')).toEqual({
            thinkingBudget: 2048,
            includeThoughts: false,
        });
        expect(buildGeminiOfficialThinkingConfig('gemini-3.8-flash-thinking-low', 'low')).not.toHaveProperty(
            'thinkingLevel',
        );
        expect(buildGeminiOfficialThinkingConfig('gemini-3.8-flash', 'medium')?.thinkingBudget).toBe(8192);
        expect(buildGeminiOfficialThinkingConfig('gemini-3.8-flash', 'none')).toBeUndefined();
        expect(resolveChatMaxTokensForModel('gemini-3.8-flash', 'gemini-3.8-flash', 'none', 16000)).toBe(16000);
        expect(buildGeminiOfficialThinkingConfig('gpt-5.6-sol', 'high')).toBeUndefined();
        expect(resolveChatMaxTokensForModel('gemini-3.8-flash', 'gemini-3.8-flash-thinking-high', 'high', 16000)).toBe(
            32384,
        );
        expect(resolveChatMaxTokensForModel('gpt-5.6-sol', 'gpt-5.6-sol', 'high', 16000)).toBe(16000);
    });
});

describe('Claude thinking toggle send model', () => {
    it('supports Claude 4.8 and Fable 5.1, not other Claude chat models', () => {
        expect(supportsReasoningEffortForModel('claude-opus-4-8')).toBe(true);
        expect(supportsReasoningEffortForModel('claude-opus-5-5')).toBe(true);
        expect(supportsReasoningEffortForModel('claude-fable-5-1')).toBe(true);
        expect(supportsReasoningEffortForModel('claude-sonnet-5-5')).toBe(true);
        expect(supportsReasoningEffortForModel('claude-haiku-5-5')).toBe(true);
        expect(usesClaudeThinkingSendModel('claude-opus-4-8-thinking')).toBe(true);
        expect(usesClaudeThinkingSendModel(undefined, 'claude-fable-5-1-thinking')).toBe(true);
        expect(usesClaudeThinkingSendModel('claude-sonnet-5-5-thinking')).toBe(true);
        expect(usesClaudeThinkingSendModel('claude-haiku-5-5-thinking')).toBe(true);
        expect(usesThinkingSendModel('claude-opus-4-8')).toBe(true);
        expect(usesClaudeThinkingSendModel('claude-fable-5')).toBe(false);
        expect(usesClaudeThinkingSendModel('claude-opus-4-7')).toBe(false);
        expect(usesClaudeThinkingSendModel('claude-opus-5')).toBe(false);
        expect(usesReasoningEffortApiField('claude-opus-4-8')).toBe(false);
        expect(usesGeminiThinkingSendModel('claude-opus-4-8')).toBe(false);
    });

    it('exposes 关闭 / 思考 for Claude', () => {
        expect(getReasoningEffortOptionsForModel('claude-opus-4-8').map((opt) => opt.value)).toEqual([
            'low',
            'high',
        ]);
        expect(CLAUDE_THINKING_TOGGLE_OPTIONS.map((opt) => opt.label)).toEqual(['关闭', '思考']);
        expect(getReasoningEffortOptionsForModel('claude-fable-5-1')).toEqual(CLAUDE_THINKING_TOGGLE_OPTIONS);
        expect(getReasoningEffortOptionsForModel('claude-sonnet-5-5')).toEqual(CLAUDE_THINKING_TOGGLE_OPTIONS);
        expect(getReasoningEffortOptionsForModel('claude-haiku-5-5')).toEqual(CLAUDE_THINKING_TOGGLE_OPTIONS);
    });

    it('rewrites send model by thinking on/off', () => {
        expect(resolveThinkingSendModelName('claude-opus-4-8', 'claude-opus-4-8', 'low')).toBe(
            'claude-opus-4-8',
        );
        expect(resolveThinkingSendModelName('claude-opus-4-8', 'claude-opus-4-8', 'high')).toBe(
            'claude-opus-4-8-thinking',
        );
        expect(resolveThinkingSendModelName('claude-fable-5-1', 'claude-fable-5-1', 'low')).toBe(
            'claude-fable-5-1',
        );
        expect(resolveThinkingSendModelName('claude-fable-5-1', 'claude-fable-5-1', 'high')).toBe(
            'claude-fable-5-1-thinking',
        );
        expect(resolveThinkingSendModelName('claude-sonnet-5-5', 'claude-sonnet-5-5', 'low')).toBe(
            'claude-sonnet-5-5',
        );
        expect(resolveThinkingSendModelName('claude-sonnet-5-5', 'claude-sonnet-5-5', 'high')).toBe(
            'claude-sonnet-5-5-thinking',
        );
        expect(resolveThinkingSendModelName('claude-haiku-5-5', 'claude-haiku-5-5', 'low')).toBe(
            'claude-haiku-5-5',
        );
        expect(resolveThinkingSendModelName('claude-haiku-5-5', 'claude-haiku-5-5', 'high')).toBe(
            'claude-haiku-5-5-thinking',
        );
        expect(resolveThinkingSendModelName('claude-opus-5-5', 'claude-opus-5-5', 'low')).toBe(
            'claude-opus-5-5',
        );
        expect(resolveThinkingSendModelName('claude-opus-5-5', 'claude-opus-5-5', 'high')).toBe(
            'claude-opus-5-5',
        );
        expect(
            resolveThinkingSendModelName('claude-opus-4-8', 'claude-opus-4-8-thinking', 'low'),
        ).toBe('claude-opus-4-8');
        expect(resolveThinkingSendModelName('claude-opus-4-8', 'claude-opus-4-8', 'max')).toBe(
            'claude-opus-4-8-thinking',
        );
        expect(resolveThinkingSendModelName('claude-fable-5', 'claude-fable-5', 'high')).toBe(
            'claude-fable-5',
        );
    });

    it('rewrites body.model and does not write reasoning.effort', () => {
        const off = applyReasoningEffortToChatCompletionsBody(
            { model: 'claude-opus-4-8', messages: [] },
            'low',
        );
        expect(off.model).toBe('claude-opus-4-8');
        expect(off.reasoning_effort).toBeUndefined();

        const on = applyReasoningEffortToResponsesBody({ model: 'claude-fable-5-1' }, 'high');
        expect(on.model).toBe('claude-fable-5-1-thinking');
        expect(on.reasoning).toBeUndefined();

        const sonnet = applyReasoningEffortToChatCompletionsBody(
            { model: 'claude-sonnet-5-5', messages: [] },
            'high',
        );
        expect(sonnet.model).toBe('claude-sonnet-5-5-thinking');
        expect(sonnet.reasoning_effort).toBeUndefined();
        const haiku = applyReasoningEffortToChatCompletionsBody(
            { model: 'claude-haiku-5-5', messages: [] },
            'high',
        );
        expect(haiku.model).toBe('claude-haiku-5-5-thinking');
        expect(haiku.reasoning_effort).toBeUndefined();
    });

    it('clamps non-low Claude effort to thinking on', () => {
        expect(resolveReasoningEffortForModel('claude-opus-4-8', 'low')).toBe('low');
        expect(resolveReasoningEffortForModel('claude-fable-5-1', 'medium')).toBe('high');
        expect(resolveReasoningEffortForModel('claude-opus-4-8', 'max')).toBe('high');
        expect(resolveReasoningEffortForModel('claude-opus-5-5', 'low')).toBe('low');
        expect(resolveMergedChatModelSelection('claude-opus-5-5-thinking')).toEqual({
            id: 'claude-opus-5-5',
            effort: 'high',
        });
        expect(resolveMergedChatModelSelection('claude-sonnet-5-5-thinking')).toEqual({
            id: 'claude-sonnet-5-5',
            effort: 'high',
        });
        expect(resolveMergedChatModelSelection('claude-sonnet-5-6-thinking')).toEqual({
            id: 'claude-sonnet-5-6',
            effort: 'high',
        });
        expect(resolveThinkingSendModelName('claude-sonnet-5-6', 'claude-sonnet-5-6', 'low')).toBe('claude-sonnet-5-6');
        expect(resolveThinkingSendModelName('claude-sonnet-5-6', 'claude-sonnet-5-6', 'high')).toBe('claude-sonnet-5-6-thinking');
        expect(resolveMergedChatModelSelection('claude-haiku-5-5-thinking')).toEqual({
            id: 'claude-haiku-5-5',
            effort: 'high',
        });
    });
});

describe('Opus 5.5 / 5.6 adaptive thinking', () => {
    it.each(['low', 'medium', 'high', 'xhigh', 'max'] as const)('uses Comfly adaptive controls at %s instead of its legacy reasoning conversion', effort => {
        const body = applyReasoningEffortToChatCompletionsBody({
            model: 'claude-opus-5-5-thinking', max_tokens: 32000, stream: true,
            reasoning_effort: 'high', reasoning: { effort: 'high' },
            thinking: { type: 'enabled', budget_tokens: 16000 },
        }, effort, { baseUrl: 'https://ai.comfly.org/v1/chat/completions' });
        expect(body).toEqual({ model: 'claude-opus-5-5', max_tokens: 32000, stream: true,
            thinking: { type: 'adaptive' }, output_config: { effort }, cache_control: { type: 'ephemeral' } });
    });
    it('supports Comfly adaptive thinking for claude-opus-5-6', () => {
        expect(getReasoningEffortOptionsForModel('claude-opus-5-6').map(option => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
        expect(usesThinkingSendModel('claude-opus-5-6')).toBe(false);
        expect(usesReasoningEffortApiField('claude-opus-5-6')).toBe(true);
        const body = applyReasoningEffortToChatCompletionsBody(
            { model: 'claude-opus-5-6', max_tokens: 32000, stream: true, temperature: 0.7 },
            'high',
            { baseUrl: 'https://ai.comfly.org/v1/chat/completions' },
        );
        expect(body).toEqual({
            model: 'claude-opus-5-6',
            max_tokens: 32000,
            stream: true,
            thinking: { type: 'adaptive' },
            output_config: { effort: 'high' },
            cache_control: { type: 'ephemeral' },
        });
        expect(resolveChatMaxTokensForModel(undefined, 'claude-opus-5-6', 'max')).toBe(64000);
    });
    it('offers effort levels instead of a nonfunctional off switch and migrates old values', () => {
        expect(getReasoningEffortOptionsForModel('claude-opus-5-5').map(option => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
        expect(getReasoningEffortOptionsForModel('claude-opus-5-5').some(option => option.label === '关闭')).toBe(false);
        expect(usesThinkingSendModel('claude-opus-5-5')).toBe(false);
        expect(usesReasoningEffortApiField('claude-opus-5-5')).toBe(true);
        expect(resolveReasoningEffortForModel('claude-opus-5-5', 'none')).toBe('low');
        expect(resolveReasoningEffortForModel('claude-opus-5-5', 'max')).toBe('max');
        expect(resolveThinkingSendModelName(undefined, 'anthropic/claude-opus-5-5-thinking', 'low')).toBe('anthropic/claude-opus-5-5');
    });
    it('sends effort and reserves output without unsupported sampling or forced tools', () => {
        const chat = applyReasoningEffortToChatCompletionsBody({ model: 'claude-opus-5-5', temperature: 0.7, top_p: 0.9, tool_choice: 'required' }, 'low');
        expect(chat).toEqual({ model: 'claude-opus-5-5', reasoning_effort: 'low', tool_choice: 'auto', cache_control: { type: 'ephemeral' } });
        expect(applyReasoningEffortToResponsesBody({ model: 'claude-opus-5-5-thinking', temperature: 0.7 }, 'high')).toEqual({ model: 'claude-opus-5-5', reasoning: { effort: 'high' } });
        expect(resolveChatMaxTokensForModel(undefined, 'claude-opus-5-5', 'low')).toBe(32000);
        expect(resolveChatMaxTokensForModel(undefined, 'claude-opus-5-5', 'max')).toBe(64000);
        expect(resolveChatMaxTokensForModel(undefined, 'claude-opus-5-5', 'low', 80000)).toBe(80000);
    });
});

describe('Gemini 3.1 / 3.5 variant send model', () => {
    it('supports 3.1 / 3.5 chat models and not image or other Gemini chat', () => {
        expect(supportsReasoningEffortForModel('gemini-3.1-pro')).toBe(true);
        expect(supportsReasoningEffortForModel('gemini-3.5-flash')).toBe(true);
        expect(usesGeminiVariantSendModel('gemini-3.1-pro', 'gemini-3.1-pro-preview')).toBe(true);
        expect(usesGeminiVariantSendModel(undefined, 'google/gemini-3.1-pro-preview')).toBe(true);
        expect(usesGeminiVariantSendModel(undefined, 'gemini-3.5-flash-lite')).toBe(true);
        expect(usesGeminiVariantSendModel('gemini-3.1-flash-lite-image')).toBe(false);
        expect(usesGeminiVariantSendModel('gemini-3.6-flash')).toBe(false);
        expect(usesReasoningEffortApiField('gemini-3.1-pro')).toBe(false);
        expect(usesGeminiThinkingSendModel('gemini-3.1-pro')).toBe(false);
    });

    it('exposes Pro/Lite and Flash/Lite menus', () => {
        expect(getReasoningEffortOptionsForModel('gemini-3.1-pro').map((opt) => opt.label)).toEqual([
            'Pro',
            'Lite',
        ]);
        expect(getReasoningEffortOptionsForModel('gemini-3.5-flash').map((opt) => opt.label)).toEqual([
            'Flash',
            'Lite',
        ]);
        expect(GEMINI_31_VARIANT_OPTIONS).toHaveLength(2);
        expect(GEMINI_35_VARIANT_OPTIONS).toHaveLength(2);
    });

    it('rewrites send model by variant and leaves mode unchanged', () => {
        expect(resolveThinkingSendModelName('gemini-3.1-pro', 'gemini-3.1-pro-preview', 'high')).toBe(
            'gemini-3.1-pro-preview',
        );
        expect(resolveThinkingSendModelName('gemini-3.1-pro', 'gemini-3.1-pro-preview', 'low')).toBe(
            'gemini-3.1-flash-lite-preview',
        );
        expect(
            resolveThinkingSendModelName('gemini-3.1-pro', 'gemini-3.1-flash-lite-preview', 'high'),
        ).toBe('gemini-3.1-pro-preview');
        expect(resolveThinkingSendModelName('gemini-3.5-flash', 'gemini-3.5-flash', 'high')).toBe(
            'gemini-3.5-flash',
        );
        expect(resolveThinkingSendModelName('gemini-3.5-flash', 'gemini-3.5-flash', 'low')).toBe(
            'gemini-3.5-flash-lite',
        );
        expect(resolveThinkingSendModelName(undefined, 'google/gemini-3.1-pro-preview', 'low')).toBe(
            'google/gemini-3.1-flash-lite',
        );
        expect(resolveThinkingSendModelName(undefined, 'google/gemini-3.1-flash-lite', 'high')).toBe(
            'google/gemini-3.1-pro-preview',
        );
        expect(resolveThinkingSendModelName('gemini-3.1-pro', 'gemini-3.1-pro-preview', 'max')).toBe(
            'gemini-3.1-pro-preview',
        );
    });

    it('rewrites body.model and does not write reasoning.effort', () => {
        const lite = applyReasoningEffortToChatCompletionsBody(
            { model: 'gemini-3.1-pro-preview', messages: [] },
            'low',
        );
        expect(lite.model).toBe('gemini-3.1-flash-lite-preview');
        expect(lite.reasoning_effort).toBeUndefined();

        const flash = applyReasoningEffortToResponsesBody({ model: 'gemini-3.5-flash' }, 'low');
        expect(flash.model).toBe('gemini-3.5-flash-lite');
        expect(flash.reasoning).toBeUndefined();

        const pro = applyReasoningEffortToResponsesBody({ model: 'gemini-3.1-pro-preview' }, 'high');
        expect(pro.model).toBe('gemini-3.1-pro-preview');
        expect(pro.reasoning).toBeUndefined();
    });

    it('maps hidden lite ids back to the merged list item', () => {
        expect(resolveMergedChatModelSelection('gemini-3.1-flash-lite-preview')).toEqual({
            id: 'gemini-3.1-pro',
            effort: 'low',
        });
        expect(resolveMergedChatModelSelection('gemini-3.5-flash-lite')).toEqual({
            id: 'gemini-3.5-flash',
            effort: 'low',
        });
        expect(resolveMergedChatModelSelection('gemini-3.1-pro')).toEqual({ id: 'gemini-3.1-pro' });
    });

    it('clamps non-low variant effort to Pro / Flash', () => {
        expect(resolveReasoningEffortForModel('gemini-3.1-pro', 'low')).toBe('low');
        expect(resolveReasoningEffortForModel('gemini-3.5-flash', 'medium')).toBe('high');
        expect(resolveReasoningEffortForModel('gemini-3.1-pro', 'max')).toBe('high');
    });
});

describe('DeepSeek official thinking', () => {
    it('only official ids get thinking mode; third-party stays unchanged', () => {
        expect(usesDeepSeekOfficialThinking('deepseek-v4-flash-official', 'deepseek-flash')).toBe(true);
        expect(usesDeepSeekOfficialThinking('deepseek-v4-flash', 'deepseek-v4-flash')).toBe(false);
        expect(supportsReasoningEffortForModel('deepseek-v4-pro')).toBe(false);
        expect(supportsReasoningEffortForModel('deepseek-v4-pro-official', 'deepseek-v4-pro')).toBe(true);
        expect(getReasoningEffortOptionsForModel('deepseek-v4-flash-official')).toEqual(DEEPSEEK_REASONING_EFFORT_OPTIONS);
        const official = applyReasoningEffortToChatCompletionsBody(
            { model: 'deepseek-flash', messages: [] },
            'high',
        );
        expect(official.thinking).toEqual({ type: 'enabled' });
        expect(official.reasoning_effort).toBe('high');
        const off = applyReasoningEffortToChatCompletionsBody(
            { model: 'deepseek-flash', messages: [], reasoning_effort: 'high' },
            'none',
        );
        expect(off.thinking).toEqual({ type: 'disabled' });
        expect(off.reasoning_effort).toBeUndefined();
        const thirdParty = applyReasoningEffortToChatCompletionsBody(
            { model: 'deepseek-v4-flash', messages: [] },
            'high',
        );
        expect(thirdParty.thinking).toBeUndefined();
        expect(thirdParty.model).toBe('deepseek-v4-flash');
    });

    it('maps official Responses to reasoning.effort', () => {
        const body = applyReasoningEffortToResponsesBody(
            { model: 'deepseek-v4-pro' },
            'max',
            { modelId: 'deepseek-v4-pro-official' },
        );
        expect(body.model).toBe('deepseek-v4-pro');
        expect(body.reasoning).toEqual({ effort: 'max' });
        expect(body.thinking).toBeUndefined();
        expect(applyReasoningEffortToResponsesBody(
            { model: 'deepseek-flash' },
            'none',
            { modelId: 'deepseek-v4-flash-official' },
        ).reasoning).toEqual({ effort: 'none' });
    });
});

describe('MiMo official thinking', () => {
    it('exposes 关闭 / 思考 / 联网思考 and writes thinking.type', () => {
        expect(usesMimoOfficialThinking('mimo-v2.6-pro-official', 'mimo-v2.6-pro')).toBe(true);
        expect(usesMimoOfficialThinking('mimo-v2.6-flash-official', 'mimo-v2.6-flash')).toBe(true);
        expect(supportsReasoningEffortForModel('mimo-v2.6-pro-official', 'mimo-v2.6-pro')).toBe(true);
        expect(getReasoningEffortOptionsForModel('mimo-v2.6-pro-official')).toEqual(MIMO_THINKING_TOGGLE_OPTIONS);
        expect(resolveReasoningEffortForModel('mimo-v2.6-flash-official', undefined, 'mimo-v2.6-flash')).toBe('none');
        expect(resolveReasoningEffortForModel('mimo-v2.6-flash-official', 'none', 'mimo-v2.6-flash')).toBe('none');
        expect(resolveReasoningEffortForModel('mimo-v2.6-flash-official', 'low', 'mimo-v2.6-flash')).toBe('none');
        expect(resolveReasoningEffortForModel('mimo-v2.6-pro-official', 'medium', 'mimo-v2.6-pro')).toBe('high');
        expect(resolveReasoningEffortForModel('mimo-v2.6-pro-official', 'xhigh', 'mimo-v2.6-pro')).toBe('xhigh');
        expect(usesReasoningEffortApiField('mimo-v2.6-pro-official', 'mimo-v2.6-pro')).toBe(false);

        const on = applyReasoningEffortToChatCompletionsBody(
            {
                model: 'mimo-v2.6-pro',
                messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
                stream: true,
            },
            'high',
            { modelId: 'mimo-v2.6-pro-official', baseUrl: 'https://api.xiaomimimo.com/v1' },
        );
        expect(on.thinking).toEqual({ type: 'enabled' });
        expect(on.messages).toEqual([{ role: 'user', content: 'hi' }]);
        expect(on.reasoning_effort).toBeUndefined();

        const off = applyReasoningEffortToChatCompletionsBody(
            { model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: 'hi' }] },
            'none',
            { modelId: 'mimo-v2.6-flash-official' },
        );
        expect(off.thinking).toEqual({ type: 'disabled' });
        expect(off.tools).toBeUndefined();

        const web = applyReasoningEffortToChatCompletionsBody(
            { model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: '今天新闻' }] },
            'xhigh',
            { modelId: 'mimo-v2.6-flash-official', baseUrl: 'https://api.xiaomimimo.com/v1' },
        );
        expect(web.thinking).toEqual({ type: 'enabled' });
        expect(web.tools).toEqual([{ type: 'web_search', max_keyword: 3, force_search: true }]);
    });

    it('drops none effort and falls back to thinking-medium for gemini-3.8-flash on Soon', () => {
        expect(
            getReasoningEffortOptionsForModel('gemini-3.8-flash', 'gemini-3.8-flash', 'https://soonstudio.ai').map(o => o.value),
        ).toEqual(['low', 'medium', 'high']);
        expect(
            getReasoningEffortOptionsForModel('gemini-3.8-flash', 'gemini-3.8-flash', 'https://ai.comfly.org').map(o => o.value),
        ).toEqual(['none', 'low', 'medium', 'high']);
        expect(
            normalizeReasoningEffortForModel('gemini-3.8-flash', 'none', 'gemini-3.8-flash', 'https://api.soonstudio.ai'),
        ).toBe('medium');
        expect(
            resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'none', 'https://api.soonstudio.ai'),
        ).toBe('gemini-3.8-flash-thinking-medium');
        expect(
            resolveThinkingSendModelName('gemini-3.8-flash', 'gemini-3.8-flash', 'none', 'https://ai.comfly.org'),
        ).toBe('gemini-3.8-flash');
    });
});
