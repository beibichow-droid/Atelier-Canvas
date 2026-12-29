import { describe, expect, it } from 'vitest';
import { openAiMessagesToGeminiOfficialBody } from '../geminiChatApi';

describe('openAiMessagesToGeminiOfficialBody thinking budget', () => {
    it('does not freeze thinking models at 128 tokens', async () => {
        const body = await openAiMessagesToGeminiOfficialBody(
            [{ role: 'user', content: '写一份分镜' }],
            'gemini-3.8-flash-thinking-medium',
            { reasoningEffort: 'medium', maxOutputTokens: 16000 },
        );
        const config = body.generationConfig as {
            maxOutputTokens: number;
            thinkingConfig: { thinkingBudget: number; thinkingLevel?: string };
        };
        expect(config.thinkingConfig.thinkingBudget).toBe(8192);
        expect(config.thinkingConfig.thinkingLevel).toBeUndefined();
        expect(config.maxOutputTokens).toBeGreaterThan(config.thinkingConfig.thinkingBudget);
        expect(config.maxOutputTokens).toBeGreaterThanOrEqual(24192);
    });

    it('leaves non-thinking models without thinkingConfig', async () => {
        const body = await openAiMessagesToGeminiOfficialBody(
            [{ role: 'user', content: 'hi' }],
            'gemini-3.1-pro-preview',
            { maxOutputTokens: 16000 },
        );
        const config = body.generationConfig as { thinkingConfig?: unknown; maxOutputTokens: number };
        expect(config.thinkingConfig).toBeUndefined();
        expect(config.maxOutputTokens).toBe(16000);
    });
});
