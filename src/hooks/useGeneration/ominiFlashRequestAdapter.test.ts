import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { OMINI_FLASH_10S_API_MODEL } from '../../config/api.constants';
import {
    buildOminiFlashFormFields,
    pickOminiInputReference,
    planOminiFlashRequest,
} from './ominiFlashRequestAdapter';

it('plans Omini Flash /v1/videos fields without Fal or FormData I/O', () => {
    const t2v = planOminiFlashRequest({
        currentModel: 'omini-flash-10s',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: 'Auto',
        durationNum: 8,
    });
    expect(t2v?.endpoint).toBe('https://ai.comfly.invalid/v1/videos');
    expect(t2v?.model).toBe(OMINI_FLASH_10S_API_MODEL);
    expect(t2v?.size).toBe('1280x720');
    expect(t2v?.seconds).toBe('8');
    expect('generate' in (t2v || {})).toBe(false);
    expect('input_reference' in (t2v || {})).toBe(false);

    const portrait = planOminiFlashRequest({
        currentModel: 'omini-flash-10s',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'omni_flash-custom',
        ratio: '9:16',
        durationNum: 10,
    });
    expect(portrait?.size).toBe('720x1280');
    expect(portrait?.model).toBe('omni_flash-custom');
    expect(portrait?.seconds).toBe('10');

    expect(planOminiFlashRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 8,
    })).toBeNull();
    expect(planOminiFlashRequest({
        currentModel: 'minimax-h3',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 8,
    })).toBeNull();
});

it('builds multipart text fields with watermark off', () => {
    const fields = buildOminiFlashFormFields({
        model: OMINI_FLASH_10S_API_MODEL,
        prompt: 'walk',
        size: '1280x720',
        seconds: '8',
    });
    expect(fields).toEqual({
        model: OMINI_FLASH_10S_API_MODEL,
        prompt: 'walk',
        size: '1280x720',
        seconds: '8',
        watermark: 'false',
    });
    expect('setNodes' in fields).toBe(false);
    expect('input_reference' in fields).toBe(false);
});

it('picks video port first and classifies strip refs without uploading', () => {
    expect(pickOminiInputReference({
        videoPortRef: 'https://cdn.invalid/port.mp4',
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({ url: 'https://cdn.invalid/port.mp4', mediaType: 'video' });

    expect(pickOminiInputReference({
        videoPortRef: 'https://cdn.invalid/still.png',
        refImages: [],
    })).toEqual({ url: 'https://cdn.invalid/still.png', mediaType: 'video' });

    expect(pickOminiInputReference({
        refImages: ['https://cdn.invalid/a.png'],
        refMetaByRawUrl: new Map([['https://cdn.invalid/a.png', { type: 'video' }]]),
    })).toEqual({ url: 'https://cdn.invalid/a.png', mediaType: 'video' });

    expect(pickOminiInputReference({
        refImages: ['https://cdn.invalid/b.mp4'],
    })).toEqual({ url: 'https://cdn.invalid/b.mp4', mediaType: 'video' });

    expect(pickOminiInputReference({
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({ url: 'https://cdn.invalid/a.png', mediaType: 'image' });

    expect(pickOminiInputReference({ refImages: [] })).toBeNull();
});

it('useGeneration wires Omini Flash protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/ominiFlashRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('resolveOminiInputReferenceUrl');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planOminiFlashRequest');
    expect(source).toContain('buildOminiFlashFormFields');
    expect(source).toContain('pickOminiInputReference');
    expect(source).not.toMatch(/let refUrlRaw: string \| null = videoPortRef;/);
    expect(source).not.toMatch(/const ominiFormData = new FormData\(\)/);
});
