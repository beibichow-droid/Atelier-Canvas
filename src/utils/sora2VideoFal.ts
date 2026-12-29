/** Sora 2 / Sora 2 Pro - Fal（Comfly /fal → fal-ai/sora-2*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import { getFalPrefix } from './falComflyApi';

export const SORA_2_FAL_MODEL_ID = 'sora-2-fal';
export const SORA_2_PRO_FAL_MODEL_ID = 'sora-2-pro-fal';

export const SORA_2_FAL_DURATIONS = ['4s', '8s', '12s', '16s', '20s'] as const;
export const SORA_2_FAL_RATIOS = ['Auto', '16:9', '9:16'] as const;

export const SORA_2_FAL_CHARACTERS_PATH = 'fal-ai/sora-2/characters';

const SORA_FAL_IDS = new Set([SORA_2_FAL_MODEL_ID, SORA_2_PRO_FAL_MODEL_ID]);

export type Sora2FalMode = 't2v' | 'i2v';

export function isSora2VideoFalModel(modelId: string | undefined | null): boolean {
    return SORA_FAL_IDS.has(String(modelId || '').trim());
}

export function isSora2ProFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SORA_2_PRO_FAL_MODEL_ID;
}

export function apiPathForSora2Fal(mode: Sora2FalMode, isPro: boolean): string {
    const base = isPro ? 'fal-ai/sora-2' : 'fal-ai/sora-2';
    if (mode === 'i2v') {
        return isPro ? `${base}/image-to-video/pro` : `${base}/image-to-video`;
    }
    return isPro ? `${base}/text-to-video/pro` : `${base}/text-to-video`;
}

export function getDefaultSora2FalCharacterEndpoint(baseUrl: string): string {
    return `${getFalPrefix(baseUrl)}/${SORA_2_FAL_CHARACTERS_PATH}`;
}

export function normalizeSora2FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!SORA_2_FAL_RATIOS.includes(ratio as (typeof SORA_2_FAL_RATIOS)[number])) {
        settings.ratio = 'Auto';
    }
    const dur = String(settings.duration || '8s').trim();
    settings.duration = (SORA_2_FAL_DURATIONS as readonly string[]).includes(dur) ? dur : '8s';
    if (isSora2ProFalModel(String(settings.model || ''))) {
        const res = String(settings.resolution || '1080p').trim().toLowerCase();
        if (res.includes('true')) settings.resolution = 'true_1080p';
        else if (res.includes('1080')) settings.resolution = '1080p';
        else settings.resolution = '720p';
    }
}

export function resolveSora2FalAspectRatio(ratio: string | undefined, mode: Sora2FalMode): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return mode === 'i2v' ? 'auto' : '16:9';
    }
    if (r === '16:9' || r === '9:16') return r;
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        return rw / rh > 1 ? '16:9' : '9:16';
    }
    return mode === 'i2v' ? 'auto' : '16:9';
}

/** UI 时长 → Fal duration（整数秒） */
export function resolveSora2FalDuration(duration: string | undefined): 4 | 8 | 12 | 16 | 20 {
    const dur = String(duration || '8s').trim();
    const n = parseInt(dur, 10);
    if (n === 4 || n === 8 || n === 12 || n === 16 || n === 20) return n;
    if (n <= 4) return 4;
    if (n <= 8) return 8;
    if (n <= 12) return 12;
    if (n <= 16) return 16;
    return 20;
}

export function resolveSora2FalResolution(
    resolution: string | undefined,
    isPro: boolean,
    isHd: boolean,
): string {
    if (isPro) {
        if (isHd) return 'true_1080p';
        const res = String(resolution || '1080p').trim().toLowerCase();
        if (res.includes('true')) return 'true_1080p';
        if (res.includes('1080')) return '1080p';
        return '1080p';
    }
    const res = String(resolution || 'auto').trim().toLowerCase();
    if (res.includes('720')) return '720p';
    return 'auto';
}

export type SoraCharacterRef = { id: string; name: string };

/** 从提示词 @角色名 解析 Fal character_ids（最多 2 个） */
export function resolveSora2FalCharacterIds(
    prompt: string,
    library: SoraCharacterRef[],
    legacyCharacterId?: string,
): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();

    const add = (id: string | undefined) => {
        const v = String(id || '').trim();
        if (!v || seen.has(v)) return;
        seen.add(v);
        ids.push(v);
    };

    if (legacyCharacterId) add(legacyCharacterId);

    const tagRe = /@([^\s@]+)/g;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(prompt)) && ids.length < 2) {
        const tagName = m[1];
        const hit = library.find((c) => c.name === tagName);
        if (hit) add(hit.id);
    }

    return ids.slice(0, 2);
}

export { resolveGptImage2FalImageUrls as resolveSora2FalImageUrls };
