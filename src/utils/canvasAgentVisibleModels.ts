import { getModelProviderDisplayLabel } from '../config/api.constants';
import type { ApiConfig } from '../config/api.types';
import { canvasAgentModelCapabilities } from './canvasAgentModelCapabilities';
import { canvasAgentModelChannel } from './canvasAgentModelSelection';
import { getRunwareSendPlatform } from './runwareSoon';
import { getOpenRouterSendPlatform } from './openRouterSoon';

function buildVisibleModel(c: ApiConfig) {
    return {
        id: c.id,
        type: c.type,
        provider: getModelProviderDisplayLabel(c.provider),
        modelName: c.modelName,
        ...canvasAgentModelChannel(c),
        ...(c.type === 'Image' ? { imageCapabilities: { ...canvasAgentModelCapabilities(c.id),
            ...(c.resolutions?.length ? { resolutions: c.resolutions } : {}) } } : {}),
    };
}

export type CanvasAgentVisibleModel = ReturnType<typeof buildVisibleModel>;

/** Fields that feed buildVisibleModel; url / isCustom / apiProviderId decide the channel. */
type ModelFields = readonly unknown[];
function modelFields(config: ApiConfig): ModelFields {
    const c = config as ApiConfig & { url?: string; isCustom?: boolean; apiProviderId?: string };
    // resolutions is joined so in-place array edits are still detected.
    return [c.id, c.type, c.provider, c.modelName, String(c.resolutions ?? ''), c.url, c.isCustom, c.apiProviderId];
}
function matchesModelFields(config: ApiConfig, fields: ModelFields): boolean {
    const c = config as ApiConfig & { url?: string; isCustom?: boolean; apiProviderId?: string };
    return (
        fields[0] === c.id &&
        fields[1] === c.type &&
        fields[2] === c.provider &&
        fields[3] === c.modelName &&
        fields[4] === String(c.resolutions ?? '') &&
        fields[5] === c.url &&
        fields[6] === c.isCustom &&
        fields[7] === c.apiProviderId
    );
}

type Entry = { platforms: string; configs: ApiConfig[]; fields: ModelFields[]; models: CanvasAgentVisibleModel[] };
const cache = new WeakMap<readonly ApiConfig[], Entry>();

/**
 * Channel resolution for 1000+ models costs ~10ms and used to run on every snapshot rebuild.
 * Configs can be edited in place, so the array reference alone is not a safe identity: compare
 * the fields that feed each entry (cheap ===) and the Runware/OpenRouter send platforms, and
 * rebuild only when one of them changed. Returns the same array while nothing changed, so
 * callers may compare results by reference.
 */
export function buildCanvasAgentVisibleModels(configs: readonly ApiConfig[]): CanvasAgentVisibleModel[] {
    const platforms = `${getRunwareSendPlatform()}|${getOpenRouterSendPlatform()}`;
    const cached = cache.get(configs);
    if (cached && cached.platforms === platforms && cached.fields.length === configs.length) {
        let same = true;
        for (let i = 0; i < configs.length; i += 1) {
            if (cached.configs[i] !== configs[i] || !matchesModelFields(configs[i], cached.fields[i])) {
                same = false;
                break;
            }
        }
        if (same) return cached.models;
    }
    const fields = configs.map(modelFields);
    const models = configs.map(buildVisibleModel);
    cache.set(configs, { platforms, configs: [...configs], fields, models });
    return models;
}
