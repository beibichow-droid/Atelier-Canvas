/**
 * Seedance 参考视频规格（2.0 / 2.5）。
 * 生成时校验时长、格式、分辨率、像素、大小、帧率；读不到的时长跳过，避免 CORS 误拦。
 */

export const SEEDANCE_COMPLIANCE_MAX_FILE_BYTES = 200 * 1024 * 1024;
export const SEEDANCE_COMPLIANCE_MIN_PIXELS = 409600;
/** 火山 Seedance 2.5 官方规格：3326 × 2494。 */
export const SEEDANCE_COMPLIANCE_MAX_PIXELS = 8295044;
export const SEEDANCE_COMPLIANCE_MIN_EDGE = 300;
export const SEEDANCE_COMPLIANCE_MAX_EDGE = 6000;
export const SEEDANCE_COMPLIANCE_MIN_RATIO = 0.4;
export const SEEDANCE_COMPLIANCE_MAX_RATIO = 2.5;
export const SEEDANCE_COMPLIANCE_MIN_FPS = 24;
export const SEEDANCE_COMPLIANCE_MAX_FPS = 60;

export type SeedanceComplianceVersion = '2.0' | '2.5';

export type SeedanceComplianceSpec = {
    versionLabel: SeedanceComplianceVersion;
    maxVideos: number;
    maxVideoDuration: number;
    maxTotalVideoDuration: number;
    maxOutputDuration: number;
};

export type SeedanceComplianceVideo = {
    duration?: number | null;
    width?: number | null;
    height?: number | null;
    fileSize?: number | null;
    fps?: number | null;
    mimeType?: string | null;
    url?: string | null;
    label?: string | null;
};

const SPEC_25: SeedanceComplianceSpec = {
    versionLabel: '2.5',
    maxVideos: 10,
    maxVideoDuration: 30,
    maxTotalVideoDuration: 30.2,
    maxOutputDuration: 30,
};

const SPEC_20: SeedanceComplianceSpec = {
    versionLabel: '2.0',
    maxVideos: 3,
    maxVideoDuration: 15,
    maxTotalVideoDuration: 15,
    maxOutputDuration: 15,
};

/** Ku：无效数值 → null，规则跳过而不是误判 */
export function parseSeedanceComplianceNumber(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' && value.trim()) {
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

/**
 * 格式判定：MIME 存在就短路（不看 URL）。
 * MIME 为空才看内部资源 / 后缀 / 解析失败放行。
 */
export function isSeedanceAllowedVideoFormat(video: {
    mimeType?: string | null;
    url?: string | null;
}): boolean {
    const mime = String(video.mimeType ?? '').trim().toLowerCase();
    if (mime) return mime === 'video/mp4' || mime === 'video/quicktime';
    const url = String(video.url ?? '').trim();
    if (!url || url.startsWith('asset://')) return true;
    try {
        const path = new URL(url, 'https://seedance.invalid').pathname.toLowerCase();
        return !/\.[a-z0-9]+$/.test(path) || path.endsWith('.mp4') || path.endsWith('.mov');
    } catch {
        return true;
    }
}

export function getSeedanceComplianceSpecByVersion(
    version: SeedanceComplianceVersion,
): SeedanceComplianceSpec {
    return version === '2.5' ? SPEC_25 : SPEC_20;
}

function videoIndexLabel(video: SeedanceComplianceVideo, index: number): string {
    const name = String(video.label || '').trim();
    const base = `第 ${index + 1} 个参考视频`;
    return name ? `${base}「${name}」` : base;
}

/**
 * 客户端 11 条规则。
 * 返回 null = 通过；string = 直接展示给用户的错误。
 */
export function validateSeedanceRefVideos(opts: {
    spec: SeedanceComplianceSpec;
    videos: SeedanceComplianceVideo[];
    mode?: string | null;
    /** 生成门禁：读不到时长则跳过该条时长规则（CORS），不误拦 */
    skipUnreadDuration?: boolean;
    minPixels?: number;
}): string | null {
    const spec = opts.spec;
    const videos = Array.isArray(opts.videos) ? opts.videos : [];
    if (videos.length === 0) return null;

    if (videos.length > spec.maxVideos) {
        return `Seedance ${spec.versionLabel} 最多支持 ${spec.maxVideos} 个参考视频`;
    }

    let total = 0;
    for (let i = 0; i < videos.length; i += 1) {
        const video = videos[i];
        const label = videoIndexLabel(video, i);
        const duration = parseSeedanceComplianceNumber(video.duration);

        if (duration === null) {
            if (opts.skipUnreadDuration) {
                /* 仍检查格式 / 分辨率 / 大小 / 帧率 */
            } else {
                return `${label}的时长尚未读取完成，请稍候再试`;
            }
        } else {
            if (duration < 2 || duration > spec.maxVideoDuration) {
                return `${label}时长需在 2-${spec.maxVideoDuration} 秒内`;
            }
            if (
                spec.versionLabel === '2.5' &&
                (opts.mode === 'edit' || opts.mode === 'auto') &&
                duration < 4
            ) {
                return opts.mode === 'auto'
                    ? 'Seedance 2.5 全能参考会自动识别编辑任务，请使用 4-30 秒视频；2-4 秒短视频请选「参考生成」'
                    : 'Seedance 2.5 待编辑视频时长需在 4-30 秒内';
            }
            total += duration;
        }

        if (!isSeedanceAllowedVideoFormat(video)) {
            return `${label}仅支持 MP4 或 MOV 格式`;
        }

        const width = parseSeedanceComplianceNumber(video.width);
        const height = parseSeedanceComplianceNumber(video.height);
        if (width !== null && height !== null) {
            const ratio = width / height;
            const pixels = width * height;
            if (
                width < SEEDANCE_COMPLIANCE_MIN_EDGE ||
                width > SEEDANCE_COMPLIANCE_MAX_EDGE ||
                height < SEEDANCE_COMPLIANCE_MIN_EDGE ||
                height > SEEDANCE_COMPLIANCE_MAX_EDGE
            ) {
                return `${label}的宽高需在 300-6000 像素内`;
            }
            if (ratio < SEEDANCE_COMPLIANCE_MIN_RATIO || ratio > SEEDANCE_COMPLIANCE_MAX_RATIO) {
                return `${label}的宽高比需在 0.4-2.5 之间`;
            }
            const minPixels = opts.minPixels ?? (spec.versionLabel === '2.5' ? 407696 : SEEDANCE_COMPLIANCE_MIN_PIXELS);
            if (pixels < minPixels || pixels > SEEDANCE_COMPLIANCE_MAX_PIXELS) {
                return `${label}的总像素需在 ${minPixels}-${SEEDANCE_COMPLIANCE_MAX_PIXELS} 之间`;
            }
        }

        const fileSize = parseSeedanceComplianceNumber(video.fileSize);
        if (fileSize !== null && fileSize > SEEDANCE_COMPLIANCE_MAX_FILE_BYTES) {
            return `${label}不能超过 200 MB`;
        }

        const fps = parseSeedanceComplianceNumber(video.fps);
        if (
            fps !== null &&
            (fps < SEEDANCE_COMPLIANCE_MIN_FPS || fps > SEEDANCE_COMPLIANCE_MAX_FPS)
        ) {
            return `${label}帧率需在 24-60 FPS 之间`;
        }
    }

    return total > spec.maxTotalVideoDuration + 0.001
        ? `Seedance ${spec.versionLabel} 的参考视频总时长不能超过 ${spec.maxTotalVideoDuration} 秒`
        : null;
}
