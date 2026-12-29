import { describe, expect, it } from 'vitest';
import { RUNNINGHUB_MODELS, createRunningHubConfigs } from './runningHubModels';
import { buildCustomMediaRequest } from '../hooks/useGeneration/customMediaRequest';
import { resolveAudioModelChannel, resolveGenModelChannel } from '../utils/genModelChannel';
import { normalizeThreeDModel } from '../features/threeD/threeDModel';

const assets = { getBlob: async () => new Blob(['x']), toDataUrl: async () => '', toRemoteUrl: async (url: string) => `https://rh.test/${url}` };
const configs = createRunningHubConfigs();
const byLabel = (label: string) => configs.find(config => config.provider === `${label} · RH`)!;
const build = (label: string, extra: Partial<Parameters<typeof buildCustomMediaRequest>[0]> = {}) => {
    const config = byLabel(label);
    return buildCustomMediaRequest({ protocol: config.customProtocol!, baseUrl: 'https://www.runninghub.ai', modelName: config.modelName,
        prompt: '你好', ratio: '1:1', resolution: config.resolutions?.[0] || '1K', refImages: [], ...extra }, assets);
};

describe('RunningHub 3D / 音频', () => {
    it('3D 与音频模型进入对应渠道', () => {
        expect(RUNNINGHUB_MODELS.some(model => model.type === '3D')).toBe(true);
        expect(RUNNINGHUB_MODELS.some(model => model.type === 'Speech')).toBe(true);
        expect(RUNNINGHUB_MODELS.some(model => model.type === 'Music')).toBe(true);
        const tts = byLabel('MiniMax Speech 2.8 HD');
        expect(resolveAudioModelChannel(tts)).toBe('runninghub');
        const mesh = byLabel('Hunyuan3D V3.1');
        expect(resolveGenModelChannel(mesh)).toBe('runninghub');
        expect(normalizeThreeDModel(mesh.id)).toBe(mesh.id);
    });

    it('3D：文生走 text-to-3d，连图走 image-to-3d', async () => {
        expect((await build('Hunyuan3D V3.1')).endpoint).toMatch(/text-to-3d$/);
        const image = await build('Hunyuan3D V3.1', { refImages: ['a.png'] });
        expect(image.endpoint).toMatch(/image-to-3d$/);
        expect(image.payload).toMatchObject({ imageUrl: 'https://rh.test/a.png' });
    });

    it('语音：画布文本写入 text，示例音色作为默认值', async () => {
        const built = await build('MiniMax Speech 2.8 HD');
        expect(built.payload).toMatchObject({ text: '你好', voice_id: 'Wise_Woman' });
    });

    it('音乐：歌词模型只发歌词，翻唱需要参考音频', async () => {
        expect((await build('Mureka V9 Generate Song')).payload).toEqual({ lyrics: '你好', n: 2 });
        await expect(build('MiniMax Music Cover')).rejects.toThrow('audioUrl');
        const cover = await build('MiniMax Music Cover', { refAudios: ['song.mp3'] });
        expect(cover.payload).toMatchObject({ prompt: '你好', audioUrl: 'https://rh.test/song.mp3' });
    });
});
