import { flowImageOptions, isFlowWebModel } from '../../config/flowWebModels';
import type { ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import type { ApiConfig } from '../../config/api.types';
import type { BotProfile } from './studioBots';

export type BotMediaPatch = Partial<Pick<BotProfile, 'imageModelId' | 'videoModelId' | 'imageRatio' | 'imageQuality' | 'imageResolution' | 'imageBackground' | 'imageModeration' | 'geminiImageFormat' | 'imageReasoningEffort' | 'videoReasoningEffort' | 'videoRatio' | 'musicPrefs' | 'imagePlatformGroup' | 'videoPlatformGroup' | 'videoDuration' | 'videoResolution'>>;
import { RATIOS } from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { studioGenerationOptions } from './studioGeneration';

export function normalizeBotFlowPrefs(prefs: ChatAgentGenPrefs): ChatAgentGenPrefs {
    if (prefs.auto || !prefs.modelId || !isFlowWebModel(prefs.modelId)) return prefs;
    const image = flowImageOptions(prefs.modelId, prefs);
    return image
        ? { ...prefs, platformGroup: undefined, ratio: image.ratio, resolvedRatio: image.ratio, resolution: image.size }
        : { ...prefs, platformGroup: undefined };
}

export const BOT_AI = '智能';

export function isBotAdaptive(value?: string) {
    return value === 'Auto' || value === 'auto' || value === '自适应' || value === '-1';
}

export function botValueLabel(value?: string) {
    if (!value || value === BOT_AI) return 'AI控制';
    if (isBotAdaptive(value)) return '自适应';
    return value;
}

export function botParamOptions(values: string[], adaptive: string, current?: string) {
    const rest = values.filter(value => value && value !== BOT_AI && !isBotAdaptive(value));
    const options = [BOT_AI, adaptive, ...rest.filter((value, index) => rest.indexOf(value) === index && value !== adaptive)];
    if (current && current !== BOT_AI && !isBotAdaptive(current) && !options.includes(current)) options.push(current);
    return options;
}

export function imageParamChoices(model?: ApiConfig) {
    const options = model ? studioGenerationOptions(model) : { ratios: [...RATIOS], resolutions: ['1K', '2K', '4K'] };
    return {
        ratios: botParamOptions(options.ratios, 'Auto'),
        resolutions: botParamOptions(options.resolutions, 'Auto'),
    };
}

export function videoParamChoices(model: ApiConfig | undefined, resolution?: string, duration?: string) {
    if (!model) {
        return {
            durations: botParamOptions(['5s', '10s', '15s'], '自适应'),
            resolutions: botParamOptions(['720P', '1080P'], 'Auto'),
            showDuration: true,
            showResolution: true,
        };
    }
    const concrete = (value?: string) => value && value !== BOT_AI && !isBotAdaptive(value) ? value : '';
    const params = resolveVideoToolbarParamOptions(model.id, { resolution: concrete(resolution), duration: concrete(duration) });
    const studio = studioGenerationOptions(model);
    return {
        durations: botParamOptions(params.durationOptions.length ? params.durationOptions : studio.durations, '自适应'),
        resolutions: botParamOptions(params.resolutionOptions.length ? params.resolutionOptions : studio.resolutions, 'Auto'),
        showDuration: params.showDurationSection,
        showResolution: params.showResolutionSection,
    };
}
