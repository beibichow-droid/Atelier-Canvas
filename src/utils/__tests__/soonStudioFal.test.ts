import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFalPrefix, pollFalUntilImages } from '../falComflyApi';
import { fetchWithTauriProxy } from '../tauriProxy';

afterEach(() => vi.unstubAllGlobals());

describe('SoonStudio Fal queue URL', () => {
    it('posts Fal models to the Soon API origin and retains a selected regional gateway', () => {
        expect(getFalPrefix('https://soonstudio.ai')).toBe('https://api.soonstudio.ai/fal');
        expect(getFalPrefix('https://soonstudio.ai/v1/chat/completions')).toBe('https://api.soonstudio.ai/fal');
        expect(getFalPrefix('https://api.soonstudio.ai/v1')).toBe('https://api.soonstudio.ai/fal');
        expect(getFalPrefix('https://api-hk.soonstudio.ai/v1')).toBe('https://api-hk.soonstudio.ai/fal');
        expect(getFalPrefix('https://api-us.soonstudio.ai/fal')).toBe('https://api-us.soonstudio.ai/fal');
    });

    it('keeps other gateways on their own /fal prefix', () => {
        expect(getFalPrefix('https://ai.comfly.org')).toBe('https://ai.comfly.org/fal');
        expect(getFalPrefix('https://ai.comfly.org/fal')).toBe('https://ai.comfly.org/fal');
        expect(getFalPrefix('https://ai.comfly.org/v1')).toBe('https://ai.comfly.org/v1/fal');
    });

    it.each([true, false])('retrieves a finished image over HTTPS (saved queue URLs: %s)', async savedUrls => {
        const falPrefix = getFalPrefix('https://soonstudio.ai');
        const modelPath = 'openai/gpt-image-2.6/flare/text-to-image';
        const result = `${falPrefix}/${modelPath}/requests/job`;
        const httpResult = result.replace('https:', 'http:');
        const image = 'https://cdn.invalid/generated.png';
        const send = vi.fn(async (url: string) => {
            if (url === result + '/status') return Response.json({ status: 'COMPLETED', response_url: httpResult });
            if (url === result) return Response.json({ images: [{ url: image }] });
            throw new Error('Unexpected Fal request ' + url);
        });
        vi.stubGlobal('fetch', send);
        await expect(pollFalUntilImages({ falPrefix, apiKey: 'fixture', modelPath, timeoutMs: 600,
            submitData: { request_id: 'job', ...(savedUrls && { status_url: httpResult + '/status', response_url: httpResult }) },
        })).resolves.toEqual([image]);
        expect(send.mock.calls.map(([url]) => url)).toEqual([result + '/status', result]);
    });

    it('surfaces a rejected status request even when the response is plain text', async () => {
        const send = vi.fn(async () => new Response('Bad request', { status: 400 }));
        vi.stubGlobal('fetch', send);
        await expect(pollFalUntilImages({
            falPrefix: getFalPrefix('https://soonstudio.ai'), apiKey: 'fixture', modelPath: 'openai/model',
            submitData: { request_id: 'job' }, timeoutMs: 600,
        })).rejects.toThrow(/400/);
        expect(send).toHaveBeenCalledTimes(1);
    });

    it.each([undefined, 'fal', 'media'])('preserves the Key and optional group %s throughout a queue request', async group => {
        const send = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
        vi.stubGlobal('fetch', send);
        const endpoint = 'https://api.soonstudio.ai/fal/fal-ai/flux/schnell';
        const headers = new Headers({ Authorization: 'Bearer sk-soon_fixture' });
        if (group) headers.set('x-studio-channel-group', group);
        for (const [method, path] of [['POST', ''], ['GET', '/requests/id/status'], ['GET', '/requests/id'], ['PUT', '/requests/id/cancel']]) {
            await fetchWithTauriProxy(endpoint + path, { method, headers });
            const sent = new Headers(send.mock.lastCall?.[1].headers);
            expect(sent.get('authorization')).toBe('Bearer sk-soon_fixture');
            expect(sent.get('x-studio-channel-group')).toBe(group ?? null);
        }
    });
});
