import { describe, expect, it, vi } from 'vitest';
import {
    estimateSunoProgressFromStatus,
    filterSunoReadySongs,
    isSunoTaskStatusComplete,
    isSunoTaskStatusFailed,
    normalizeSunoTaskStatus,
    resolveSunoGenerationPlan,
    submitSunoGeneration,
} from './sunoGenerationAdapter';

describe('Suno 生成适配器', () => {
    it('保持灵感、自定义纯音乐和校验错误的请求语义', () => {
        const inspiration = resolveSunoGenerationPlan({
            prompt: '轻快城市流行乐',
            settings: { mode: 'inspiration', tags: 'pop' },
        });
        expect(inspiration).toMatchObject({
            ok: true,
            plan: {
                customMode: false,
                effectivePrompt: '轻快城市流行乐',
                historyPromptText: '轻快城市流行乐',
                model: 'suno-v6',
            },
        });

        const instrumental = resolveSunoGenerationPlan({
            prompt: '',
            settings: {
                mode: 'custom',
                isInstrumental: true,
                instrumentalDescription: '钢琴独奏',
                tags: 'cinematic',
                title: '夜航',
            },
        });
        expect(instrumental).toMatchObject({
            ok: true,
            plan: {
                effectivePrompt: '',
                historyPromptText: '钢琴独奏',
                styleForRequest: 'cinematic, 钢琴独奏',
            },
        });

        expect(resolveSunoGenerationPlan({ prompt: '', settings: {} })).toEqual({
            ok: false,
            error: '请输入音乐描述',
        });
    });

    it('续写已有任务时不重复创建，普通模式只调用对应接口', async () => {
        const api = {
            coverMusic: vi.fn(),
            extendMusic: vi.fn(),
            generateMusic: vi.fn().mockResolvedValue({ success: true, data: { task_id: 'created' } }),
        };
        const inspiration = resolveSunoGenerationPlan({
            prompt: '轻快城市流行乐',
            settings: { mode: 'inspiration', tags: 'pop' },
        });
        if (!inspiration.ok) throw new Error(inspiration.error);
        await submitSunoGeneration(api as never, inspiration.plan, '');
        expect(api.generateMusic).toHaveBeenCalledWith(expect.objectContaining({
            mode: 'inspiration',
            prompt: '轻快城市流行乐',
            style: 'pop',
        }));
        expect(api.coverMusic).not.toHaveBeenCalled();
        expect(api.extendMusic).not.toHaveBeenCalled();

        const extend = resolveSunoGenerationPlan({
            prompt: '',
            settings: {
                mode: 'extend',
                isInstrumental: true,
                tags: 'ambient',
                title: '续写',
            },
        });
        if (!extend.ok) throw new Error(extend.error);
        const resumed = await submitSunoGeneration(api as never, extend.plan, 'existing-task');
        expect(resumed).toEqual({ success: true, data: { task_id: 'existing-task' } });
        expect(api.extendMusic).not.toHaveBeenCalled();
    });

    it('自定义时长只读 musicLengthSec，不把播放时长写进请求', () => {
        const planned = resolveSunoGenerationPlan({
            prompt: '',
            settings: {
                mode: 'custom',
                lyrics: '[Verse]\nhello',
                tags: 'pop',
                title: 'Demo',
                model: 'suno-v6',
                duration: 47.2,
                musicLengthSec: 60,
            },
        });
        expect(planned).toMatchObject({
            ok: true,
            plan: { duration: 60, customMode: true, model: 'suno-v6' },
        });

        const autoLength = resolveSunoGenerationPlan({
            prompt: '',
            settings: {
                mode: 'custom',
                lyrics: '[Verse]\nhello',
                tags: 'pop',
                title: 'Demo',
                model: 'suno-v6',
                duration: 47.2,
            },
        });
        expect(autoLength).toMatchObject({
            ok: true,
            plan: { duration: undefined },
        });
    });

    it('旧 Suno 版本回落到 V6，Wild / Mini 保持显式模型', () => {
        expect(resolveSunoGenerationPlan({
            prompt: '旧模型描述',
            settings: { mode: 'inspiration', model: 'suno-v5.5' },
        })).toMatchObject({ ok: true, plan: { model: 'suno-v6' } });
        expect(resolveSunoGenerationPlan({
            prompt: '实验曲风',
            settings: { mode: 'inspiration', model: 'suno-v6-wild' },
        })).toMatchObject({ ok: true, plan: { model: 'suno-v6-wild' } });
        expect(resolveSunoGenerationPlan({
            prompt: '快速试稿',
            settings: { mode: 'inspiration', model: 'suno-v6-mini' },
        })).toMatchObject({ ok: true, plan: { model: 'suno-v6-mini' } });
    });

    it('区分中间态、终态和流式残片', () => {
        expect(estimateSunoProgressFromStatus('FIRST_SUCCESS', 20)).toBe(70);
        expect(isSunoTaskStatusComplete('FIRST_SUCCESS', false)).toBe(false);
        expect(isSunoTaskStatusComplete('SUCCESS', true)).toBe(true);
        expect(isSunoTaskStatusFailed('SENSITIVE_WORD_ERROR')).toBe(true);
        expect(filterSunoReadySongs([
            { status: 'streaming', audio_url: 'https://example.com/stream.mp3' },
            { status: 'complete', audio_url: 'https://example.com/final.mp3' },
        ])).toHaveLength(1);

        expect(normalizeSunoTaskStatus({
            data: { status: 'TEXT_SUCCESS', progress: '12%', data: [] },
        }, false)).toMatchObject({ status: 'TEXT_SUCCESS', progress: 35, songsData: [] });
        expect(normalizeSunoTaskStatus({ status: 'SUCCESS', progress: '100%', data: [{}] }, true))
            .toMatchObject({ status: 'SUCCESS', progress: 100, songsData: [{}] });
    });
});
