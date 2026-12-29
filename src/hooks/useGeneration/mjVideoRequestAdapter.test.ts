import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildMjVideoPayload,
    pickMjVideoSourceImage,
    planMjVideoRequest,
    MJ_VIDEO_DEFAULT_MODE,
    MJ_VIDEO_DEFAULT_MOTION,
} from './mjVideoRequestAdapter';

it('plans MJ Video endpoint and --ar without touching Imagine', () => {
    const t2v = planMjVideoRequest({
        currentModel: 'mj-video',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'walk',
        ratio: '16:9',
    });
    expect(t2v?.endpoint).toBe('https://ai.comfly.invalid/fast/mj/submit/video');
    expect(t2v?.mjMode).toBe(MJ_VIDEO_DEFAULT_MODE);
    expect(t2v?.motion).toBe(MJ_VIDEO_DEFAULT_MOTION);
    expect(t2v?.prompt).toBe('walk --ar 16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const turbo = planMjVideoRequest({
        currentModel: 'mj-video',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'run --ar 9:16',
        ratio: '16:9',
        mjMode: 'turbo',
        mjMotion: 'high',
    });
    expect(turbo?.endpoint).toContain('/turbo/mj/submit/video');
    expect(turbo?.prompt).toBe('run --ar 9:16');
    expect(turbo?.motion).toBe('high');

    const auto = planMjVideoRequest({
        currentModel: 'mj-video',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'fly',
        ratio: 'Auto',
    });
    expect(auto?.prompt).toBe('fly');

    expect(planMjVideoRequest({
        currentModel: 'midjourney',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        ratio: '16:9',
    })).toBeNull();
    expect(planMjVideoRequest({
        currentModel: 'mj-v6',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        ratio: '16:9',
    })).toBeNull();
});

it('builds MJ Video JSON with empty image for text2video', () => {
    const t2v = buildMjVideoPayload({
        prompt: 'walk --ar 16:9',
        motion: 'low',
    });
    expect(t2v).toEqual({
        prompt: 'walk --ar 16:9',
        motion: 'low',
        image: '',
    });
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildMjVideoPayload({
        prompt: 'run',
        motion: 'high',
        image: 'data:image/png;base64,aaa',
    });
    expect(i2v.image).toBe('data:image/png;base64,aaa');
});

it('picks the first strip image for i2v and nothing for t2v', () => {
    expect(pickMjVideoSourceImage(['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png']))
        .toBe('https://cdn.invalid/a.png');
    expect(pickMjVideoSourceImage([''])).toBe('');
    expect(pickMjVideoSourceImage([])).toBeNull();
});

it('useGeneration wires MJ Video protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/mjVideoRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planMjVideoRequest');
    expect(source).toContain('buildMjVideoPayload');
    expect(source).toContain('pickMjVideoSourceImage');
    expect(source).not.toMatch(/const mjVideoPayload: Record<string, unknown> = \{/);
});
