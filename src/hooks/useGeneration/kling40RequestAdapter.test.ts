import { afterEach, expect, it, vi } from 'vitest';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import {
    buildKling40Payload,
    clampKling40Duration,
    kling40PollUrl,
    kling40RequestHeaders,
    kling40SubmitUrl,
    planKling40Request,
    resolveKling40Ratio,
    resolveKling40Resolution,
} from './kling40RequestAdapter';

afterEach(() => { vi.unstubAllGlobals(); });

function installStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
        clear: () => { data.clear(); },
    });
}

it('plans Kling 4.0 on Soon /v1/videos and ignores older Kling models', () => {
    installStorage();
    const plan = planKling40Request({
        currentModel: 'kling-4.0',
        apiKey: 'sk-soon_test',
        duration: '5s',
        resolution: '720p',
        ratio: '16:9',
    });
    expect(plan?.endpoint).toBe('https://api.soonstudio.ai/v1/videos');
    expect(plan?.duration).toBe(5);
    expect(plan?.resolution).toBe('720p');
    expect(plan?.ratio).toBe('16:9');
    expect(plan?.headers).toMatchObject({
        Authorization: 'Bearer sk-soon_test',
        'x-studio-channel-group': 'default',
        'x-studio-request-model': 'kling-4.0',
    });
    expect(planKling40Request({ currentModel: 'kling-v3', apiKey: 'sk-soon_test' })).toBeNull();
    expect(kling40SubmitUrl()).toBe('https://api.soonstudio.ai/v1/videos');
    expect(kling40PollUrl('task_1', plan?.endpoint)).toBe('https://api.soonstudio.ai/v1/videos/task_1');
});

it('keeps the saved Soon API line and sends reference media only when present', () => {
    installStorage({
        qiaodoumayi_endpoint_connections_v1: JSON.stringify({
            comfly: { baseUrl: 'https://ai.comfly.org', globalApiKey: 'sk-comfly-should-not-win', modelKeys: {} },
            soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai/v1', globalApiKey: 'sk-soon_hk', modelKeys: {} },
        }),
    });
    const plan = planKling40Request({
        currentModel: 'kling-4.0',
        apiKey: 'sk-comfly-should-not-win',
        duration: '3s',
        resolution: '1080P',
        ratio: 'Auto',
    });
    expect(plan?.endpoint).toBe('https://api-hk.soonstudio.ai/v1/videos');
    expect(plan?.apiKey).toBe('sk-soon_hk');
    expect(plan?.duration).toBe(4);
    expect(plan?.resolution).toBe('1080p');
    expect(plan?.ratio).toBe('16:9');

    expect(buildKling40Payload({
        prompt: '  一个人转身  ',
        duration: 5,
        resolution: '720p',
        ratio: '9:16',
    })).toEqual({
        model: 'kling-4.0',
        prompt: '一个人转身',
        duration: 5,
        resolution: '720p',
        ratio: '9:16',
    });

    expect(buildKling40Payload({
        prompt: '',
        duration: 8,
        resolution: '720p',
        ratio: '1:1',
        referenceImages: ['https://cdn.example/a.png', ''],
        referenceVideos: ['https://cdn.example/b.mp4'],
        referenceAudios: [],
    })).toEqual({
        model: 'kling-4.0',
        prompt: '生成视频',
        duration: 8,
        resolution: '720p',
        ratio: '1:1',
        referenceImages: ['https://cdn.example/a.png'],
        referenceVideos: ['https://cdn.example/b.mp4'],
    });

    expect(clampKling40Duration('40s')).toBe(30);
    expect(resolveKling40Resolution('Auto')).toBe('720p');
    expect(resolveKling40Ratio('4:3')).toBe('16:9');
    expect(kling40RequestHeaders('sk-soon_hk')['x-studio-request-model']).toBe('kling-4.0');
});

it('shows 720p and 1080p in the video settings popover', () => {
    const params = resolveVideoToolbarParamOptions('kling-4.0', { ratio: '16:9', duration: '5s' });
    expect(params.showResolutionSection).toBe(true);
    expect(params.resolutionOptions).toEqual(['720p', '1080p']);
    expect(params.selectedResolution).toBe('720p');
});
