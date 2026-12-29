import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    DEFAULT_API_CONFIGS,
    SDOLS_SEEDANCE26_DEFAULT_MODEL,
    SDOLS_SEEDANCE26_FLASH_DEFAULT_MODEL,
    SEEDANCE_25_SDOLS_DURATIONS,
    SEEDANCE_26_FLASH_SDOLS_MODEL_ID,
    SEEDANCE_26_FLASH_SDOLS_RESOLUTIONS,
    SEEDANCE_26_SDOLS_MODEL_ID,
    SEEDANCE_26_SDOLS_RESOLUTIONS,
    getDefaultDurationForModel,
    getDurationsForModel,
    getResolutionsForModel,
    isSeedance20Max720pVideoModel,
    isSeedance25ApiWorkflowModel,
    isSeedance25FamilyModel,
    isSeedance26FlashSdolsModel,
    isSeedance26SdolsModel,
    isSeedanceSdolsUnifiedModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import { isPlatformModelVisibleForGateway, resolveChatModelChannel, resolveGenModelChannel } from '../../utils/genModelChannel';
import {
    buildSeedanceArkContentsPayload,
    getSeedanceArkDurationBounds,
    planSeedanceArkRequest,
} from './seedanceArkRequestAdapter';
import {
    extractUploadedFilePublicUrl,
    listSeedanceArkUploadCandidates,
    resolveSeedanceArkUploadBearer,
} from './seedanceArkUpload';

it.each(['seedance-2.5-sdols', 'seedance-2-5-260628'])('aligns %s auto / reference / edit / extend parameters', (currentModel) => {
    const input = {
        currentModel, baseModelId: currentModel, configModelName: 'doubao-seedance-2-5-260628',
        content: [{ type: 'text', text: '替换角色并保留动作' }, { type: 'video_url', video_url: { url: 'https://cdn.invalid/a.mp4' }, role: 'reference_video' }],
        ratioStr: '16:9', durationInt: 30, isSeedance25AdaptiveDuration: false,
        resolutionStr: '720p', isSeedance20MultiMaterial: true, generateAudio: false,
    };
    expect(buildSeedanceArkContentsPayload(input)).toMatchObject({ ratio: 'adaptive', duration: -1, omni_reference_task_type: 'auto' });
    expect(buildSeedanceArkContentsPayload({ ...input, workflowMode: 'edit' })).toMatchObject({ ratio: 'adaptive', duration: -1, omni_reference_task_type: 'edit' });
    expect(buildSeedanceArkContentsPayload({ ...input, workflowMode: 'extend' })).toMatchObject({ ratio: 'adaptive', duration: 30, omni_reference_task_type: 'extend' });
    expect(buildSeedanceArkContentsPayload({ ...input, workflowMode: 'reference' })).toMatchObject({ ratio: '16:9', duration: 30, omni_reference_task_type: 'reference' });
    expect(() => buildSeedanceArkContentsPayload({ ...input, content: [{ type: 'text', text: '编辑' }], workflowMode: 'edit' })).toThrow(/至少一条参考视频/);
});

it('plans official vs sdols endpoints without inventing generate()', () => {
    const official = planSeedanceArkRequest({
        currentModel: 'seedance-1.5-pro',
        durationSetting: '5s',
        resolutionSetting: '720p',
        ratio: '16:9',
        baseUrl: 'https://ark.invalid',
    });
    expect(official.endpoint).toBe('https://ark.invalid/api/v3/contents/generations/tasks');
    expect(official.durationInt).toBe(5);
    expect(official.ratioStr).toBe('16:9');
    expect(official.isLiteT2v).toBe(false);
    expect('generate' in official).toBe(false);

    const sdols = planSeedanceArkRequest({
        currentModel: 'seedance-2.5-sdols',
        durationSetting: '自适应',
        resolutionSetting: '1080p',
        ratio: 'Auto',
        baseUrl: 'https://comfly.invalid',
    });
    expect(sdols.endpoint).toBe('https://comfly.invalid/seedance/v3/contents/generations/tasks');
    expect(sdols.isSeedance25AdaptiveDuration).toBe(true);
    expect(sdols.durationInt).toBe(-1);
    expect(sdols.ratioStr).toBe('adaptive');
    expect(sdols.isSeedance20MultiMaterial).toBe(true);
});

it('preserves 2.5 reference-video duration and ratio with the reference task hint', () => {
    expect(getSeedanceArkDurationBounds({
        currentModel: 'seedance-1.5-pro',
        isSeedance20MultiMaterial: false,
        baseModelId: 'seedance-1.5-pro',
    })).toEqual({ min: 4, max: 12 });
    expect(getSeedanceArkDurationBounds({
        currentModel: 'seedance-2.5-sdols',
        isSeedance20MultiMaterial: true,
        baseModelId: 'seedance-2.5-sdols',
    })).toEqual({ min: 4, max: 30 });

    const payload = buildSeedanceArkContentsPayload({
        currentModel: 'seedance-2.5-sdols',
        configModelName: 'doubao-seedance-2.5',
        configId: 'seedance-2.5-sdols',
        workflowMode: 'reference',
        content: [
            { type: 'text', text: 'walk' },
            { type: 'video_url', video_url: { url: 'https://cdn.invalid/a.mp4' }, role: 'reference_video' },
        ],
        ratioStr: '16:9',
        durationInt: 8,
        isSeedance25AdaptiveDuration: false,
        resolutionStr: '1080p',
        isSeedance20MultiMaterial: true,
        generateAudio: true,
        outputFormat: 'MOV',
        baseModelId: 'seedance-2.5-sdols',
    });
    expect(payload.ratio).toBe('16:9');
    expect(payload.duration).toBe(8);
    expect(payload.omni_reference_task_type).toBe('reference');
    expect(payload.watermark).toBe(false);
    expect(payload.generate_audio).toBe(true);
    expect(payload.output_format).toBe('mov');
    expect(payload.native1080p).toBe(true);
    expect('setNodes' in payload).toBe(false);
});

it.each([4, 30, -1])('keeps %s seconds for 2.5 video references', (seconds) => {
    const plan = planSeedanceArkRequest({
        currentModel: 'seedance-2.5-sdols',
        durationSetting: seconds === -1 ? '自适应' : `${seconds}s`,
        settings: { seedance25WorkflowMode: 'reference' },
        resolutionSetting: '720p',
        ratio: '9:16',
        baseUrl: 'https://comfly.invalid',
    });
    const payload = buildSeedanceArkContentsPayload({
        ...plan,
        currentModel: 'seedance-2.5-sdols',
        content: [{ type: 'video_url', video_url: { url: 'https://cdn.invalid/a.mp4' }, role: 'reference_video' }],
        generateAudio: false,
    });
    expect(payload).toMatchObject({ duration: seconds, ratio: '9:16', omni_reference_task_type: 'reference' });
});

it('keeps first-frame ratio adaptive without overriding the chosen duration', () => {
    const payload = buildSeedanceArkContentsPayload({
        currentModel: 'seedance-2.5-sdols',
        content: [{ type: 'image_url', image_url: { url: 'https://cdn.invalid/a.png' }, role: 'first_frame' }],
        ratioStr: '16:9',
        durationInt: 12,
        isSeedance25AdaptiveDuration: false,
        resolutionStr: '720p',
        isSeedance20MultiMaterial: true,
        generateAudio: true,
        baseModelId: 'seedance-2.5-sdols',
    });
    expect(payload.ratio).toBe('adaptive');
    expect(payload.duration).toBe(12);
    expect(payload).not.toHaveProperty('omni_reference_task_type');
});

it('keeps 1.5 pro generate_audio and official resolution without native1080p', () => {
    const payload = buildSeedanceArkContentsPayload({
        currentModel: 'seedance-1.5-pro',
        configModelName: 'doubao-seedance-1-5-pro-251215',
        content: [{ type: 'text', text: 'city' }],
        ratioStr: '9:16',
        durationInt: 20,
        isSeedance25AdaptiveDuration: false,
        resolutionStr: '1080p',
        isSeedance20MultiMaterial: false,
        generateAudio: false,
        baseModelId: 'seedance-1.5-pro',
    });
    expect(payload.duration).toBe(12);
    expect(payload.ratio).toBe('9:16');
    expect(payload.generate_audio).toBe(false);
    expect(payload.resolution).toBe('1080p');
    expect(payload.native1080p).toBeUndefined();
});

it('parses file upload receipts and lists sdols candidates first', () => {
    expect(extractUploadedFilePublicUrl(null, 'https://cdn.invalid/a.mp4', 'https://api.invalid/v1/files', 'https://api.invalid'))
        .toBe('https://cdn.invalid/a.mp4');
    expect(extractUploadedFilePublicUrl(
        { data: { url: 'https://cdn.invalid/from-json.mp4' } },
        '{}',
        'https://api.invalid/v1/files',
        'https://api.invalid',
    )).toBe('https://cdn.invalid/from-json.mp4');
    expect(extractUploadedFilePublicUrl(
        { id: 'file-9' },
        '{}',
        'https://api.invalid/v1/files',
        'https://api.invalid',
    )).toBe('https://api.invalid/v1/files/file-9/content');

    const sdols = listSeedanceArkUploadCandidates({
        preferComflyFirst: true,
        apiRoot: 'https://comfly.invalid',
        klingUploadBase: 'https://kling.invalid',
        customSdolsUpload: 'https://custom.invalid/files',
    });
    expect(sdols[0]).toBe('https://custom.invalid/files');
    expect(sdols).toContain('https://comfly.invalid/seedance/v3/files');
    expect(sdols[sdols.length - 1]).toBe('https://comfly.invalid/api/v3/files');

    expect(resolveSeedanceArkUploadBearer({
        uploadUrl: 'https://gen.invalid/v1/files',
        baseUrl: 'https://gen.invalid',
        taskAuthKey: 'task-key',
        klingUploadKey: 'kling-key',
    })).toBe('task-key');
    expect(resolveSeedanceArkUploadBearer({
        uploadUrl: 'https://other.invalid/v1/files',
        baseUrl: 'https://gen.invalid',
        taskAuthKey: 'task-key',
        klingUploadKey: 'kling-key',
    })).toBe('kling-key');
});

it('useGeneration wires the Seedance Ark protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSeedanceArkRequest');
    expect(source).toContain('buildSeedanceArkContentsPayload');
    expect(source).toContain('createSeedanceArkMaterialIo');
    expect(source).not.toMatch(/const extractUploadedFilePublicUrl = \(/);
});

it('registers Comfly Seedance 2.6 / 2.6 Flash and Claude 5.6 models consistently', () => {
    for (const [id, modelName, resolutions] of [
        [SEEDANCE_26_SDOLS_MODEL_ID, SDOLS_SEEDANCE26_DEFAULT_MODEL, SEEDANCE_26_SDOLS_RESOLUTIONS],
        [SEEDANCE_26_FLASH_SDOLS_MODEL_ID, SDOLS_SEEDANCE26_FLASH_DEFAULT_MODEL, SEEDANCE_26_FLASH_SDOLS_RESOLUTIONS],
    ] as const) {
        expect(isSeedance26SdolsModel(id)).toBe(true);
        expect(isSeedanceSdolsUnifiedModel(id)).toBe(true);
        expect(isSeedance25FamilyModel(id)).toBe(true);
        expect(isSeedance25ApiWorkflowModel(id)).toBe(true);
        expect(isSeedance20Max720pVideoModel(id)).toBe(false);
        expect(supportsStartEndFrames(id)).toBe(true);
        expect(getDurationsForModel(id)).toEqual([...SEEDANCE_25_SDOLS_DURATIONS]);
        expect(getDefaultDurationForModel(id)).toBe('8s');
        expect(getResolutionsForModel(id)).toEqual([...resolutions]);
        expect(DEFAULT_API_CONFIGS.find(c => c.id === id)?.modelName).toBe(modelName);
        expect(legacyDefaults.find(c => c.id === id)?.modelName).toBe(modelName);
        expect(resolveGenModelChannel(DEFAULT_API_CONFIGS.find(c => c.id === id))).toBe('platform');
        expect(isPlatformModelVisibleForGateway(id, 'comfly')).toBe(true);
        expect(isPlatformModelVisibleForGateway(id, 'soonstudio')).toBe(false);

        const plan = planSeedanceArkRequest({
            currentModel: id,
            durationSetting: '自适应',
            resolutionSetting: id === SEEDANCE_26_SDOLS_MODEL_ID ? '4k' : '1080p',
            ratio: 'Auto',
            baseUrl: 'https://ai.comfly.org',
            settings: { seedance25WorkflowMode: 'reference' },
        });
        expect(plan.endpoint).toBe('https://ai.comfly.org/seedance/v3/contents/generations/tasks');
        expect(plan.isSeedance25AdaptiveDuration).toBe(true);
        const payload = buildSeedanceArkContentsPayload({
            ...plan,
            currentModel: id,
            configId: id,
            configModelName: modelName,
            content: [{ type: 'text', text: 'cinematic shot' }],
            generateAudio: true,
        });
        expect(payload.model).toBe(modelName);
        expect(payload.duration).toBe(-1);
        expect(payload.resolution).toBe(id === SEEDANCE_26_SDOLS_MODEL_ID ? '4k' : '1080p');
        expect(payload.generate_audio).toBe(true);
    }
    expect(isSeedance26FlashSdolsModel(SEEDANCE_26_FLASH_SDOLS_MODEL_ID)).toBe(true);
    expect(isSeedance26FlashSdolsModel(SEEDANCE_26_SDOLS_MODEL_ID)).toBe(false);

    for (const [id, contextWindow] of [
        ['claude-opus-5-6', 1_000_000],
        ['claude-sonnet-5-6', 2_000_000],
    ] as const) {
        const cfg = DEFAULT_API_CONFIGS.find(c => c.id === id);
        expect(cfg).toMatchObject({
            id,
            modelName: id,
            type: 'Chat',
            chatCapabilities: { contextWindow, tools: true, images: true, videos: false },
        });
        expect(legacyDefaults.find(c => c.id === id)).toMatchObject({ id, modelName: id, type: 'Chat' });
        expect(resolveChatModelChannel(cfg)).toBe('platform');
    }
});
