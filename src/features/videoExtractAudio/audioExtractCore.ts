export const AUDIO_BASE_NAME = 'extracted_audio';
export const PREFERRED_AUDIO_CODEC = 'mp3' as const;
export const FALLBACK_AUDIO_CODEC = 'pcm-s16' as const;
export const AUDIO_BITRATE = 192_000;
export const AUDIO_BITRATE_KBPS = 192;

export const ERR_NO_AUDIO_TRACK = '该视频没有音频轨道';
export const ERR_EMPTY_SOURCE = '源视频地址为空';
export const ERR_NO_NODE_FACTORY = '无法创建节点';
export const ERR_UPLOAD_FAILED = '音频上传失败';
export const ERR_EXTRACT_FAILED = '提取音频失败';
export const MSG_EXTRACTING = '正在提取音频...';
export const MSG_SAVING = '正在保存音频...';
export const MSG_SUCCESS = '音频提取成功，已添加为新节点';

export const SOURCE_VIDEO_EXTRACT_AUDIO = 'video_extract_audio';
export const AUDIO_NODE_SIZE = { width: 444, height: 250 } as const;

export type AudioOutputSpec = {
    codec: typeof PREFERRED_AUDIO_CODEC | typeof FALLBACK_AUDIO_CODEC;
    ext: 'mp3' | 'wav';
    mime: 'audio/mpeg' | 'audio/wav';
    bitrate: number | null;
};

export const AUDIO_OUTPUT_SPECS: readonly AudioOutputSpec[] = Object.freeze([
    Object.freeze({
        codec: PREFERRED_AUDIO_CODEC,
        ext: 'mp3',
        mime: 'audio/mpeg',
        bitrate: AUDIO_BITRATE,
    }),
    Object.freeze({
        codec: FALLBACK_AUDIO_CODEC,
        ext: 'wav',
        mime: 'audio/wav',
        bitrate: null,
    }),
]);

export function selectAudioOutput(canEncodeMp3: boolean): AudioOutputSpec {
    return canEncodeMp3 ? AUDIO_OUTPUT_SPECS[0] : AUDIO_OUTPUT_SPECS[1];
}

export function buildAudioFilename(spec: Pick<AudioOutputSpec, 'ext'> | string, baseName = AUDIO_BASE_NAME): string {
    const ext = typeof spec === 'string' ? spec : spec.ext;
    return `${baseName}.${ext}`;
}

export function checkExtractPrecondition(probe: { hasAudioTrack?: boolean } | null | undefined): string | null {
    if (!probe || probe.hasAudioTrack !== true) return ERR_NO_AUDIO_TRACK;
    return null;
}

export function clampExtractRange(start: number, end: number, total: number): { start: number; end: number } {
    const duration = Number.isFinite(total) && total > 0 ? total : 0;
    if (!(duration > 0)) {
        const safeStart = Math.max(0, Number.isFinite(start) ? start : 0);
        const safeEnd = Math.max(safeStart + 0.02, Number.isFinite(end) ? end : safeStart + 0.02);
        return { start: safeStart, end: safeEnd };
    }
    const nextStart = Math.max(0, Math.min(Number.isFinite(start) ? start : 0, Math.max(0, duration - 0.02)));
    const nextEnd = Math.max(nextStart + 0.02, Math.min(Number.isFinite(end) ? end : duration, duration));
    return { start: nextStart, end: nextEnd };
}

export function toFriendlyExtractError(error: unknown, url = '', fallback = ERR_EXTRACT_FAILED): string {
    if (error && typeof error === 'object' && (error as { cancelled?: boolean }).cancelled) {
        return '已取消提取音频';
    }
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    if (message.includes(ERR_NO_AUDIO_TRACK) || message.includes('Audio:')) return ERR_NO_AUDIO_TRACK;
    if (!message) return fallback;
    const host = (() => {
        try {
            return url ? new URL(url).host : '';
        } catch {
            return '';
        }
    })();
    const suffix = host ? `（来源：${host}）` : '';
    const name = error instanceof Error ? error.name : '';
    const status = typeof (error as { status?: number })?.status === 'number' ? (error as { status: number }).status : 0;
    if (name === 'AbortError' || message.includes('timeout') || message.includes('超时')) {
        return `源视频下载超时：网络长时间无响应，请重试${suffix}`;
    }
    if (status > 0) {
        return `源视频下载失败：服务器返回 ${status}，素材可能已失效或无访问权限${suffix}`;
    }
    const networkLike = name === 'TypeError' || /network|fetch|cors|跨域|failed to fetch/i.test(message);
    if (networkLike && /^http:\/\//i.test(url) && typeof location !== 'undefined' && location.protocol === 'https:') {
        return `源视频下载失败：素材地址是 http，被浏览器按不安全内容拦截${suffix}`;
    }
    if (networkLike && typeof navigator !== 'undefined' && navigator.onLine === false) {
        return `源视频下载失败：网络已断开，请恢复网络后重试${suffix}`;
    }
    if (networkLike) {
        return `源视频下载失败：网络中断或请求被跨域策略/拦截插件阻止，请重试或更换网络${suffix}`;
    }
    return message || fallback;
}
