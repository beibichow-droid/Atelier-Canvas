import { describe, expect, it } from 'vitest';
import {
    ID_V2V_DEFAULT_RELIGHT_PROMPT,
    ID_V2V_FAL_MODEL_ID,
    ID_V2V_FAL_RELIGHT_PATH,
    ID_V2V_FAL_RESTYLE_PATH,
    buildIdV2vFalPayload,
    clampIdV2vNumFrames,
    clampIdV2vResolution,
    classifyIdV2vConnectedSource,
    findIdV2vConnectedSource,
    idV2vNumFramesFromVideoDuration,
    isIdV2vPlayableVideoUrl,
    isIdV2vPosterOrImageUrl,
    recoverIdV2vPlayableVideoUrl,
    idV2vApiPath,
    isIdV2vFalModel,
    normalizeIdV2vMode,
    normalizeIdV2vNodeSettings,
    parseIdV2vDurationSec,
    pickIdV2vFallbackDurationSec,
    pickIdV2vImageUrl,
    pickIdV2vPlayableVideoUrl,
    pickIdV2vVideoDurationSec,
    pickIdV2vVideoPreviewUrl,
} from '../idV2vFal';

describe('idV2vFal', () => {
    it('recognizes the Fal canvas model id', () => {
        expect(isIdV2vFalModel(ID_V2V_FAL_MODEL_ID)).toBe(true);
        expect(isIdV2vFalModel('kling-video-v2-6-fal')).toBe(false);
    });

    it('maps restyle / relight to Fal paths', () => {
        expect(normalizeIdV2vMode('relight')).toBe('relight');
        expect(normalizeIdV2vMode('restyle')).toBe('restyle');
        expect(idV2vApiPath('restyle')).toBe(ID_V2V_FAL_RESTYLE_PATH);
        expect(idV2vApiPath('relight')).toBe(ID_V2V_FAL_RELIGHT_PATH);
    });

    it('clamps resolution and frame count', () => {
        expect(clampIdV2vResolution('480p')).toBe('480p');
        expect(clampIdV2vResolution('4k')).toBe('720p');
        expect(clampIdV2vNumFrames(8)).toBe(17);
        expect(clampIdV2vNumFrames(81)).toBe(81);
        expect(clampIdV2vNumFrames(300)).toBe(241);
    });

    it('derives output frames from source video duration at 16fps', () => {
        expect(idV2vNumFramesFromVideoDuration(5)).toBe(81);
        expect(idV2vNumFramesFromVideoDuration(10)).toBe(161);
        expect(idV2vNumFramesFromVideoDuration(15)).toBe(241);
        expect(idV2vNumFramesFromVideoDuration(30)).toBe(241);
        expect(idV2vNumFramesFromVideoDuration(1)).toBe(17);
        expect(idV2vNumFramesFromVideoDuration(0)).toBe(81);
        expect(parseIdV2vDurationSec('8s')).toBe(8);
        expect(parseIdV2vDurationSec('自适应')).toBe(0);
    });

    it('builds restyle payload with segmentation prompt', () => {
        expect(
            buildIdV2vFalPayload({
                mode: 'restyle',
                prompt: 'An astronaut walking through an autumn forest',
                videoUrl: 'https://example.com/src.mp4',
                imageUrl: 'https://example.com/frame.jpg',
                resolution: '480p',
                numFrames: 81,
                segmentationPrompt: 'person',
            }),
        ).toEqual({
            prompt: 'An astronaut walking through an autumn forest',
            video_url: 'https://example.com/src.mp4',
            image_url: 'https://example.com/frame.jpg',
            resolution: '480p',
            num_frames: 81,
            num_inference_steps: 30,
            guidance_scale: 5,
            vace_scale: 1,
            segmentation_prompt: 'person',
        });
    });

    it('uses a default relight prompt and omits segmentation', () => {
        const payload = buildIdV2vFalPayload({
            mode: 'relight',
            videoUrl: 'https://example.com/src.mp4',
            imageUrl: 'https://example.com/frame.jpg',
        });
        expect(payload.prompt).toBe(ID_V2V_DEFAULT_RELIGHT_PROMPT);
        expect(payload.segmentation_prompt).toBeUndefined();
    });

    it('requires prompt for restyle and both media urls', () => {
        expect(() =>
            buildIdV2vFalPayload({
                mode: 'restyle',
                videoUrl: 'https://example.com/src.mp4',
                imageUrl: 'https://example.com/frame.jpg',
            }),
        ).toThrow('请填写提示词');
        expect(() =>
            buildIdV2vFalPayload({
                mode: 'relight',
                prompt: 'warm sunlight',
                videoUrl: '',
                imageUrl: 'https://example.com/frame.jpg',
            }),
        ).toThrow('请提供源视频');
    });

    it('normalizes node settings', () => {
        const settings: Record<string, unknown> = { idV2vNumFrames: 9, idV2vMode: 'relight' };
        normalizeIdV2vNodeSettings(settings);
        expect(settings.model).toBe(ID_V2V_FAL_MODEL_ID);
        expect(settings.idV2vMode).toBe('relight');
        expect(settings.idV2vNumFrames).toBe(17);
        expect(settings.idV2vResolution).toBe('720p');
        expect(settings.idV2vSegmentationPrompt).toBe('person');
    });
});

describe('idV2v connected media', () => {
    it('reads source duration from videoMeta and falls back to settings.duration', () => {
        expect(
            pickIdV2vVideoDurationSec({
                type: 'gen-video',
                videoMeta: { duration: 12.4 },
                settings: { duration: '5s' },
            }),
        ).toBe(12.4);
        expect(pickIdV2vVideoDurationSec({ type: 'gen-video', settings: { duration: '10s' } })).toBe(0);
        expect(pickIdV2vFallbackDurationSec({ type: 'gen-video', settings: { duration: '10s' } })).toBe(10);
    });

    it('treats gen-video as video even when content is a poster image', () => {
        const node = {
            type: 'gen-video',
            content: 'https://cdn.example.com/thumbnails/venom.jpg',
            settings: { _ossRemoteUrl: 'https://cdn.example.com/videos/venom.mp4' },
        };
        expect(classifyIdV2vConnectedSource(node)).toBe('video');
        expect(pickIdV2vImageUrl(node)).toBe('');
        expect(pickIdV2vPlayableVideoUrl(node)).toBe('https://cdn.example.com/videos/venom.mp4');
        expect(pickIdV2vVideoPreviewUrl(node)).toBe('https://cdn.example.com/thumbnails/venom.jpg');
    });

    it('keeps gen-image in the reference-image slot', () => {
        const node = {
            type: 'gen-image',
            content: 'https://cdn.example.com/images/bottle.png',
        };
        expect(classifyIdV2vConnectedSource(node)).toBe('image');
        expect(pickIdV2vImageUrl(node)).toBe('https://cdn.example.com/images/bottle.png');
        expect(pickIdV2vPlayableVideoUrl(node)).toBe('');
    });

    it('reads input-image videos from mediaType, not poster-looking content', () => {
        const node = {
            type: 'input-image',
            content: 'https://cdn.example.com/clip.mp4',
            settings: { mediaType: 'video' },
        };
        expect(classifyIdV2vConnectedSource(node)).toBe('video');
        expect(pickIdV2vImageUrl(node)).toBe('');
        expect(pickIdV2vPlayableVideoUrl(node)).toBe('https://cdn.example.com/clip.mp4');
    });

    it('rejects posters and recovers playable video from vframe urls', () => {
        expect(isIdV2vPosterOrImageUrl('https://cdn.example.com/thumbnails/venom.jpg')).toBe(true);
        expect(isIdV2vPlayableVideoUrl('https://cdn.example.com/thumbnails/venom.jpg')).toBe(false);
        expect(
            isIdV2vPlayableVideoUrl(
                'https://cdn.example.com/videos/venom.mp4?vframe/jpg/offset/1/w/512',
            ),
        ).toBe(false);
        expect(
            recoverIdV2vPlayableVideoUrl(
                'https://cdn.example.com/videos/venom.mp4?vframe/jpg/offset/1/w/512',
            ),
        ).toBe('https://cdn.example.com/videos/venom.mp4');
    });

    it('picks the video node when image and video are both connected', () => {
        const imageNode = { id: 'img', type: 'gen-image', content: 'https://cdn.example.com/images/bottle.png' };
        const videoNode = {
            id: 'vid',
            type: 'gen-video',
            content: 'https://cdn.example.com/thumbnails/venom.jpg',
            settings: { _ossRemoteUrl: 'https://cdn.example.com/videos/venom.mp4' },
        };
        const connections = [
            { from: 'img', to: 'relight' },
            { from: 'vid', to: 'relight' },
        ];
        expect(findIdV2vConnectedSource('relight', connections, [imageNode, videoNode], 'image')?.id).toBe('img');
        expect(findIdV2vConnectedSource('relight', connections, [imageNode, videoNode], 'video')?.id).toBe('vid');
        expect(pickIdV2vPlayableVideoUrl(videoNode)).toBe('https://cdn.example.com/videos/venom.mp4');
        expect(pickIdV2vImageUrl(imageNode)).toBe('https://cdn.example.com/images/bottle.png');
    });
});
