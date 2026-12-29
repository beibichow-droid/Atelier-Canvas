import { describe, expect, it, vi } from 'vitest';
import { importCustomMediaExample } from '../../config/customMediaImport';
import { validateCustomMediaProtocol } from '../../config/customMediaProtocol';
import { buildCustomMediaRequest } from './customMediaRequest';

const example = (types: string[]) => JSON.stringify({ model: 'wan3.0-video', input: {
    prompt: '示例提示词', media: types.map(type => ({ type, url: `https://example.com/${type}`, weight: 0.8 })),
}, parameters: { resolution: '720P', ratio: '16:9', duration: 5, audio: true, prompt_extend: true } });
const assets = { getBlob: async () => new Blob(), toDataUrl: async () => '',
    toRemoteUrl: async (url: string) => `https://actual.test/${url}` };
const request = (protocol: ReturnType<typeof importCustomMediaExample>['protocol'], refs: { refImages: string[]; refVideos?: string[]; refAudios?: string[] }) =>
    buildCustomMediaRequest({ protocol, baseUrl: 'https://gateway.test', modelName: 'wan3.0-video',
        prompt: '实际提示词', ratio: '9:16', resolution: '1080P', duration: '8s', ...refs }, assets);

describe('custom video media roles', () => {
    it.each([true, false])('sends local video frames inline only in local cache mode (%s)', async (localImagesAsDataUrl) => {
        const { protocol } = importCustomMediaExample(example(['first_frame', 'last_frame']));
        const refs = ['content_ref://first', 'http://asset.localhost/last.png'];
        const getBlob = vi.fn(async (url: string) => new Blob([url], { type: 'image/png' }));
        const toDataUrl = vi.fn(async (blob: Blob) => `data:image/png;base64,${btoa(await blob.text())}`);
        const toRemoteUrl = vi.fn(assets.toRemoteUrl);
        const built = await buildCustomMediaRequest({ protocol, baseUrl: 'https://gateway.test', modelName: 'custom-h3',
            prompt: 'actual', ratio: '16:9', resolution: '720P', refImages: refs, localImagesAsDataUrl },
            { getBlob, toDataUrl, toRemoteUrl });
        expect((built.payload as any).input.media.map((item: any) => item.url)).toEqual(refs.map(url =>
            localImagesAsDataUrl ? `data:image/png;base64,${btoa(url)}` : `https://actual.test/${url}`));
        expect(getBlob).toHaveBeenCalledTimes(localImagesAsDataUrl ? 2 : 0);
        expect(toRemoteUrl).toHaveBeenCalledTimes(localImagesAsDataUrl ? 0 : 2);
        expect(protocol.referenceMode).toBe('url');
    });
    it('keeps public references as URLs in local cache mode', async () => {
        const { protocol } = importCustomMediaExample(example(['reference_image', 'reference_video', 'reference_audio']));
        const getBlob = vi.fn(assets.getBlob);
        const toRemoteUrl = vi.fn(async (url: string) => url);
        const refs = ['https://oss.example/image.png', 'https://oss.example/video.mp4', 'https://oss.example/audio.mp3'];
        const built = await buildCustomMediaRequest({ protocol, baseUrl: 'https://gateway.test', modelName: 'custom-h3',
            prompt: 'actual', ratio: '16:9', resolution: '720P', refImages: [refs[0]], refVideos: [refs[1]], refAudios: [refs[2]], localImagesAsDataUrl: true },
            { ...assets, getBlob, toRemoteUrl });
        expect((built.payload as any).input.media.map((item: any) => item.url)).toEqual(refs);
        expect(getBlob).not.toHaveBeenCalled();
    });
    it.each([['first_frame'], ['first_frame', 'last_frame']])('imports and sends frame roles %j after saving', async (...types) => {
        const imported = importCustomMediaExample(example(types));
        const protocol = JSON.parse(JSON.stringify(imported.protocol));
        expect(validateCustomMediaProtocol(protocol)).toBeNull();
        const built = await request(protocol, { refImages: types.map((_, i) => `frame${i}`) });
        expect(built.payload).toEqual({ model: 'wan3.0-video', input: { prompt: '实际提示词',
            media: types.map((type, i) => ({ type, url: `https://actual.test/frame${i}`, weight: 0.8 })) },
            parameters: { resolution: '1080P', ratio: '9:16', duration: 8, audio: true, prompt_extend: true } });
        expect(JSON.stringify(built.payload)).not.toContain('example.com');
    });
    it('expands all image/video/audio references once and retains each role template', async () => {
        const { protocol } = importCustomMediaExample(example(['reference_image', 'reference_image', 'reference_video', 'reference_audio']));
        const built = await request(protocol, { refImages: ['a', 'b', 'c'], refVideos: ['v1', 'v2'], refAudios: ['sound'] });
        expect((built.payload as any).input.media).toEqual([
            ...['a', 'b', 'c'].map(url => ({ type: 'reference_image', url: `https://actual.test/${url}`, weight: 0.8 })),
            ...['v1', 'v2'].map(url => ({ type: 'reference_video', url: `https://actual.test/${url}`, weight: 0.8 })),
            { type: 'reference_audio', url: 'https://actual.test/sound', weight: 0.8 },
        ]);
        expect(importCustomMediaExample(JSON.stringify(protocol.body)).protocol.body).toEqual(protocol.body);
    });
    it('omits missing optional reference types without leaving placeholder or empty media objects', async () => {
        const { protocol } = importCustomMediaExample(example(['reference_image', 'reference_video']));
        expect((await request(protocol, { refImages: ['image'] })).payload).toMatchObject({ input: {
            media: [{ type: 'reference_image', url: 'https://actual.test/image', weight: 0.8 }],
        } });
        expect((await request(protocol, { refImages: [], refVideos: ['video'] })).payload).toMatchObject({ input: {
            media: [{ type: 'reference_video', url: 'https://actual.test/video', weight: 0.8 }],
        } });
    });
    it('requires distinct frame inputs rather than silently reusing the first image as the last', async () => {
        const first = importCustomMediaExample(example(['first_frame'])).protocol;
        const frames = importCustomMediaExample(example(['first_frame', 'last_frame'])).protocol;
        await expect(request(first, { refImages: [] })).rejects.toThrow('首帧');
        await expect(request(frames, { refImages: ['only-first'] })).rejects.toThrow('尾帧');
    });
    it('rejects unmapped video/audio instead of silently dropping connected media', async () => {
        const { protocol } = importCustomMediaExample(example(['reference_image']));
        await expect(request(protocol, { refImages: [], refVideos: ['video'] })).rejects.toThrow('参考视频');
        await expect(request(protocol, { refImages: [], refAudios: ['audio'] })).rejects.toThrow('参考音频');
    });
    it('retains configured async endpoints when replacing the request body with a media example', () => {
        const defaults = importCustomMediaExample('{"model":"old","prompt":"example"}').protocol;
        defaults.path = '/workspace/render';
        defaults.poll = { path: '/workspace/tasks/{id}', method: 'GET', taskIdPath: 'data.id', statusPath: 'data.state',
            successValues: ['READY'], failureValues: ['DENIED'], result: { path: '/workspace/results/{id}', method: 'GET' } };
        const { protocol } = importCustomMediaExample(example(['reference_image', 'reference_video']), defaults);
        expect(protocol.path).toBe(defaults.path);
        expect(protocol.poll).toEqual(defaults.poll);
        expect(validateCustomMediaProtocol(protocol)).toBeNull();
    });
    it('uploads video/audio with their media types even when images use data URLs', async () => {
        const { protocol } = importCustomMediaExample(example(['reference_image', 'reference_video', 'reference_audio']));
        protocol.referenceMode = 'dataUrl';
        const getBlob = vi.fn(assets.getBlob);
        const toRemoteUrl = vi.fn(assets.toRemoteUrl);
        const built = await buildCustomMediaRequest({ protocol, baseUrl: 'https://gateway.test', modelName: 'wan3.0-video',
            prompt: 'actual', ratio: '16:9', resolution: '720P', refImages: ['image'], refVideos: ['video'], refAudios: ['audio'] },
            { getBlob, toDataUrl: async () => 'data:image/png;base64,aA==', toRemoteUrl });
        expect(getBlob).toHaveBeenCalledTimes(1);
        expect(toRemoteUrl.mock.calls).toEqual([['video', 'video'], ['audio', 'audio']]);
        expect((built.payload as any).input.media[0].url).toBe('data:image/png;base64,aA==');
    });
});
