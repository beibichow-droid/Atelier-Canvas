/** Grok3 Video - Fal（xai/grok-imagine-video，对应画布 grok-3-fal） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GROK_3_VIDEO_FAL_MODEL_ID = 'grok-3-fal';

/** Fal xai/grok-imagine-video 支持的 aspect_ratio（与官方文档一致） */
export const GROK_3_VIDEO_FAL_RATIOS = [
    'Auto',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '1:1',
] as const;

/** Fal xai/grok-imagine-video：duration 1–15s（t2v/i2v）；r2v 另由 clamp 限制为 1–10 */
export const GROK_3_VIDEO_FAL_DURATIONS: string[] = Array.from({ length: 15 }, (_, i) => `${i + 1}s`);

export const GROK_3_VIDEO_FAL_T2V_PATH = 'xai/grok-imagine-video/text-to-video';
export const GROK_3_VIDEO_FAL_I2V_PATH = 'xai/grok-imagine-video/image-to-video';
export const GROK_3_VIDEO_FAL_R2V_PATH = 'xai/grok-imagine-video/reference-to-video';

export type Grok3VideoFalMode = 't2v' | 'i2v' | 'r2v';

const ASPECT_MATCH_EPS = 0.02;

export function isGrok3VideoFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_3_VIDEO_FAL_MODEL_ID;
}

export function normalizeGrok3VideoFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!GROK_3_VIDEO_FAL_RATIOS.includes(ratio as (typeof GROK_3_VIDEO_FAL_RATIOS)[number])) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || '720p').trim().toLowerCase();
    settings.resolution = res.includes('480') ? '480p' : '720p';
    const durRaw = String(settings.duration || '6s').trim();
    const sec = parseInt(durRaw, 10);
    if (!Number.isFinite(sec) || sec < 1 || sec > 15) {
        settings.duration = '6s';
    } else {
        settings.duration = `${sec}s`;
    }
}

export function resolveGrok3VideoFalMode(refImageCount: number): Grok3VideoFalMode {
    if (refImageCount >= 2) return 'r2v';
    if (refImageCount === 1) return 'i2v';
    return 't2v';
}

export function apiPathForGrok3VideoFalMode(mode: Grok3VideoFalMode): string {
    switch (mode) {
        case 'i2v':
            return GROK_3_VIDEO_FAL_I2V_PATH;
        case 'r2v':
            return GROK_3_VIDEO_FAL_R2V_PATH;
        default:
            return GROK_3_VIDEO_FAL_T2V_PATH;
    }
}

/** 画布 @img1 / @1 / @图片1 → Fal reference-to-video 的 @Image1 */
export function convertGrokPromptToFalReference(prompt: string): string {
    return String(prompt || '')
        .replace(/@img(\d+)/gi, '@Image$1')
        .replace(/@图片(\d+)/g, '@Image$1')
        .replace(/@(\d+)/g, '@Image$1');
}

export function clampGrok3VideoFalDuration(mode: Grok3VideoFalMode, durationSec: number): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n) || n < 1) return mode === 'r2v' ? 8 : 6;
    if (mode === 'r2v') return Math.min(10, Math.max(1, n));
    return Math.min(15, Math.max(1, n));
}

function ratioToAspect(ratio: string): number | null {
    const r = String(ratio || '').trim().replace(/\s/g, '');
    const map: Record<string, number> = {
        '16:9': 16 / 9,
        '9:16': 9 / 16,
        '4:3': 4 / 3,
        '3:4': 3 / 4,
        '3:2': 3 / 2,
        '2:3': 2 / 3,
        '1:1': 1,
        '21:9': 21 / 9,
    };
    if (map[r] != null) return map[r];
    const m = r.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const w = Number(m[1]);
    const h = Number(m[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || h <= 0) return null;
    return w / h;
}

function aspectsNearlyEqual(a: number, b: number): boolean {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return false;
    return Math.abs(a / b - 1) <= ASPECT_MATCH_EPS;
}

/**
 * 将参考图 letterbox 到目标比例（黑边填充，不拉伸）。
 *
 * Fal image-to-video 在参考图比例与 aspect_ratio 不一致时会强行拉伸填满画幅。
 */
export function letterboxImageToAspectRatio(imageUrl: string, targetRatio: string): Promise<string> {
    const targetAspect = ratioToAspect(targetRatio);
    if (targetAspect == null) return Promise.resolve(imageUrl);

    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            const origW = img.naturalWidth;
            const origH = img.naturalHeight;
            if (origW <= 0 || origH <= 0) {
                reject(new Error('参考图尺寸无效'));
                return;
            }
            const srcAspect = origW / origH;
            if (aspectsNearlyEqual(srcAspect, targetAspect)) {
                resolve(imageUrl);
                return;
            }

            let targetW = Math.max(origW, Math.ceil(origH * targetAspect));
            let targetH = Math.max(origH, Math.ceil(origW / targetAspect));
            if (targetW / targetH > targetAspect) {
                targetH = Math.round(targetW / targetAspect);
            } else if (targetW / targetH < targetAspect) {
                targetW = Math.round(targetH * targetAspect);
            }

            const scale = Math.min(targetW / origW, targetH / origH);
            const drawW = Math.round(origW * scale);
            const drawH = Math.round(origH * scale);
            const offsetX = Math.round((targetW - drawW) / 2);
            const offsetY = Math.round((targetH - drawH) / 2);

            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('无法创建画布'));
                return;
            }
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
            resolve(canvas.toDataURL('image/jpeg', 0.92));
        };
        img.onerror = () => reject(new Error('参考图加载失败，无法适配画幅'));
        img.src = imageUrl;
    });
}

/** UI 比例 → Fal aspect_ratio */
export function resolveGrok3VideoFalAspectRatio(
    ratio: string | undefined,
    mode: Grok3VideoFalMode,
): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        if (mode === 'i2v') return 'auto';
        return '16:9';
    }
    const aspect = ratioToAspect(r);
    if (aspect == null) return mode === 'i2v' ? 'auto' : '16:9';
    const allowed = ['16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '1:1'];
    if (allowed.includes(r)) return r;
    return aspect > 1 ? '16:9' : '9:16';
}

export function resolveGrok3VideoFalResolution(resolution: string | undefined): '480p' | '720p' {
    const res = String(resolution || '720p').trim().toLowerCase();
    return res.includes('480') ? '480p' : '720p';
}

/** 提示词补充：强调目标画幅、禁止拉伸（参考图已 letterbox 时作双保险） */
export function appendGrok3VideoFalAspectPrompt(prompt: string, aspectRatio: string): string {
    const ar = String(aspectRatio || '').trim();
    if (!ar || ar === 'auto') return String(prompt || '').trim();
    const p = String(prompt || '').trim();
    if (p.includes(ar) && /比例|画幅|竖屏|横屏|9:16|16:9/.test(p)) return p;
    const orient = ar === '9:16' || ar === '2:3' || ar === '3:4' ? '竖屏' : ar === '16:9' || ar === '4:3' || ar === '3:2' ? '横屏' : '';
    const hint = `【画幅 ${ar}${orient ? ` ${orient}` : ''}】保持人物与场景自然比例，禁止横向或纵向拉伸变形。`;
    return p ? `${p}\n\n${hint}` : hint;
}

/** 是否需要将参考图预处理为目标画幅（i2v/r2v 且用户指定了非 Auto 比例） */
export function shouldFitGrok3VideoFalReferenceImages(
    ratio: string | undefined,
    mode: Grok3VideoFalMode,
): boolean {
    if (mode === 't2v') return false;
    const r = String(ratio || 'Auto').trim();
    return !!r && r !== 'Auto' && r.toLowerCase() !== 'auto';
}

/**
 * 解析参考图 URL；当目标画幅与参考图不一致时，先 letterbox 再提交 Fal，避免 API 拉伸变形。
 */
export async function resolveGrok3VideoFalImageUrls(
    refImages: string[],
    options?: { targetAspectRatio?: string; mode?: Grok3VideoFalMode },
): Promise<string[]> {
    const base = await resolveGptImage2FalImageUrls(refImages);
    const mode = options?.mode ?? 'i2v';
    const targetRatio = options?.targetAspectRatio ?? 'Auto';
    if (!shouldFitGrok3VideoFalReferenceImages(targetRatio, mode)) {
        return base;
    }
    const falAspect = resolveGrok3VideoFalAspectRatio(targetRatio, mode);
    if (!falAspect || falAspect === 'auto') return base;

    const fitted: string[] = [];
    for (const url of base) {
        try {
            fitted.push(await letterboxImageToAspectRatio(url, falAspect));
        } catch (e) {
            console.warn('[Grok3 Video Fal] 参考图画幅适配失败，使用原图:', e);
            fitted.push(url);
        }
    }
    if (fitted.length > 0) {
        console.log(
            `[Grok3 Video Fal] 已将 ${fitted.length} 张参考图 letterbox 到 ${falAspect}，避免 Fal 拉伸变形`,
        );
    }
    return fitted;
}

