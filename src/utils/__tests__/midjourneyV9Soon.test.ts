import { describe, expect, it } from 'vitest';
import {
    SOON_MJ_V9_API_MODEL,
    buildSoonMjV9VariationRequest,
    measureSoonMjV9PlainTextLength,
    normalizeSoonMjV9Quality,
    resolveSoonMjV9Action,
    resolveSoonMjV9AspectRatio,
    resolveSoonMjV9Quality,
    sanitizeSoonMjV9PromptText,
    soonMjV9PollUrl,
    soonMjV9RequestHeaders,
    soonMjV9SubmitUrl,
    validateSoonMjV9PromptLength,
} from '../midjourneyV9Soon';
import { extractResultUrls, resolveMjResultImageUrls } from '../../hooks/useGeneration/helpers';

describe('Soon Midjourney-v9 helpers', () => {
    it('normalizes and resolves quality tiers with 1K default and hd fallback', () => {
        expect(normalizeSoonMjV9Quality('standard')).toBe('1K');
        expect(normalizeSoonMjV9Quality('1k')).toBe('1K');
        expect(normalizeSoonMjV9Quality('hd')).toBe('2K');
        expect(normalizeSoonMjV9Quality('2K')).toBe('2K');
        expect(normalizeSoonMjV9Quality('4k')).toBe('4K');
        expect(resolveSoonMjV9Quality({})).toBe('1K');
        expect(resolveSoonMjV9Quality({ mjV9Quality: '4K', mjV9Hd: true })).toBe('4K');
        expect(resolveSoonMjV9Quality({ resolution: '2K' })).toBe('2K');
        expect(resolveSoonMjV9Quality({ mjV9Hd: true })).toBe('2K');
        expect(resolveSoonMjV9Quality({}, { promptHadHd: true })).toBe('2K');
        expect(resolveSoonMjV9Action({ mjV9Action: 'blend' })).toBe('blend');
        expect(resolveSoonMjV9Action({})).toBe('generate');
    });

    it('maps generate and blend aspect ratios according to Soon Midjourney-v9 docs', () => {
        expect(resolveSoonMjV9AspectRatio('Auto', 'generate')).toEqual({ aspectRatio: '1:1' });
        expect(resolveSoonMjV9AspectRatio('16:9', 'generate')).toEqual({ aspectRatio: '16:9' });
        expect(resolveSoonMjV9AspectRatio('21:9', 'generate')).toEqual({ aspectRatio: '21:9' });
        expect(resolveSoonMjV9AspectRatio('7:4', 'generate')).toEqual({ aspectRatio: '1:1', extraArFlag: '--ar 7:4' });
        expect(resolveSoonMjV9AspectRatio('7:4', 'generate', true)).toEqual({ aspectRatio: '1:1' });
        expect(resolveSoonMjV9AspectRatio('3:2', 'blend')).toEqual({ aspectRatio: '3:2' });
        expect(resolveSoonMjV9AspectRatio('2:3', 'blend')).toEqual({ aspectRatio: '2:3' });
        expect(resolveSoonMjV9AspectRatio('16:9', 'blend')).toEqual({ aspectRatio: '1:1' });
    });

    it('strips forbidden Soon Midjourney-v9 flags while preserving allowed V9 flags', () => {
        const cleaned = sanitizeSoonMjV9PromptText(
            'marble product --v 9 --niji 7 --fast --relax --turbo --hd --sd --draft --q 2 --quality 2 --oref https://a.test/o.png --ow 50 --cref https://a.test/c.png --cw 10 --sv 4 --style raw --s 250 --c 10 --weird 100 --seed 42 --tile x --thinking',
        );
        expect(cleaned).toBe('marble product --raw --s 250 --c 10 --weird 100 --seed 42 --tile x --thinking');
    });

    it('validates 2048 full prompt and 1024 plain text length limits', () => {
        expect(validateSoonMjV9PromptLength('')).toContain('不能为空');
        const plain900 = 'a'.repeat(900);
        const withLongFlags = `${plain900} --sref https://cdn.example.org/${'x'.repeat(300)}.png --sw 200 --stylize 300 --raw --thinking`;
        expect(measureSoonMjV9PlainTextLength(withLongFlags)).toBe(900);
        expect(validateSoonMjV9PromptLength(withLongFlags)).toBeNull();

        const plain1025 = 'a'.repeat(1025);
        expect(validateSoonMjV9PromptLength(plain1025)).toContain('1024');

        const over2048 = `${'a'.repeat(500)} --sref https://cdn.example.org/${'x'.repeat(1600)}.png`;
        expect(validateSoonMjV9PromptLength(over2048)).toContain('2048');
    });

    it('builds region-matched submit/poll URLs, headers, and variation payload', () => {
        expect(soonMjV9SubmitUrl('https://soonstudio.ai')).toBe('https://api.soonstudio.ai/v1/images/generations');
        expect(soonMjV9SubmitUrl('https://api-hk.soonstudio.ai/v1')).toBe('https://api-hk.soonstudio.ai/v1/images/generations');
        expect(soonMjV9PollUrl('t/1', 'https://api-us.soonstudio.ai/v1/images/generations')).toBe(
            'https://api-us.soonstudio.ai/v1/images/tasks/t%2F1',
        );
        expect(soonMjV9RequestHeaders('sk-soon_1', 'vip')).toEqual({
            'x-studio-channel-group': 'vip',
            'x-studio-request-model': SOON_MJ_V9_API_MODEL,
        });

        expect(buildSoonMjV9VariationRequest({
            baseUrl: 'https://soonstudio.ai',
            apiKey: 'sk-soon_1',
            platformGroup: 'default',
            sourceTaskId: 'task-grid-1',
            index: 2,
        })).toEqual({
            endpoint: 'https://api.soonstudio.ai/v1/images/generations',
            headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney-v9' },
            payload: { model: 'Midjourney-v9', action: 'variation', source_task_id: 'task-grid-1', index: 2 },
        });
        expect(() => buildSoonMjV9VariationRequest({
            baseUrl: 'https://soonstudio.ai', apiKey: 'k', sourceTaskId: 't', index: 5,
        })).toThrow('1 到 4');
    });

    it('extracts all four data.urls images and single 4K data.url image from task poll payloads', () => {
        const four = [
            'https://cdn.soon.test/1.png',
            'https://cdn.soon.test/2.png',
            'https://cdn.soon.test/3.png',
            'https://cdn.soon.test/4.png',
        ];
        const gridPayload = { status: 'SUCCESS', data: { url: four[0], urls: four } };
        expect(resolveMjResultImageUrls(gridPayload)).toEqual(four);
        expect(extractResultUrls(gridPayload, false, true, { quiet: true })).toEqual(four);
        expect(extractResultUrls(gridPayload, false, false, { quiet: true })).toEqual(four);

        const fourKPayload = { status: 'SUCCESS', data: { url: 'https://cdn.soon.test/6k.png', urls: ['https://cdn.soon.test/6k.png'] } };
        expect(extractResultUrls(fourKPayload, false, true, { quiet: true })).toEqual(['https://cdn.soon.test/6k.png']);

        const urlOnlyPayload = { status: 'SUCCESS', data: { url: 'https://cdn.soon.test/6k-only.png' } };
        expect(extractResultUrls(urlOnlyPayload, false, true, { quiet: true })).toEqual(['https://cdn.soon.test/6k-only.png']);
    });
});
