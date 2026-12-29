import { describe, expect, it } from 'vitest';
import {
    extractFalModelPathFromUrl,
    extractPromptFromComflyFalInput,
    matchComflyFalTaskForHistory,
    parseComflyFalTaskRecord,
} from '../comflyFalTask';

const sample = {
    created_at: 1789797165,
    updated_at: 1789797360,
    task_id: '01a0b839-6716-7cf1-bd90-60091b90713b',
    platform: 'fal-ai',
    model_name: 'fal-ai/*',
    action: 'fal-task',
    status: 'SUCCESS',
    progress: '100%',
    properties: {
        input: '{"enable_pbr":false,"face_count":500000,"generate_type":"Normal","prompt":"A super cool space ship with details"}',
    },
    data: {
        status: 'COMPLETED',
        request_id: '01a0b839-6716-7cf1-bd90-60091b90713b',
        response_url:
            'https://ai.comfly.org/fal/fal-ai/hunyuan-3d/v3.1/pro/text-to-3d/requests/01a0b839-6716-7cf1-bd90-60091b90713b',
        status_url:
            'https://ai.comfly.org/fal/fal-ai/hunyuan-3d/v3.1/pro/text-to-3d/requests/01a0b839-6716-7cf1-bd90-60091b90713b/status',
        data: {
            model_glb: {
                url: 'https://v3b.fal.media/files/b/0aab0397/rdmnoA3csx8suOhNB1Y4E_model.glb',
            },
            thumbnail: {
                url: 'https://v3b.fal.media/files/b/0aab0397/Oj0h9509Hc46sKFNNGadJ_preview.png',
            },
        },
    },
    timestamp2string: '2026-09-19 13:52:45',
    key: 'undefined',
};

describe('comflyFalTask', () => {
    it('parses third-party fal-task records and pulls the completed 3D result', () => {
        const parsed = parseComflyFalTaskRecord(sample);
        expect(parsed?.taskId).toBe('01a0b839-6716-7cf1-bd90-60091b90713b');
        expect(parsed?.requestId).toBe('01a0b839-6716-7cf1-bd90-60091b90713b');
        expect(parsed?.modelPath).toBe('fal-ai/hunyuan-3d/v3.1/pro/text-to-3d');
        expect(parsed?.prompt).toBe('A super cool space ship with details');
        expect(parsed?.model3d?.sourceUrl).toContain('model.glb');
        expect(parsed?.model3d?.thumbnailUrl).toContain('preview.png');
    });

    it('matches a 3D history card to the third-party task by prompt', () => {
        const parsed = parseComflyFalTaskRecord(sample)!;
        expect(
            matchComflyFalTaskForHistory(
                { type: '3d', prompt: 'A super cool space ship with details', falModelPath: '' },
                [parsed],
            )?.taskId,
        ).toBe(parsed.taskId);
        expect(
            matchComflyFalTaskForHistory(
                { type: 'image', prompt: '创建一张艺术性的16:9场景身份板', falModelPath: 'microsoft/mai-image-2.5-pro' },
                [parsed],
            ),
        ).toBeNull();
    });

    it('reads prompt JSON and fal path from response_url', () => {
        expect(extractPromptFromComflyFalInput(sample.properties.input)).toBe(
            'A super cool space ship with details',
        );
        expect(
            extractFalModelPathFromUrl(sample.data.response_url),
        ).toBe('fal-ai/hunyuan-3d/v3.1/pro/text-to-3d');
    });
});
