import { describe, expect, it } from 'vitest';
import { validateCustomMediaProtocol } from './customMediaProtocol';
import { RUNNINGHUB_MODELS, createRunningHubConfigs, routeRunningHubRequest } from './runningHubModels';
import { buildCustomMediaRequest } from '../hooks/useGeneration/customMediaRequest';

const byTitle = (title: string) => RUNNINGHUB_MODELS.find(model => model.endpoints.some(endpoint => endpoint.title === title))!;
const assets = { getBlob: async () => new Blob(['x'], { type: 'image/png' }), toDataUrl: async () => 'data:image/png;base64,eA==',
    toRemoteUrl: async (url: string) => `https://rh.test/${url}` };
const base = { ratio: '16:9', resolution: '2K', images: 0, videos: 0, audios: 0 };

describe('RunningHub 标准模型 API', () => {
    it('每个模型都生成有效的接口配置，id 不含其它渠道的模型名', () => {
        const configs = createRunningHubConfigs();
        expect(configs.length).toBe(RUNNINGHUB_MODELS.length);
        expect(new Set(configs.map(config => config.id)).size).toBe(configs.length);
        for (const config of configs) {
            expect(config.id).toMatch(/^rh:\d+$/);
            expect(validateCustomMediaProtocol(config.customProtocol!)).toBeNull();
        }
        for (const model of RUNNINGHUB_MODELS) for (const endpoint of model.endpoints) {
            const body = JSON.stringify(endpoint.body);
            const input = { ...base,
                images: endpoint.mode === 't2i' || endpoint.mode === 't2v' || !/"\$(images|firstImage)"/.test(body) ? 0 : 2,
                videos: /"\$(videos|firstVideo)"/.test(body) ? 1 : 0, audios: /"\$(audios|firstAudio)"/.test(body) ? 1 : 0 };
            let error = '';
            try { expect(validateCustomMediaProtocol(routeRunningHubRequest(model.id, input).protocol)).toBeNull(); }
            catch (e) { error = `${endpoint.title} ${JSON.stringify(input)}: ${String(e)}`; }
            expect(error).toBe('');
        }
    });

    it('低价渠道版与官方稳定版分为两个模型', () => {
        const low = byTitle('nano-banana-pro/text-to-image-channel-low-price');
        const official = byTitle('nano-banana-pro/text-to-image-official-stable');
        expect(low.id).not.toBe(official.id);
        expect([low.variant, official.variant]).toEqual(['低价版', '官方版']);
    });

    it('图片模型：无参考图走文生图，有参考图走编辑，分辨率按端点大小写发送', () => {
        const model = byTitle('nano-banana-pro/edit-official-stable');
        const t2i = routeRunningHubRequest(model.id, base);
        expect(t2i.endpoint.path).toBe('/openapi/v2/rhart-image-n-pro-official/text-to-image');
        expect(t2i.protocol.body).toMatchObject({ prompt: '$prompt', resolution: '2k', aspectRatio: '16:9' });
        const edit = routeRunningHubRequest(model.id, { ...base, images: 1 });
        expect(edit.endpoint.path).toBe('/openapi/v2/rhart-image-n-pro-official/edit');
        expect(edit.protocol.body.imageUrls).toBe('$images');
    });

    it('视频模型：首尾帧 / 参考 / 不支持的时长回落默认值', () => {
        const kling = byTitle('kling-video-o1/start-to-end');
        expect(routeRunningHubRequest(kling.id, { ...base, images: 2, mode: 'frames' }).endpoint.mode).toBe('frames');
        expect(() => routeRunningHubRequest(kling.id, { ...base, images: 1, mode: 'frames' })).toThrow('首尾帧');
        const seedance = byTitle('seedance-2.0/multimodal-video');
        expect(routeRunningHubRequest(seedance.id, { ...base, images: 1, mode: 'reference' }).endpoint.mode).toBe('ref');
        expect(routeRunningHubRequest(seedance.id, { ...base, duration: '99s' }).protocol.body.duration).toBe('5');
        expect(routeRunningHubRequest(seedance.id, { ...base, duration: '8s' }).protocol.body.duration).toBe('8');
    });

    it('按画布比例与清晰度选择 size 枚举', () => {
        const sora = byTitle('sora-2/text-to-video-official-stable');
        expect(routeRunningHubRequest(sora.id, { ...base, resolution: '720p' }).protocol.body.size).toBe('1280x720');
        expect(routeRunningHubRequest(sora.id, { ...base, ratio: '9:16', resolution: '720p' }).protocol.body.size).toBe('720x1280');
    });

    it('文生模型连接参考图时给出明确提示', () => {
        const t2vOnly = RUNNINGHUB_MODELS.find(model => model.type === 'Video' && model.endpoints.every(endpoint => endpoint.mode === 't2v'))!;
        expect(() => routeRunningHubRequest(t2vOnly.id, { ...base, images: 1 })).toThrow('不支持参考图');
    });

    it('构建请求：选中端点地址、参考图转公网地址，视频编辑映射单个视频', async () => {
        const configs = createRunningHubConfigs();
        const image = configs.find(config => config.id === byTitle('nano-banana-pro/edit-official-stable').id)!;
        const built = await buildCustomMediaRequest({ protocol: image.customProtocol!, baseUrl: 'https://www.runninghub.ai', modelName: image.modelName,
            prompt: '猫', ratio: '1:1', resolution: '1K', refImages: ['a.png', 'b.png'] }, assets);
        expect(built.endpoint).toBe('https://www.runninghub.ai/openapi/v2/rhart-image-n-pro-official/edit');
        expect(built.payload).toEqual({ imageUrls: ['https://rh.test/a.png', 'https://rh.test/b.png'], prompt: '猫', resolution: '1k', aspectRatio: '1:1' });

        const edit = configs.find(config => config.id === byTitle('wan-2.7/video-edit').id)!;
        const video = await buildCustomMediaRequest({ protocol: edit.customProtocol!, baseUrl: 'https://www.runninghub.ai', modelName: edit.modelName,
            prompt: '换人', ratio: '16:9', resolution: '720P', duration: '5s', refImages: ['p.png'], refVideos: ['v.mp4'],
            settings: { customVideoMode: 'reference' } }, assets);
        expect(video.endpoint).toBe('https://www.runninghub.ai/openapi/v2/alibaba/wan-2.7/video-edit');
        expect(video.payload).toMatchObject({ prompt: '换人', videoUrl: 'https://rh.test/v.mp4', imageUrls: ['https://rh.test/p.png'] });
    });
});
