import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildWan26VideoPayload,
    pickWan26SourceImages,
    planWan26Request,
    WAN26_EMPTY_PROMPT,
    WAN26_IMAGE_PROCESS_ERROR,
    WAN26_OFFICIAL_DEFAULT_MODEL,
    WAN26_PROXY_MODEL,
} from './wan26RequestAdapter';

it('plans official nested vs proxy flat endpoints', () => {
    const official = planWan26Request({
        currentModel: 'wan-2.6-official',
        baseUrl: 'https://dashscope.invalid',
        prompt: '  ',
        durationNum: 5,
        wan26Resolution: '1080P',
        wan26MultiShot: true,
        audioConfig: 'auto',
    });
    expect(official?.isOfficial).toBe(true);
    expect(official?.useNestedFormat).toBe(true);
    expect(official?.endpoint).toBe(
        'https://dashscope.invalid/api/v1/services/aigc/video-generation/video-synthesis',
    );
    expect(official?.prompt).toBe(WAN26_EMPTY_PROMPT);
    expect(official?.model).toBe(WAN26_OFFICIAL_DEFAULT_MODEL);
    expect(official?.resolution).toBe('1080P');
    expect(official?.enableMultiShot).toBe(true);
    expect('generate' in (official || {})).toBe(false);

    const proxy = planWan26Request({
        currentModel: 'wan-2.6',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'walk',
        durationNum: 8,
    });
    expect(proxy?.isOfficial).toBe(false);
    expect(proxy?.useNestedFormat).toBe(false);
    expect(proxy?.endpoint).toBe('https://ai.comfly.invalid/v2/videos/generations');
    expect(proxy?.model).toBe(WAN26_PROXY_MODEL);
    expect(proxy?.prompt).toBe('walk');
    expect(proxy?.resolution).toBe('720P');

    expect(planWan26Request({
        currentModel: 'wan-2.6-image-official',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        durationNum: 5,
    })).toBeNull();

    expect(planWan26Request({
        currentModel: 'wan-3.0',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        durationNum: 5,
    })).toBeNull();
});

it('builds nested DashScope JSON and flat proxy JSON', () => {
    const nested = buildWan26VideoPayload({
        useNestedFormat: true,
        isOfficial: true,
        prompt: WAN26_EMPTY_PROMPT,
        model: WAN26_OFFICIAL_DEFAULT_MODEL,
        resolution: '720P',
        duration: 5,
        enableMultiShot: true,
        audioConfig: 'none',
        images: ['data:image/png;base64,aaa'],
    });
    expect(nested).toMatchObject({
        model: WAN26_OFFICIAL_DEFAULT_MODEL,
        input: {
            prompt: WAN26_EMPTY_PROMPT,
            img_url: 'data:image/png;base64,aaa',
        },
        parameters: {
            resolution: '720P',
            prompt_extend: true,
            duration: 5,
            shot_type: 'multi',
            audio: false,
        },
    });
    expect('images' in (nested.input as Record<string, unknown>)).toBe(false);
    expect('audio' in (nested.input as Record<string, unknown>)).toBe(false);

    const nestedAuto = buildWan26VideoPayload({
        useNestedFormat: true,
        isOfficial: true,
        prompt: 'walk',
        model: 'wan2.6-i2v-flash',
        resolution: '720P',
        duration: 5,
        enableMultiShot: false,
        audioConfig: 'auto',
        audioUrl: 'https://cdn.invalid/a.mp3',
    });
    expect((nestedAuto.input as Record<string, unknown>).audio_url).toBe('https://cdn.invalid/a.mp3');
    expect('audio' in (nestedAuto.parameters as Record<string, unknown>)).toBe(false);

    const flat = buildWan26VideoPayload({
        useNestedFormat: false,
        isOfficial: false,
        prompt: 'run',
        model: WAN26_PROXY_MODEL,
        resolution: '1080P',
        duration: 8,
        enableMultiShot: false,
        images: ['https://cdn.invalid/a.png'],
    });
    expect(flat).toMatchObject({
        model: WAN26_PROXY_MODEL,
        prompt: 'run',
        resolution: '1080P',
        prompt_extend: true,
        duration: 8,
        audio: true,
        images: ['https://cdn.invalid/a.png'],
    });
    expect('input' in flat).toBe(false);
    expect('setNodes' in flat).toBe(false);
    expect(WAN26_IMAGE_PROCESS_ERROR).toMatch(/图片处理失败/);
});

it('picks only the first strip image when marked i2v', () => {
    expect(pickWan26SourceImages({
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual(['https://cdn.invalid/a.png']);
    expect(pickWan26SourceImages({
        hasReferenceImage: false,
        refImages: ['https://cdn.invalid/a.png'],
    })).toBeUndefined();
    expect(pickWan26SourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toBeUndefined();
});

it('useGeneration wires Wan 2.6 protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/wan26RequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planWan26Request');
    expect(source).toContain('pickWan26SourceImages');
    expect(source).toContain('buildWan26VideoPayload');
    expect(source).not.toMatch(/const wanInput: Record<string, unknown> = \{/);
});
