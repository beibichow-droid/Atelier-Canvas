/**
 * 解析 Seedance（火山方舟 /seedance/v3 或 /api/v3）任务查询响应。
 * 官方与第三方中转字段可能略有差异，统一抽取 status 与 video_url，避免前端一直轮询。
 * Seedance Ark 查询（含 comfly /seedance/v3/contents/generations/tasks）：部分网关 success 时 output 暂为空或 URL 在嵌套字段中，需深度扫描。
 */

import { formatSeedance25TaskError } from './seedance25Workflow';

export type SeedancePollTerminal = 'success' | 'failed' | 'running';

export interface SeedancePollParseResult {
    terminal: SeedancePollTerminal;
    videoUrl?: string;
    lastFrameUrl?: string;
    errorMsg?: string;
}

const RUNNING = new Set([
    'queued', 'running', 'pending', 'processing', 'submitted',
    'in_progress', 'working', 'prepare', 'preparing', 'creating',
    'not_start', // sdols 统一查询
]);

const SUCCESS = new Set([
    'succeeded', 'success', 'successful', 'completed', 'complete', 'finished', 'succeed', 'done', 'ok',
]);

const FAILED = new Set([
    'failed', 'failure', 'error', 'cancelled', 'canceled',
]);

const MAX_DEEP_URL_DEPTH = 10;

function asRecord(x: unknown): Record<string, unknown> | null {
    return x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
}

function pickHttpUrl(...vals: unknown[]): string | undefined {
    for (const v of vals) {
        if (typeof v === 'string' && (v.startsWith('http://') || v.startsWith('https://'))) {
            return v;
        }
    }
    return undefined;
}

const IGNORED_VIDEO_URL_KEYS = new Set([
    'last_frame_url',
    'lastFrameUrl',
    'last_frame',
    'lastFrame',
    'first_frame_url',
    'firstFrameUrl',
    'first_frame',
    'firstFrame',
    'cover_url',
    'coverUrl',
    'thumbnail_url',
    'thumbnailUrl',
]);

/** 从对象/数组中深度查找首个 http(s) 字符串（优先常见视频 URL 字段名，跳过首尾帧/封面图字段） */
function deepFindHttpUrl(value: unknown, depth = 0): string | undefined {
    if (depth > MAX_DEEP_URL_DEPTH) return undefined;
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
        const t = value.trim();
        if (t.startsWith('http://') || t.startsWith('https://')) return t;
        return undefined;
    }
    if (Array.isArray(value)) {
        for (const item of value) {
            const u = deepFindHttpUrl(item, depth + 1);
            if (u) return u;
        }
        return undefined;
    }
    if (typeof value === 'object') {
        const o = value as Record<string, unknown>;
        const priorityKeys = [
            'video_url', 'url', 'output_url', 'download_url', 'file_url', 'play_url',
            'mp4', 'src', 'video', 'output', 'file', 'result',
        ];
        for (const k of priorityKeys) {
            if (k in o && o[k] !== undefined) {
                const u = deepFindHttpUrl(o[k], depth + 1);
                if (u) return u;
            }
        }
        for (const [k, v] of Object.entries(o)) {
            if (IGNORED_VIDEO_URL_KEYS.has(k)) continue;
            const u = deepFindHttpUrl(v, depth + 1);
            if (u) return u;
        }
    }
    return undefined;
}

function pickStatus(...vals: unknown[]): string {
    for (const v of vals) {
        if (v === undefined || v === null) continue;
        const s = String(v).trim();
        if (s !== '') return s.toLowerCase();
    }
    return '';
}

function parseProgressNumber(...vals: unknown[]): number | undefined {
    for (const v of vals) {
        if (v === undefined || v === null) continue;
        if (typeof v === 'number' && !Number.isNaN(v)) {
            if (v >= 0 && v <= 1) return Math.round(v * 100);
            if (v >= 0 && v <= 100) return Math.round(v);
        }
        const s = String(v).trim().replace(/%$/u, '');
        const n = parseFloat(s);
        if (!Number.isNaN(n)) {
            if (n >= 0 && n <= 1) return Math.round(n * 100);
            return Math.min(100, Math.round(n));
        }
    }
    return undefined;
}

const EMPTY_SUCCESS_MSG =
    '接口标记成功但未返回可播放的视频链接（output 等字段无有效 URL）。请重试或联系 API 服务商。';

/**
 * 从任务查询 JSON 解析是否完成、视频地址与错误信息。
 */
export function parseSeedanceVideoTaskPoll(raw: unknown): SeedancePollParseResult {
    const r = asRecord(raw) ?? {};
    const data = asRecord(r.data);

    const base =
        data &&
        (data.status !== undefined ||
            data.content !== undefined ||
            data.id !== undefined ||
            data.output !== undefined ||
            data.task_id !== undefined ||
            data.video_url !== undefined ||
            data.progress !== undefined)
            ? data
            : r;

    const statusStr = pickStatus(
        base.status,
        r.status,
        data?.status,
        base.task_status,
        r.task_status,
        (base as { state?: unknown }).state,
        (r as { state?: unknown }).state
    );

    const content =
        asRecord(base.content) ?? asRecord(r.content) ?? asRecord(data?.content);

    const outObj =
        typeof base.output === 'object' && base.output !== null
            ? asRecord(base.output)
            : typeof r.output === 'object' && r.output !== null
              ? asRecord(r.output)
              : typeof data?.output === 'object' && data?.output !== null
                ? asRecord(data.output)
                : null;

    const resObj = asRecord(base.result) ?? asRecord(r.result) ?? asRecord(data?.result);
    const lastFrameUrl = pickHttpUrl(
        content?.last_frame_url,
        content?.lastFrameUrl,
        base.last_frame_url,
        base.lastFrameUrl,
        r.last_frame_url,
        r.lastFrameUrl,
        data?.last_frame_url,
        data?.lastFrameUrl,
        outObj?.last_frame_url,
        outObj?.lastFrameUrl,
        resObj?.last_frame_url,
        resObj?.lastFrameUrl,
    );

    let videoUrl = pickHttpUrl(
        content?.video_url,
        content?.video,
        base.video_url,
        r.video_url,
        data?.video_url,
        base.download_url,
        r.download_url,
        data?.download_url,
        base.file_url,
        data?.file_url,
        base.play_url,
        outObj?.url,
        outObj?.video_url,
        outObj?.download_url,
        typeof base.output === 'string' ? base.output : undefined,
        typeof r.output === 'string' ? r.output : undefined,
        typeof data?.output === 'string' ? data.output : undefined,
        (base as { result?: unknown }).result,
        (r as { result?: unknown }).result
    );

    // 嵌套 result
    if (!videoUrl) {
        videoUrl = pickHttpUrl(resObj?.video_url, resObj?.url, resObj?.output, resObj?.download_url);
    }

    if (!videoUrl) {
        videoUrl = deepFindHttpUrl(base) ?? deepFindHttpUrl(data) ?? deepFindHttpUrl(r);
    }

    const errRec = asRecord(base.error) ?? asRecord(r.error) ?? asRecord(data?.error);
    const errorMsg =
        [base.fail_reason, r.fail_reason, data?.fail_reason,
            errRec?.code === 'InvalidParameter.TaskTypeMismatch' ? `${errRec.code}: ${errRec.message || ''}` : errRec?.message,
            typeof base.error === 'string' ? base.error : undefined, base.message, r.message, data?.message]
            .map((x) => (typeof x === 'string' && x.trim() ? x.trim() : ''))
            .find(Boolean) || undefined;

    if (FAILED.has(statusStr)) {
        return {
            terminal: 'failed',
            videoUrl,
            ...(lastFrameUrl ? { lastFrameUrl } : {}),
            errorMsg: formatSeedance25TaskError(errorMsg || '生成失败'),
        };
    }

    if (videoUrl) {
        if (SUCCESS.has(statusStr) || statusStr === '') {
            return { terminal: 'success', videoUrl, ...(lastFrameUrl ? { lastFrameUrl } : {}) };
        }
        if (!RUNNING.has(statusStr)) {
            return { terminal: 'success', videoUrl, ...(lastFrameUrl ? { lastFrameUrl } : {}) };
        }
        return { terminal: 'running' };
    }

    const progressNum = parseProgressNumber(
        base.progress,
        r.progress,
        data?.progress,
        (base as { percent?: unknown }).percent
    );

    // 已成功但无 URL：避免无限轮询（常见于网关 data.output 空串、或 URL 仅在嵌套字段）
    if (SUCCESS.has(statusStr)) {
        // 进度未到终局：可能仍在合成/上传，继续轮询
        if (progressNum !== undefined && progressNum < 98) {
            return { terminal: 'running' };
        }
        // 约 98%+、或未返回进度字段：仍无可用链接则判失败，避免空转
        return { terminal: 'failed', errorMsg: errorMsg || EMPTY_SUCCESS_MSG };
    }

    return { terminal: 'running' };
}
