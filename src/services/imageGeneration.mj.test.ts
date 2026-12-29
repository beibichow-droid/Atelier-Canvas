import { afterEach, expect, it, vi } from 'vitest';
import { generateImage, pollMidjourneyTask } from './imageGeneration';

const config = {
    model: 'mj-v6', modelName: 'MJ V6', prompt: 'pine forest',
    baseUrl: 'https://api-hk.soonstudio.ai', apiKey: 'test-key',
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('submits and polls queued Soon legacy Midjourney images on the selected channel and speed', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json({ code: 22, result: 'task-1' }))
        .mockResolvedValueOnce(Response.json({ status: 'SUCCESS', imageUrl: 'https://example.org/grid.png' }));
    vi.stubGlobal('fetch', fetch);
    const result = await generateImage({ ...config, mjSettings: { version: '--v 7', mode: 'relax' } });
    expect(result.taskId).toBe('task-1');
    const root = config.baseUrl + '/mj-relax/mj';
    const headers = expect.objectContaining({
        Authorization: 'Bearer test-key', 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney',
    });
    expect(fetch).toHaveBeenCalledWith(root + '/submit/imagine', expect.objectContaining({
        method: 'POST', headers,
        body: JSON.stringify({ prompt: 'pine forest --v 7 --relax', base64Array: [], botType: 'MID_JOURNEY' }),
    }));
    const done = pollMidjourneyTask('task-1', config.baseUrl, config.apiKey, 'relax');
    await vi.advanceTimersByTimeAsync(5000);
    expect(await done).toMatchObject({ imageUrl: 'https://example.org/grid.png' });
    expect(fetch).toHaveBeenLastCalledWith(root + '/task/task-1/fetch', expect.objectContaining({ method: 'GET', headers }));
});

it('submits and polls Soon Midjourney-v9 images via /v1/images/generations and /v1/images/tasks/{id}', async () => {
    vi.useFakeTimers();
    const urls = [
        'https://example.org/v9-1.png',
        'https://example.org/v9-2.png',
        'https://example.org/v9-3.png',
        'https://example.org/v9-4.png',
    ];
    const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json({ task_id: 'v9-task-1', status: 'IN_PROGRESS' }))
        .mockResolvedValueOnce(Response.json({ status: 'SUCCESS', data: { url: urls[0], urls } }));
    vi.stubGlobal('fetch', fetch);
    const result = await generateImage({
        ...config,
        ratio: '16:9',
        mjSettings: { version: '--v 9', v9Quality: '2K', thinking: true, tile: 'y' },
    });
    expect(result.taskId).toBe('v9-task-1');
    const headers = expect.objectContaining({
        Authorization: 'Bearer test-key',
        'x-studio-channel-group': 'default',
        'x-studio-request-model': 'Midjourney-v9',
    });
    expect(fetch).toHaveBeenCalledWith(config.baseUrl + '/v1/images/generations', expect.objectContaining({
        method: 'POST',
        headers,
        body: JSON.stringify({
            model: 'Midjourney-v9',
            prompt: 'pine forest --thinking --tile y',
            aspect_ratio: '16:9',
            quality: '2K',
        }),
    }));
    const done = pollMidjourneyTask('v9-task-1', config.baseUrl, config.apiKey, 'fast', undefined, 120, { isSoonV9: true });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await done).toMatchObject({ imageUrl: urls[0], imageUrls: urls });
    expect(fetch).toHaveBeenLastCalledWith(config.baseUrl + '/v1/images/tasks/v9-task-1', expect.objectContaining({ method: 'GET', headers }));
});

it('surfaces a Soon V9 refusal without retrying a paid submission on an older version', async () => {
    const fetch = vi.fn(async () => Response.json({ status: 'FAILURE', fail_reason: 'MJ V9 refused' }));
    vi.stubGlobal('fetch', fetch);
    await expect(generateImage({ ...config, mjSettings: { version: '--v 9' } })).rejects.toThrow('MJ V9 refused');
    expect(fetch).toHaveBeenCalledOnce();
});

it('keeps legacy remote image prompts and explicit subjects together for T8Star', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ code: 1, result: 'task-2' }));
    vi.stubGlobal('fetch', fetch);
    await generateImage({
        ...config, baseUrl: 'https://ai.t8star.org',
        referenceImages: ['https://example.org/a.png'],
        mjSettings: { version: '--v 7', imageKeys: ['https://example.org/a.png'], oref: 'https://example.org/b.png' },
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe('https://ai.t8star.org/fast/mj/submit/imagine');
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('x-studio-request-model');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ prompt: 'https://example.org/a.png pine forest --v 7 --oref https://example.org/b.png', base64Array: [] });
});
