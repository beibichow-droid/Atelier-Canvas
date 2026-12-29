import {
    getSunoOfficialModelParam,
    getSunoPromptLimit,
    getSunoStyleLimit,
    getSunoTitleLimit,
    normalizeSunoModelId,
} from '../../config/api.constants';
import type { ApiResponse, ApiService } from '../../services/api.service';
import { getSunoSongAudioUrl, isSunoStreamingAudioUrl } from '../../utils/inputImageAudioStrip';
import { readMusicLengthSec } from '../../utils/audioNodeScene';

type SunoMusicApi = Pick<ApiService, 'coverMusic' | 'extendMusic' | 'generateMusic'>;

export interface SunoGenerationPlan {
    continueAt: number;
    continueAudioPublicUrl: string;
    continueClipId: string;
    customMode: boolean;
    duration?: number;
    effectivePrompt: string;
    historyPromptText: string;
    lyrics: string;
    makeInstrumental: boolean;
    mode: 'inspiration' | 'custom' | 'extend';
    model: string;
    refAudioUsage: 'extend' | 'cover';
    shouldCover: boolean;
    styleForRequest: string;
    tags: string;
    title: string;
}

export type SunoGenerationPlanResult =
    | { ok: true; plan: SunoGenerationPlan }
    | { ok: false; error: string };

export interface NormalizedSunoTaskStatus {
    progress: number;
    responseData: any;
    songsData: any[];
    status: string;
    taskData: any;
}

/** 兼容后台声曲分离记录与官方 record-info 两种响应格式。 */
export function normalizeSunoTaskStatus(responseData: any, splitTask: boolean): NormalizedSunoTaskStatus {
    if (splitTask) {
        const taskData = responseData;
        const songsData = Array.isArray(responseData?.data) ? responseData.data : responseData?.data || [];
        const progressRaw = taskData?.progress || '0';
        return {
            progress: typeof progressRaw === 'string'
                ? parseInt(progressRaw.replace('%', ''), 10)
                : progressRaw,
            responseData,
            songsData,
            status: String(taskData?.status || '').toUpperCase(),
            taskData,
        };
    }

    const taskData = responseData?.data || responseData;
    const status = String(taskData?.status || responseData?.status || '');
    const progressRaw = taskData?.progress;
    const parsedProgress = typeof progressRaw === 'string'
        ? parseInt(progressRaw.replace('%', ''), 10)
        : typeof progressRaw === 'number'
          ? progressRaw
          : 0;
    return {
        progress: estimateSunoProgressFromStatus(status, Number.isFinite(parsedProgress) ? parsedProgress : 0),
        responseData,
        songsData: Array.isArray(taskData?.data) ? taskData.data : [],
        status,
        taskData,
    };
}

export function isSunoTaskStatusComplete(status: string, _splitTask: boolean): boolean {
    const upper = String(status || '').trim().toUpperCase();
    return ['SUCCESS', 'COMPLETED', 'COMPLETE', 'SUCCEEDED', 'FINISHED', 'DONE'].includes(upper);
}

export function isSunoTaskStatusFailed(status: string): boolean {
    return [
        'CREATE_TASK_FAILED',
        'GENERATE_AUDIO_FAILED',
        'CALLBACK_EXCEPTION',
        'SENSITIVE_WORD_ERROR',
        'ERROR',
        'FAILED',
    ].includes(String(status || '').trim().toUpperCase());
}

export function estimateSunoProgressFromStatus(status: string, fallbackProgress: number): number {
    const upper = String(status || '').trim().toUpperCase();
    if (upper === 'SUCCESS' || upper === 'COMPLETE' || upper === 'COMPLETED') return 100;
    if (upper === 'FIRST_SUCCESS') return 70;
    if (upper === 'TEXT_SUCCESS') return 35;
    if (upper === 'PENDING' || upper === 'GENERATING' || upper === 'STREAMING') {
        return Math.max(fallbackProgress, 10);
    }
    return fallbackProgress;
}

function isSunoSongReady(song: any, opts?: { splitTask?: boolean; taskComplete?: boolean }): boolean {
    const audioUrl = getSunoSongAudioUrl(song);
    const hasAudio = Boolean(audioUrl || song?.audio_url || song?.audioUrl || song?.video_url);
    if (!hasAudio) return false;
    const songStatus = String(song?.status || song?.state || '').toLowerCase();
    const isDone = ['complete', 'completed', 'success', 'succeeded', 'finished', 'done'].includes(songStatus);
    if (opts?.splitTask) return isDone;
    if (isDone) return true;
    return Boolean(opts?.taskComplete && !songStatus && !isSunoStreamingAudioUrl(audioUrl));
}

export function filterSunoReadySongs(
    songsData: any[],
    opts?: { splitTask?: boolean; taskComplete?: boolean },
): any[] {
    let songs = songsData.filter((song) => isSunoSongReady(song, opts));
    if (songs.length === 0 && opts?.taskComplete) {
        songs = songsData.filter((song) => isSunoSongReady(song, { taskComplete: true }));
    }
    return songs;
}

/** 输入只包含提交所需配置，适配器不依赖画布节点类型或写入能力。 */
export function resolveSunoGenerationPlan(node: { prompt?: string; settings?: Record<string, unknown> }): SunoGenerationPlanResult {
    const mode = (node.settings?.mode as SunoGenerationPlan['mode']) || 'inspiration';
    const prompt = node.prompt || '';
    const lyrics = String(node.settings?.lyrics || '');
    const instrumentalDescription = String(node.settings?.instrumentalDescription || '');
    const tags = String(node.settings?.tags || '');
    const title = String(node.settings?.title || '');
    const model = normalizeSunoModelId(String(node.settings?.model || ''));
    const continueClipId = String(node.settings?.continueClipId || node.settings?.clipId || '');
    const continueAt = typeof node.settings?.continueAt === 'number' ? node.settings.continueAt : 0;
    const makeInstrumental = Boolean(node.settings?.isInstrumental);
    const refAudioUsage = (node.settings?.refAudioUsage as SunoGenerationPlan['refAudioUsage']) || 'extend';
    const continueAudioPublicUrl = String(
        node.settings?.continueAudioPublicUrl || node.settings?.coverUploadUrl || '',
    ).trim();
    const shouldCover =
        refAudioUsage === 'cover' &&
        mode !== 'extend' &&
        Boolean(continueClipId || /^https:\/\//i.test(continueAudioPublicUrl));
    const customMode = mode === 'custom' || mode === 'extend';
    const styleForRequest = customMode
        ? [tags, makeInstrumental ? instrumentalDescription : '']
              .map((value) => value.trim())
              .filter(Boolean)
              .join(', ')
        : '';
    const effectivePrompt = !customMode ? prompt : makeInstrumental ? '' : lyrics;
    const historyPromptText = !customMode
        ? prompt
        : makeInstrumental
          ? instrumentalDescription || tags || title
          : lyrics;

    if (!customMode && !prompt.trim()) return { ok: false, error: '请输入音乐描述' };
    if (customMode && !makeInstrumental && !lyrics.trim()) return { ok: false, error: '请输入歌词' };
    if (customMode && !styleForRequest.trim()) {
        return { ok: false, error: makeInstrumental ? '请输入风格或音乐描述' : '请选择或填写风格' };
    }
    if (customMode && !title.trim()) return { ok: false, error: '自定义模式请填写标题' };

    const promptLimit = getSunoPromptLimit(model, customMode);
    if (effectivePrompt.trim().length > promptLimit) {
        return { ok: false, error: `文案超出上限（最多 ${promptLimit} 字符）` };
    }
    const styleLimit = getSunoStyleLimit(model);
    if (customMode && styleForRequest.length > styleLimit) {
        return { ok: false, error: `风格超出上限（最多 ${styleLimit} 字符）` };
    }
    const titleLimit = getSunoTitleLimit(model);
    if (customMode && title.trim().length > titleLimit) {
        return { ok: false, error: `标题超出上限（最多 ${titleLimit} 字符）` };
    }

    return {
        ok: true,
        plan: {
            continueAt,
            continueAudioPublicUrl,
            continueClipId,
            customMode,
            duration: readMusicLengthSec(node.settings),
            effectivePrompt,
            historyPromptText,
            lyrics,
            makeInstrumental,
            mode,
            model,
            refAudioUsage,
            shouldCover,
            styleForRequest,
            tags,
            title,
        },
    };
}

/** 供应商适配层只选择 Suno 接口并组装协议字段，不接触画布状态。 */
export async function submitSunoGeneration(
    api: SunoMusicApi,
    plan: SunoGenerationPlan,
    existingRemoteTaskId: string,
): Promise<ApiResponse<{ task_id?: string; clip_ids?: string[]; clips?: any[] }>> {
    if (plan.mode === 'extend' && existingRemoteTaskId) {
        return { success: true as const, data: { task_id: existingRemoteTaskId } };
    }
    if (plan.shouldCover) {
        return api.coverMusic({
            prompt: plan.effectivePrompt,
            style: plan.customMode ? plan.styleForRequest : '',
            tags: plan.customMode ? plan.styleForRequest : '',
            title: plan.customMode ? plan.title.trim() : '',
            make_instrumental: plan.makeInstrumental,
            instrumental: plan.makeInstrumental,
            customMode: plan.customMode,
            cover_clip_id: plan.continueClipId || undefined,
            uploadUrl: /^https:\/\//i.test(plan.continueAudioPublicUrl)
                ? plan.continueAudioPublicUrl
                : undefined,
            model: plan.model,
            duration: ['V5_5'].includes(getSunoOfficialModelParam(plan.model)) && plan.customMode
                ? plan.duration
                : undefined,
        });
    }
    if (plan.mode === 'extend') {
        return api.extendMusic({
            prompt: plan.makeInstrumental ? '' : plan.lyrics || plan.effectivePrompt || '',
            title: plan.title.trim() || '续写音乐',
            tags: plan.styleForRequest || plan.tags || '',
            continue_at: plan.continueAt,
            continue_clip_id: plan.continueClipId,
            make_instrumental: plan.makeInstrumental,
            model: plan.model,
            defaultParamFlag: true,
        });
    }
    return api.generateMusic({
        mode: plan.customMode ? 'custom' : 'inspiration',
        customMode: plan.customMode,
        prompt: plan.effectivePrompt,
        style: plan.customMode ? plan.styleForRequest : plan.tags || '',
        tags: plan.customMode ? plan.styleForRequest : plan.tags || '',
        title: plan.customMode ? plan.title.trim() : '',
        make_instrumental: plan.makeInstrumental,
        instrumental: plan.makeInstrumental,
        model: plan.model,
        duration: ['V5_5'].includes(getSunoOfficialModelParam(plan.model)) && plan.customMode
            ? plan.duration
            : undefined,
    });
}
