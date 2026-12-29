/** Sand AI MAGI-2（Soon POST /sand-ai/v1/magi-2/{text-to-video|image-to-video|reference-to-video}） */

export const SAND_AI_MAGI2_MODEL_ID = 'sand-ai-magi-2';
export const SAND_AI_MAGI2_API_MODEL = 'sand-ai/magi-2';
export const SAND_AI_MAGI2_BASE_URL = 'https://api.soonstudio.ai';

export const SAND_AI_MAGI2_RATIOS = ['Auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] as const;
export const SAND_AI_MAGI2_RESOLUTIONS = ['1080p'] as const;
export const SAND_AI_MAGI2_DEFAULT_DURATION = '5s';
export const SAND_AI_MAGI2_DURATION_PRESETS = ['5s', '10s', '15s', '20s', '30s'] as const;
export const SAND_AI_MAGI2_DURATIONS: string[] = Array.from({ length: 27 }, (_, index) => `${index + 4}s`);

export const SAND_AI_MAGI2_MAX_IMAGES = 10;
export const SAND_AI_MAGI2_MAX_VIDEOS = 5;
export const SAND_AI_MAGI2_MAX_AUDIOS = 5;

export type SandAiMagi2Mode = 'text' | 'frames' | 'reference';

export const SAND_AI_MAGI2_MODES: Array<{ value: SandAiMagi2Mode; label: string }> = [
    { value: 'text', label: '文生视频' },
    { value: 'frames', label: '首尾帧' },
    { value: 'reference', label: '全能参考' },
];

export function isSandAiMagi2Model(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SAND_AI_MAGI2_MODEL_ID;
}

export function sandAiMagi2Mode(settings?: Record<string, unknown> | null): SandAiMagi2Mode {
    const explicit = String(settings?.sandAiMagi2Mode || '').trim();
    if (explicit === 'text' || explicit === 'frames' || explicit === 'reference') {
        return explicit;
    }
    if (settings?.veoFramesMode) return 'frames';
    return 'reference';
}

export function clampSandAiMagi2Duration(raw: string | number | undefined): number {
    const seconds = Number.parseInt(String(raw ?? '').replace(/s$/i, '').trim(), 10);
    if (!Number.isFinite(seconds)) return 5;
    return Math.min(30, Math.max(4, seconds));
}

export function resolveSandAiMagi2AspectRatio(raw: string | undefined): string | undefined {
    const value = String(raw || '').trim();
    if (!value || value === 'Auto' || value.toLowerCase() === 'auto') return undefined;
    if ((SAND_AI_MAGI2_RATIOS as readonly string[]).includes(value)) return value;
    return undefined;
}
