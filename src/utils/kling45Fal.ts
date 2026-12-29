import { isReplicateModel, KLING_45_REPLICATE } from './replicate';

export const KLING_45_FAL = {
    id: 'kling-4.5-preview-fal',
    provider: 'Kling 4.5 Preview - Fal',
    modelName: 'kling/v4.5-preview',
    type: 'Video' as const,
    key: '',
    durations: Array.from({ length: 43 }, (_, i) => `${i + 3}s`),
    resolutions: ['480p', '1080p'],
    ratios: ['Auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
};

export const KLING_45_RUNWARE_ID = 'runware:klingai-video-4-5-preview';
export const KLING_45_RUNNINGHUB_ID = 'rh:2131966805225873409';
export const KLING_45_COMFLY_ID = 'kling-4.5-preview-comfly';

export function isKling45ComflyModel(model?: string | null): boolean {
    return model === KLING_45_COMFLY_ID;
}

export function isKling45Model(model?: string | null): boolean {
    return isKling45FalModel(model) || isKling45Aggregator(model) || isKling45ComflyModel(model);
}

export function kling45RequiresPrompt(model?: string | null): boolean {
    return isReplicateModel(model) || isKling45ComflyModel(model);
}

export function kling45SupportsAdaptiveDuration(model?: string | null): boolean {
    return !isReplicateModel(model);
}

export function kling45Resolutions(_model?: string | null): readonly string[] {
    return KLING_45_FAL.resolutions;
}

export function kling45Ratios(model?: string | null): readonly string[] {
    if (isReplicateModel(model)) return KLING_45_REPLICATE.ratios;
    return KLING_45_FAL.ratios;
}

export function isKling45Aggregator(model?: string | null): boolean {
    return model === KLING_45_RUNWARE_ID || model === KLING_45_RUNNINGHUB_ID || isReplicateModel(model);
}

export function kling45AllowsEndOnly(model?: string | null): boolean {
    return isKling45FalModel(model) || model === KLING_45_RUNNINGHUB_ID;
}

export const KLING_45_MODES = [
    { value: 'auto', label: '常规生产' },
    { value: 'frames', label: '首尾帧' },
    { value: 'draft', label: '草稿转高清' },
];

export function kling45Modes(model: string) {
    return isReplicateModel(model) ? KLING_45_MODES.filter(option => option.value !== 'draft') : KLING_45_MODES;
}

export function isKling45FalModel(model?: string | null): boolean {
    return model === KLING_45_FAL.id;
}

export function kling45Mode(settings: Record<string, unknown>, model = String(settings.model)) {
    return settings.kling45FalDraftMode && !isReplicateModel(model) ? 'draft' : settings.veoFramesMode ? 'frames' : 'auto';
}

export function kling45Params(settings: Record<string, unknown>, model = String(settings.model)) {
    const noAdaptive = !kling45SupportsAdaptiveDuration(model);
    const raw = String(settings.duration ?? '').trim().replace(/s$/i, '');
    const duration = !noAdaptive && (raw === '自适应' || raw === '-1') ? '自适应'
        : KLING_45_FAL.durations.includes(`${raw}s`) ? `${raw}s` : noAdaptive ? '5s' : '10s';
    const resolution = /^480p?$/i.test(String(settings.resolution || '').trim()) ? '480p' : '1080p';
    const ratio = kling45Ratios(model).find(r => r.toLowerCase() === String(settings.ratio).toLowerCase()) || '16:9';
    return { duration, resolution, ratio };
}
