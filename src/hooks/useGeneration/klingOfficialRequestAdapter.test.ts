import { describe, expect, it } from 'vitest';
import { KLING_OFFICIAL_CONFIGS, getKlingOfficialModel } from '../../config/klingOfficial';
import { DEFAULT_API_CONFIGS, getDurationsForModel, getResolutionsForModel, supportsStartEndFrames } from '../../config/api.constants';
import { customMediaPollRequest, normalizeCustomMediaResponse } from '../../config/customMediaProtocol';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { isThirdPartyGatewayApiConfig } from '../../utils/platformGroupTokens';
import { getImageModelLogoUrl } from '../../utils/imageModelLogo';
import { getVideoModelLogoUrl } from '../../utils/videoModelLogo';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { prepareGenVideoModeChange } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { prepareGenModelSelection } from '../../components/nodes/genImageVideo/prepareGenModelSelection';
import { buildKlingOfficialRequest, type KlingOfficialRequestParams } from './klingOfficialRequestAdapter';

const make = (modelId: string, overrides: Partial<KlingOfficialRequestParams> = {}) => buildKlingOfficialRequest({
    modelId, baseUrl: 'https://api-beijing.klingai.com', prompt: 'A cat walks', ratio: '16:9', resolution: '1080p', settings: {}, images: [], ...overrides,
});
const image = 'https://media.invalid/cat.png';
const video = 'https://media.invalid/dance.mp4';

describe('Kling official catalog and canvas isolation', () => {
    it.each(KLING_OFFICIAL_CONFIGS)('$id stays in 官渠 with its own key and logo', model => {
        expect(DEFAULT_API_CONFIGS.filter(c => c.id === model.id)).toEqual([model]);
        expect(resolveGenModelChannel(model)).toBe('official');
        expect(isThirdPartyGatewayApiConfig(model, 'https://ai.comfly.chat')).toBe(false);
        expect(resolveNodeApiKey('', 'third-party-key', undefined, { modelId: model.id })).toBe('');
        expect(resolveNodeApiKey('official-key', 'third-party-key', undefined, { modelId: model.id })).toBe('official-key');
        expect((model.type === 'Video' ? getVideoModelLogoUrl : getImageModelLogoUrl)(model.id, true)).toContain('kling-color');
        expect(getResolutionsForModel(model.id)).toEqual(model.resolutions);
        if (model.type === 'Video') expect(getDurationsForModel(model.id)).toEqual(model.durations);
    });

    it('keeps third-party IDs separate and exposes official limits', () => {
        for (const id of ['kling-v3', 'kling-v3-omni', 'kling-4.0', 'kling-v2.6', 'kling-v4-fal']) expect(getKlingOfficialModel(id)).toBeUndefined();
        expect(getResolutionsForModel('kling-4.0-official')).toEqual(['720p', '1080p']);
        expect(getResolutionsForModel('kling-4.0-flash-official')).toEqual(['720p']);
        expect(getDurationsForModel('kling-4.0-flash-official').at(-1)).toBe('20s');
        expect(supportsStartEndFrames('kling-4.0-flash-official')).toBe(false);
    });

    it('uses existing mode persistence and hides inherited edit parameters', () => {
        const changed = prepareGenVideoModeChange('kling-3.0-omni-official', { duration: '9s' }, 'edit');
        const ui = resolveVideoToolbarParamOptions('kling-3.0-omni-official', changed.settings, { hasReferenceVideo: true });
        expect(ui).toMatchObject({ customMode: 'edit', framesMode: false, showDurationSection: false, showRatioSection: false, showAudio: false });
        const frames = prepareGenVideoModeChange('kling-2.6-official', {}, 'frames');
        expect(resolveVideoToolbarParamOptions('kling-2.6-official', frames.settings).resolutionOptions).toEqual(['1080p']);
    });

    it('normalizes stale selection values without changing unrelated node settings', () => {
        const next = prepareGenModelSelection('gen-video', { duration: '30s', resolution: '4K', klingOfficialVoiceIds: 'voice-a', prompt: 'cat' }, 'kling-4.0-flash-official');
        expect(next).toMatchObject({ duration: '10s', resolution: '720p', prompt: 'cat' });
        expect(next.klingOfficialVoiceIds).toBeUndefined();
        expect(make('kling-4.0-flash-official', { settings: next }).payload.settings).toMatchObject({ duration: 10, resolution: '720p' });
    });
});

describe('official native requests', () => {
    it.each(KLING_OFFICIAL_CONFIGS.filter(c => c.klingKind !== 'motion'))('builds $id without third-party fields', model => {
        const request = make(model.id);
        expect(request.endpoint).toBe(`https://api-beijing.klingai.com${model.type === 'Image' ? model.customProtocol!.path : model.modelName.startsWith('kling-4.') ? `/text-to-video/${model.modelName}` : model.customProtocol!.path}`);
        expect(request.payload).not.toHaveProperty('mode');
        expect(request.payload).not.toHaveProperty('model');
        expect(request.payload).not.toHaveProperty('multi_prompt');
    });

    it('uses typed first/last frames, handles explicit tail-only 4.0 and forbids Flash tail', () => {
        const frames = make('kling-4.0-official', { settings: { veoFramesMode: true }, startFrame: image, endFrame: 'https://media.invalid/end.png' });
        expect(frames.endpoint).toContain('/image-to-video/kling-4.0');
        expect(frames.payload).toMatchObject({ contents: [{ type: 'prompt' }, { type: 'first_frame' }, { type: 'last_frame' }], settings: { duration: 10, resolution: '1080p' } });
        expect(frames.payload.settings).not.toHaveProperty('aspect_ratio');
        const tail = make('kling-4.0-official', { settings: { veoFramesMode: true }, endFrame: image });
        expect(tail.payload.contents?.[1]).toMatchObject({ type: 'last_frame' });
        expect(() => make('kling-3.0-official', { settings: { veoFramesMode: true }, endFrame: image })).toThrow('首帧');
        expect(() => make('kling-4.0-flash-official', { endFrame: image })).toThrow('不支持尾帧');
    });

    it('combines official references and IDs with native prompt tags', () => {
        const r = make('kling-4.0-official', { prompt: '@图片1 follows @视频1', images: [image], videos: [video],
            settings: { klingV4FalWorkflowMode: 'r2v', klingOfficialElementIds: '90071992547409999', klingOfficialVoiceIds: 'voice-a', klingSubjects: ['third-party-subject'] } });
        expect(r.endpoint).toContain('/omni-video/');
        expect(r.payload).toMatchObject({ contents: [{ type: 'prompt', text: '@image_1 follows @video_1' }, { type: 'refer_image', id: 'image_1' },
            { type: 'feature_video', id: 'video_1' }, { type: 'element', element_id: '90071992547409999' }, { type: 'voice', voice_id: 'voice-a' }] });
        expect(JSON.stringify(r.payload)).not.toContain('third-party-subject');
        expect(r.payload.settings).not.toHaveProperty('audio');
    });

    it('maps mixed, reordered canvas slots to their actual API reference IDs', () => {
        const r = make('kling-4.0-official', { prompt: '@1 follows @图片2 and @视频3', images: [image], videos: [video, 'https://media.invalid/second.mp4'],
            referenceTags: ['@video_2', '@image_1', '@video_1'] });
        expect(r.payload.contents?.[0]).toMatchObject({ text: '@video_2 follows @image_1 and @video_1' });
    });

    it('sends edit source once and follows legacy Omni duration/audio restrictions', () => {
        const r = make('kling-3.0-omni-official', { videos: [video], settings: { klingV4FalWorkflowMode: 'edit' } });
        expect(r.payload).toMatchObject({ contents: [{ type: 'prompt' }, { type: 'base_video' }], settings: { audio: 'original', multi_shot: false } });
        expect(r.payload.settings).not.toHaveProperty('duration');
        expect(r.payload.settings).not.toHaveProperty('aspect_ratio');
        expect(() => make('kling-video-o1-official', { videos: [video], settings: { duration: '30s', klingV4FalWorkflowMode: 'edit' } })).not.toThrow();
        const ref = make('kling-3.0-omni-official', { videos: [video], settings: { customVideoAudio: true, klingV3MultiShot: false } });
        expect(ref.payload.settings).toMatchObject({ audio: 'off', multi_shot: true });
    });

    it('aligns native audio, manual shots and motion control', () => {
        const audio = make('kling-2.6-official', { images: [image], resolution: '720p', settings: { customVideoAudio: true, klingOfficialVoiceIds: 'a' } });
        expect(audio.payload.settings).toMatchObject({ audio: 'native', resolution: '1080p' });
        expect(audio.payload.contents?.[1]).toEqual({ type: 'first_frame', url: image });
        const shots = make('kling-3.0-official', { settings: { duration: '5s', klingV3MultiShot: true, klingV3ShotType: 'customize', klingV3MultiPrompt: [{ prompt: 'cat', duration: '2' }, { prompt: 'dog', duration: '3' }] } });
        expect(shots.payload.prompt).toBe('shot 1, 2, cat;\nshot 2, 3, dog;');
        for (const id of ['kling-3.0-motion-official', 'kling-2.6-motion-official']) {
            const r = make(id, { images: [image], videos: [video], videoDurations: [12], settings: { characterOrientation: 'video' } });
            expect(r.endpoint).toContain('/motion-control/');
            expect(r.payload.settings).toEqual({ resolution: '1080p', audio: 'original', character_orientation: 'video' });
            expect(() => make(id, { images: [image], videos: [video], videoDurations: [12], settings: { characterOrientation: 'image' } })).toThrow('3–10');
        }
    });

    it('rejects incompatible inputs and validates native duration limits', () => {
        expect(() => make('kling-4.0-flash-official', { settings: { duration: '21s' } })).toThrow('时长');
        expect(() => make('kling-3.0-official', { settings: { duration: '5.5s' } })).toThrow('时长');
        expect(() => make('kling-4.0-official', { videos: [video, video], videoDurations: [16, 16] })).toThrow('总时长');
        expect(() => make('kling-2.6-official', { videos: [video] })).toThrow('不支持参考视频');
        expect(() => make('kling-4.0-official', { audios: ['audio.mp3'] })).toThrow('音频文件');
        expect(() => make('kling-3.0-omni-official', { settings: { klingV4FalWorkflowMode: 'edit' } })).toThrow('源视频');
        expect(() => make('kling-3.0-turbo-official', { prompt: 'a'.repeat(2501), images: [image] })).toThrow('长度');
        expect(() => make('kling-3.0-turbo-official', { prompt: 'a'.repeat(2501) })).not.toThrow();
        expect(() => make('kling-3.0-motion-official', { prompt: 'a'.repeat(2501), images: [image], videos: [video] })).toThrow('长度');
    });

    it('builds image Omni and standard image bodies with official model names', () => {
        const r = make('kling-image-3.0-omni-official', { images: [image, image], resolution: '4K', prompt: 'Edit @图片1', ratio: 'Auto' });
        expect(r.payload).toMatchObject({ model_name: 'kling-v3-omni', resolution: '4k', aspect_ratio: 'auto', result_type: 'single', prompt: 'Edit <<<image_1>>>', image_list: [{ image }, { image }] });
        const standard = make('kling-image-2.1-official', { images: ['data:image/png;base64,YQ=='], resolution: '2K' });
        expect(standard.payload).toMatchObject({ model_name: 'kling-v2-1', image: 'YQ==', image_reference: 'subject', resolution: '2k' });
    });
});

describe('canvas polling and restoration protocol', () => {
    it.each(KLING_OFFICIAL_CONFIGS)('$id maps task submission, completion and failure without resubmission', model => {
        const protocol = model.customProtocol!;
        const imageModel = model.type === 'Image';
        const id = '9007199254740999999';
        expect(normalizeCustomMediaResponse({ code: 0, data: imageModel ? { task_id: id, task_status: 'submitted' } : { id, status: 'submitted' } }, protocol)).toEqual({ task_id: id, status: 'PROCESSING' });
        const poll = customMediaPollRequest(protocol, model.url, 'test-key', id);
        expect(poll.options.method).toBe('GET');
        expect(poll.url).toBe(`${model.url}${imageModel ? `${protocol.path}/${id}` : `/tasks?task_ids=${id}`}`);
        const success = { code: 0, data: imageModel ? { task_status: 'succeed', task_result: { images: [{ url: image }] } } : [{ id, status: 'succeeded', outputs: [{ type: 'video', url: video }] }] };
        expect(normalizeCustomMediaResponse(success, protocol, true)).toEqual({ status: 'SUCCESS', data: [{ url: imageModel ? image : video }] });
        const failed = { data: imageModel ? { task_status: 'failed', task_status_msg: 'invalid image' } : [{ id, status: 'failed', message: 'invalid image' }] };
        expect(normalizeCustomMediaResponse(failed, protocol, true)).toMatchObject({ status: 'FAILED', error: { message: 'invalid image' } });
        const empty = { data: imageModel ? { task_status: 'succeed' } : [{ id, status: 'succeeded' }] };
        expect(normalizeCustomMediaResponse(empty, protocol, true).status).toBe('FAILED');
    });
});
