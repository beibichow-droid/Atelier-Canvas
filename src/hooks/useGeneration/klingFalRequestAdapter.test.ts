import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applyKlingFalI2vImageUrls,
    buildKlingFalMotionPayload,
    buildKlingFalVideoPayload,
    KLING_FAL_MISSING_I2V_IMAGE_ERROR,
    planKlingFalRequest,
    pickKlingFalI2vSources,
    pickKlingFalMotionSources,
    resolveKlingFalMotionKeepSound,
    resolveKlingFalMotionOrientation,
} from './klingFalRequestAdapter';

it('plans v25 t2v vs v26 motion endpoints without inventing generate()', () => {
    const t2v = planKlingFalRequest({
        currentModel: 'kling-v2-5-turbo-fal',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: false,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/fal-ai/kling-video/v2.5-turbo/pro/text-to-video',
    );
    expect('generate' in (t2v || {})).toBe(false);

    const motion = planKlingFalRequest({
        currentModel: 'kling-video-v2-6-fal',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: true,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: true,
        settings: { klingMotionControlMode: 'pro' },
    });
    expect(motion?.mode).toBe('motion');
    expect(motion?.endpoint).toContain('/v2.6/pro/motion-control');

    const v3Std = planKlingFalRequest({
        currentModel: 'kling-v3-fal',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: true,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: true,
        settings: { klingMotionControlMode: 'std' },
    });
    expect(v3Std?.endpoint).toBe(
        'https://comfly.invalid/fal/fal-ai/kling-video/v3/standard/motion-control',
    );
    const v3Pro = planKlingFalRequest({
        currentModel: 'kling-v3-fal',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: true,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: true,
        settings: { klingMotionControlMode: 'pro' },
    });
    expect(v3Pro?.endpoint).toBe(
        'https://comfly.invalid/fal/fal-ai/kling-video/v3/pro/motion-control',
    );
    expect(planKlingFalRequest({
        currentModel: 'kling-v3-fal',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: true,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: true,
        settings: { klingMotionControlMode: '4k' },
    })?.endpoint).toContain('/v3/pro/motion-control');

    expect(planKlingFalRequest({
        currentModel: 'seedance-2.5-sdols',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: false,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
    expect(planKlingFalRequest({
        currentModel: 'z-image-turbo-fal',
        baseUrl: 'https://comfly.invalid',
        isMotionControlNode: false,
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
});

it('builds motion and i2v payloads with version-specific image fields', () => {
    const motion = buildKlingFalMotionPayload({
        prompt: '  walk  ',
        imageUrl: 'https://cdn.invalid/a.png',
        videoUrl: 'https://cdn.invalid/a.mp4',
        characterOrientation: 'video',
        keepOriginalSound: false,
    });
    expect(motion).toEqual({
        prompt: 'walk',
        image_url: 'https://cdn.invalid/a.png',
        video_url: 'https://cdn.invalid/a.mp4',
        character_orientation: 'video',
        keep_original_sound: false,
    });
    expect('setNodes' in motion).toBe(false);

    const v25 = buildKlingFalVideoPayload({
        variant: 'v25',
        mode: 'i2v',
        prompt: '',
        durationSetting: '5s',
        ratio: '9:16',
        startImageUrl: 'https://cdn.invalid/start.png',
        endImageUrl: 'https://cdn.invalid/end.png',
    });
    expect(v25.prompt).toBe(' ');
    expect(v25.image_url).toBe('https://cdn.invalid/start.png');
    expect(v25.tail_image_url).toBe('https://cdn.invalid/end.png');
    expect(v25.generate_audio).toBeUndefined();
    expect(v25.aspect_ratio).toBeUndefined();

    const v26 = buildKlingFalVideoPayload({
        variant: 'v26',
        mode: 't2v',
        prompt: 'city',
        durationSetting: '10s',
        ratio: '9:16',
        settings: { klingV26Sound: 'on' },
    });
    expect(v26.aspect_ratio).toBe('9:16');
    expect(v26.generate_audio).toBe(true);
    expect(v26.duration).toBe('10');

    const v3 = buildKlingFalVideoPayload({
        variant: 'v3',
        mode: 'i2v',
        prompt: 'run',
        durationSetting: '8s',
        ratio: '16:9',
        settings: { klingV3Sound: 'on' },
        startImageUrl: 'https://cdn.invalid/s.png',
    });
    expect(v3.shot_type).toBe('customize');
    expect(v3.start_image_url).toBe('https://cdn.invalid/s.png');
    expect(applyKlingFalI2vImageUrls({}, 'v25', 'a').tail_image_url).toBeUndefined();
    expect(resolveKlingFalMotionOrientation({ klingMotionControlCharacterOrientation: 'video' })).toBe('video');
    expect(resolveKlingFalMotionKeepSound({ klingVideoKeepSound: 'no' })).toBe(false);
    expect(KLING_FAL_MISSING_I2V_IMAGE_ERROR).toMatch(/参考图或首帧/);
});

it('picks i2v start from frame port or first strip image, never end-as-start', () => {
    expect(pickKlingFalI2vSources({
        mode: 'i2v',
        hasStartFrame: true,
        hasEndFrame: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/start.png',
        endSource: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingFalI2vSources({
        mode: 'i2v',
        hasStartFrame: false,
        hasEndFrame: true,
        startUrl: null,
        endUrl: 'https://cdn.invalid/end.png',
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/a.png',
        endSource: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingFalI2vSources({
        mode: 'i2v',
        hasStartFrame: false,
        hasEndFrame: false,
        startUrl: null,
        endUrl: null,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickKlingFalI2vSources({
        mode: 't2v',
        hasStartFrame: true,
        hasEndFrame: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        refImages: [],
    })).toEqual({});
    expect(pickKlingFalI2vSources({
        mode: 'i2v',
        hasStartFrame: false,
        hasEndFrame: false,
        startUrl: null,
        endUrl: null,
        refImages: [],
    })).toEqual({});
});

it('picks Fal motion settings first, then strip image / connected video', () => {
    expect(pickKlingFalMotionSources({
        settingsImageUrl: 'https://cdn.invalid/upload.png',
        refImages: ['https://cdn.invalid/a.png'],
        settingsVideoUrl: 'https://cdn.invalid/upload.mp4',
        connectedVideoUrl: 'https://cdn.invalid/conn.mp4',
    })).toEqual({
        imageRaw: 'https://cdn.invalid/upload.png',
        videoRaw: 'https://cdn.invalid/upload.mp4',
    });
    expect(pickKlingFalMotionSources({
        settingsImageUrl: '',
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
        settingsVideoUrl: null,
        connectedVideoUrl: 'https://cdn.invalid/conn.mp4',
    })).toEqual({
        imageRaw: 'https://cdn.invalid/a.png',
        videoRaw: 'https://cdn.invalid/conn.mp4',
    });
    expect(pickKlingFalMotionSources({
        settingsImageUrl: null,
        refImages: [],
        settingsVideoUrl: null,
        connectedVideoUrl: null,
    })).toEqual({ imageRaw: '', videoRaw: '' });
});

it('useGeneration wires Kling Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/klingFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveKlingFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingFalRequest');
    expect(source).toContain('pickKlingFalI2vSources');
    expect(source).toContain('pickKlingFalMotionSources');
    expect(source).toContain('buildKlingFalMotionPayload');
    expect(source).toContain('buildKlingFalVideoPayload');
    expect(source).not.toMatch(/negative_prompt: 'blur, distort, and low quality'/);
});
