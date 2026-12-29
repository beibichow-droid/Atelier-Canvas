import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildSoraGatewayVideoPayload,
    buildSoraOfficialFormFields,
    pickSoraGatewaySourceImages,
    planSoraGatewayRequest,
    SORA_GATEWAY_DEFAULT_MODEL,
} from './soraGatewayRequestAdapter';

it('plans Comfly vs official OpenAI Sora and ignores Fal', () => {
    const proxy = planSoraGatewayRequest({
        currentModel: 'sora-2',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: 'Auto',
        durationNum: 10,
        isHd: true,
    });
    expect(proxy?.isOfficial).toBe(false);
    expect(proxy?.endpoint).toBe('https://ai.comfly.invalid/v2/videos/generations');
    expect(proxy?.model).toBe(SORA_GATEWAY_DEFAULT_MODEL);
    expect(proxy?.aspectRatio).toBe('16:9');
    expect(proxy?.duration).toBe('10');
    expect(proxy?.enableHd).toBe(false);
    expect(proxy?.size).toBe('1280x720');
    expect('generate' in (proxy || {})).toBe(false);

    const proHd = planSoraGatewayRequest({
        currentModel: 'sora-2-pro',
        baseUrl: 'https://api.openai.com/v1',
        modelName: 'sora-2-pro',
        ratio: '9:16',
        durationNum: 15,
        isHd: true,
    });
    expect(proHd?.isOfficial).toBe(true);
    expect(proHd?.endpoint).toBe('https://api.openai.com/v1/videos');
    expect(proHd?.enableHd).toBe(true);
    expect(proHd?.aspectRatio).toBe('9:16');
    expect(proHd?.size).toBe('1080x1920');

    const leftover = planSoraGatewayRequest({
        currentModel: 'sora-2-pro',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        durationNum: 25,
        isHd: false,
    });
    expect(leftover?.isOfficial).toBe(false);
    expect(leftover?.aspectRatio).toBe('16:9');
    expect(leftover?.enableHd).toBe(false);

    expect(planSoraGatewayRequest({
        currentModel: 'sora-2-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 10,
    })).toBeNull();
    expect(planSoraGatewayRequest({
        currentModel: 'sora-2-pro-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 10,
        isHd: true,
    })).toBeNull();
    expect(planSoraGatewayRequest({
        currentModel: 'openrouter:alibaba/happywan-prime',
        baseUrl: 'https://soonstudio.ai',
        modelName: 'alibaba/happywan-prime',
        ratio: '21:9',
        durationNum: 44,
    })).toBeNull();
});

it('builds Comfly JSON and official fields without FormData', () => {
    const json = buildSoraGatewayVideoPayload({
        model: 'sora-2-pro',
        prompt: 'walk',
        aspectRatio: '16:9',
        duration: '10',
        enableHd: true,
        characterId: 'char-1',
        images: ['https://cdn.invalid/a.png'],
    });
    expect(json).toMatchObject({
        model: 'sora-2-pro',
        prompt: 'walk',
        aspect_ratio: '16:9',
        duration: '10',
        hd: true,
        character: 'char-1',
        images: ['https://cdn.invalid/a.png'],
    });
    expect('character_ids' in json).toBe(false);
    expect('setNodes' in json).toBe(false);

    const t2v = buildSoraGatewayVideoPayload({
        model: SORA_GATEWAY_DEFAULT_MODEL,
        prompt: 'run',
        aspectRatio: '9:16',
        duration: '15',
    });
    expect(t2v.hd).toBeUndefined();
    expect(t2v.character).toBeUndefined();
    expect(t2v.images).toBeUndefined();

    const fields = buildSoraOfficialFormFields({
        model: 'sora-2-pro',
        prompt: 'walk',
        size: '1920x1080',
        seconds: '10',
        enableHd: true,
    });
    expect(fields).toEqual({
        model: 'sora-2-pro',
        prompt: 'walk',
        size: '1920x1080',
        seconds: '10',
        quality: 'hd',
    });
});

it('picks Sora gateway first frame only when marked i2v', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickSoraGatewaySourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual([refs[0]]);
    expect(pickSoraGatewaySourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickSoraGatewaySourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/soraGatewayRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('processImageForVideoAPI');
    expect(source).not.toContain('processImageForAPI');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('pickSora2FalSourceImages');
});

it('useGeneration wires Sora gateway protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSoraGatewayRequest');
    expect(source).toContain('pickSoraGatewaySourceImages');
    expect(source).toContain('buildSoraGatewayVideoPayload');
    expect(source).toContain('buildSoraOfficialFormFields');
    expect(source).toContain('soraOfficialPayload');
    expect(source).not.toContain('refImages.slice(0, 1)');
    expect(source).toContain('!isOpenRouterVideoModel(currentModel)');
    expect(source).not.toContain('else if (isOpenRouterVideoModel(currentModel))');
    const videoBranchIdx = source.indexOf('if (isVideoGeneration) {');
    const openRouterVideoIdx = source.indexOf('if (isOpenRouterVideoModel(currentModel)) {', videoBranchIdx);
    const soraPlanIdx = source.indexOf('planSoraGatewayRequest({', videoBranchIdx);
    expect(videoBranchIdx).toBeGreaterThan(-1);
    expect(openRouterVideoIdx).toBeGreaterThan(videoBranchIdx);
    expect(openRouterVideoIdx).toBeLessThan(soraPlanIdx);

    const refreshSource = fs.readFileSync(path.resolve('src/hooks/useTaskRefresh.ts'), 'utf8');
    expect(refreshSource).toContain('openRouterVideoPollUrl');
    expect(refreshSource).toContain('openRouterVideoRequestHeaders');
    expect(refreshSource).toContain('openRouterVideoOutputUrls');
});
