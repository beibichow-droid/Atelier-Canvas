import { isReplicateModel } from './replicate';
import { isRunwareModel } from './runwareSoon';
import { isRunningHubModel } from './runningHubApi';
import { isMetasoModel, DEFAULT_API_CONFIGS, isOfficialChannelModelDisplay, isSeedance26SdolsModel } from '../config/api.constants';
import { isCodexChatModel } from './codexChat';
import { isAntigravityModel } from '../config/antigravityModels';
import { geminiMediaMode, geminiWebMode } from '../config/geminiWebModels';
import { GEMINI_WEB_MUSIC_MODEL } from '../config/geminiWebMusic';
import { isFlowWebModel } from '../config/flowWebModels';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isOpenAiOfficialModel } from '../config/openAiOfficialModels';
import { isGoogleOfficialModel } from '../config/googleOfficialModels';
import { isGrokVoiceFalModel } from './grokVoiceFal';
import { isJimengCliModel } from './jimengCliUrl';
import { isJimengCliAudioModel } from './jimengCliAudio';
import { isFalCanvasModelId } from './platformFalPricing';
import { isTripo3dFalModel } from './tripo3dFal';
import { isKlingComflyModel } from '../config/klingOfficial';
import { KLING_40_MODEL_ID } from './kling40Model';
import { SEEDANCE_26_FLASH_SOON_MODEL_ID, SEEDANCE_26_SOON_MODEL_ID } from './seedance26Soon';
import { SEED_AUDIO_SOON_MODEL_ID } from './seedAudioSoon';
import { isSoonGatewayOnlyGenModel } from './gptImage26SoonIds';

export type ModelChannelId = 'metaso' | 'custom' | 'platform' | 'fal' | 'official' | 'jimengCli' | 'codex' | 'gemini-web' | 'antigravity' | 'openai' | 'google' | 'openrouter' | 'runware' | 'runninghub' | 'replicate' | 'flow-web';
export type GenModelChannelId = 'metaso' | 'custom' | 'platform' | 'fal' | 'openai' | 'google' | 'openrouter' | 'runware' | 'runninghub' | 'replicate' | 'official' | 'jimengCli' | 'flow-web' | 'gemini-web';
export type ChatModelChannelId = 'custom' | 'platform' | 'codex' | 'gemini-web' | 'antigravity' | 'official' | 'openai' | 'google' | 'openrouter' | 'runware' | 'runninghub';
export type AudioModelChannelId = 'custom' | 'platform' | 'gemini-web' | 'fal' | 'official' | 'jimengCli' | 'runware' | 'runninghub';

export type ModelChannelTab<T extends string = ModelChannelId> = {
    id: T;
    label: string;
};

export type GenModelChannelConfig = {
    id?: string;
    provider?: string;
    url?: string;
    isCustom?: boolean;
    apiProviderId?: string;
};

export const DEFAULT_GEN_MODEL_CHANNEL: GenModelChannelId = 'platform';
export const DEFAULT_CHAT_MODEL_CHANNEL: ChatModelChannelId = 'platform';
export const DEFAULT_AUDIO_MODEL_CHANNEL: AudioModelChannelId = 'platform';

export const GEN_MODEL_CHANNEL_IDS = ['metaso', 'custom', 'platform', 'fal', 'openai', 'google', 'flow-web', 'gemini-web', 'openrouter', 'runware', 'runninghub', 'replicate', 'official', 'jimengCli'] as const;
export const CHAT_MODEL_CHANNEL_IDS = ['custom', 'platform', 'codex', 'gemini-web', 'antigravity', 'official', 'openai', 'google', 'openrouter', 'runware', 'runninghub'] as const;
export const AUDIO_MODEL_CHANNEL_IDS = ['custom', 'platform', 'gemini-web', 'fal', 'official', 'jimengCli', 'runware', 'runninghub'] as const;

export const GEN_MODEL_CHANNEL_TABS: ModelChannelTab<GenModelChannelId>[] = [
    { id: 'platform', label: 'API' },
    { id: 'metaso', label: '秘塔' },
    { id: 'openai', label: 'OpenAI' },
    { id: 'google', label: 'Google' },
    { id: 'flow-web', label: 'Flow' },
    { id: 'custom', label: '自定义' },
    { id: 'fal', label: 'Fal' },
    { id: 'openrouter', label: 'OpenRouter' },
    { id: 'runware', label: 'Runware' },
    { id: 'runninghub', label: 'RunningHub' },
    { id: 'replicate', label: 'Replicate' },
    { id: 'official', label: '官渠' },
    { id: 'jimengCli', label: '即梦CLI' },
];

export const IMAGE_NODE_CHANNEL_TABS = GEN_MODEL_CHANNEL_TABS.flatMap(tab =>
    tab.id === 'flow-web' ? [tab, { id: 'gemini-web' as const, label: 'Gemini' }] : [tab]);

export const CHAT_MODEL_CHANNEL_TABS: ModelChannelTab<ChatModelChannelId>[] = [
    { id: 'platform', label: 'API' },
    { id: 'openai', label: 'OpenAI' },
    { id: 'google', label: 'Google' },
    { id: 'openrouter', label: 'OpenRouter' },
    { id: 'runware', label: 'Runware' },
    { id: 'runninghub', label: 'RunningHub' },
    { id: 'custom', label: '自定义' },
    { id: 'codex', label: 'Codex' },
    { id: 'official', label: '官渠' },
];

export const TEXT_NODE_CHAT_CHANNEL_TABS: ModelChannelTab<ChatModelChannelId>[] = CHAT_MODEL_CHANNEL_TABS.flatMap(tab =>
    tab.id === 'codex' ? [tab, { id: 'antigravity' as const, label: 'Antigravity' }] : [tab]);

export const AUDIO_MODEL_CHANNEL_TABS: ModelChannelTab<AudioModelChannelId>[] = [
    { id: 'platform', label: 'API' },
    { id: 'gemini-web', label: 'Gemini' },
    { id: 'custom', label: '自定义' },
    { id: 'fal', label: 'Fal' },
    { id: 'official', label: '官渠' },
    { id: 'runware', label: 'Runware' },
    { id: 'runninghub', label: 'RunningHub' },
    { id: 'jimengCli', label: '即梦CLI' },
];

export const GEN_MODEL_CHANNEL_BAR_MIN_WIDTH = 320;
export const CHAT_MODEL_CHANNEL_BAR_MIN_WIDTH = 280;
export const AUDIO_MODEL_CHANNEL_BAR_MIN_WIDTH = 280;

export function isGenModelChannelId(value: unknown): value is GenModelChannelId {
    return value === 'metaso' || value === 'custom' || value === 'platform'
        || value === 'flow-web' || value === 'gemini-web'
        || value === 'fal'
        || value === 'openai'
        || value === 'google'
        || value === 'openrouter' || value === 'runware' || value === 'runninghub' || value === 'replicate'
        || value === 'official'
        || value === 'jimengCli';
}

export function isChatModelChannelId(value: unknown): value is ChatModelChannelId {
    return CHAT_MODEL_CHANNEL_IDS.some(id => id === value);
}

export function isAudioModelChannelId(value: unknown): value is AudioModelChannelId {
    return AUDIO_MODEL_CHANNEL_IDS.some(id => id === value);
}

export function parseSelectedGenModelChannel(raw: unknown): GenModelChannelId {
    return isGenModelChannelId(raw) ? raw : DEFAULT_GEN_MODEL_CHANNEL;
}

export function parseSelectedChatModelChannel(raw: unknown): ChatModelChannelId {
    return isChatModelChannelId(raw) ? raw : DEFAULT_CHAT_MODEL_CHANNEL;
}

export function parseSelectedAudioModelChannel(raw: unknown): AudioModelChannelId {
    return isAudioModelChannelId(raw) ? raw : DEFAULT_AUDIO_MODEL_CHANNEL;
}

export function resolveGenModelChannel(config: GenModelChannelConfig | string | undefined | null): GenModelChannelId {
    if (!config) return 'platform';
    if (typeof config === 'string' ? config.startsWith('custom-') : config.isCustom || config.apiProviderId || config.id?.startsWith('custom-')) return 'custom';
    const id = typeof config === 'string' ? config : config.id;
    if (isReplicateModel(id)) return 'replicate';
    if (isMetasoModel(id)) return 'metaso';
    if (geminiMediaMode(id)) return 'gemini-web';
    if (isFlowWebModel(id)) return 'flow-web';
    if (id === 'codex-image' || isOpenAiOfficialModel(id)) return 'openai';
    if (isGoogleOfficialModel(id)) return 'google';
    if (isOpenRouterModel(id)) return 'openrouter';
    if (isRunwareModel(id)) return 'runware';
    if (isRunningHubModel(id)) return 'runninghub';
    if (typeof config === 'string') {
        if (isJimengCliModel(config)) return 'jimengCli';
        if (isFalCanvasModelId(config) || isTripo3dFalModel(config)) return 'fal';
        return 'platform';
    }
    if (isJimengCliModel(config.id)) return 'jimengCli';
    if (isFalCanvasModelId(config.id) || isTripo3dFalModel(config.id)) return 'fal';
    if (isOfficialChannelModelDisplay(config.provider)) return 'official';
    return 'platform';
}

export function resolveChatModelChannel(config: GenModelChannelConfig | string | undefined | null): ChatModelChannelId {
    if (!config) return 'platform';
    if (typeof config === 'string' ? config.startsWith('custom-') : config.isCustom || config.apiProviderId || config.id?.startsWith('custom-')) return 'custom';
    const id = typeof config === 'string' ? config : config.id;
    if (isOpenAiOfficialModel(id)) return 'openai';
    if (isGoogleOfficialModel(id)) return 'google';
    if (isOpenRouterModel(id)) return 'openrouter';
    if (isRunwareModel(id)) return 'runware';
    if (isRunningHubModel(id)) return 'runninghub';
    if (isCodexChatModel(id)) return 'codex';
    if (geminiWebMode(id)) return 'gemini-web';
    if (isAntigravityModel(id)) return 'antigravity';
    if (typeof config !== 'string' && isOfficialChannelModelDisplay(config.provider)) return 'official';
    return 'platform';
}

export function isOfficialBuiltinModel(modelId: string | undefined | null): boolean {
    return resolveGenModelChannel(DEFAULT_API_CONFIGS.find(config => config.id === modelId)) === 'official';
}

export function resolveAudioModelChannel(config: GenModelChannelConfig | string | undefined | null): AudioModelChannelId {
    if (!config) return 'platform';
    if (typeof config === 'string' ? config.startsWith('custom-') : config.isCustom || config.apiProviderId || config.id?.startsWith('custom-')) return 'custom';
    const id = typeof config === 'string' ? config : config.id;
    if (id === GEMINI_WEB_MUSIC_MODEL) return 'gemini-web';
    if (isJimengCliAudioModel(id)) return 'jimengCli';
    if (isRunwareModel(id)) return 'runware';
    if (isRunningHubModel(id)) return 'runninghub';
    if (isGrokVoiceFalModel(id) || isFalCanvasModelId(id)) return 'fal';
    if (typeof config !== 'string' && isOfficialChannelModelDisplay(config.provider)) return 'official';
    return 'platform';
}

export function filterModelsBySelectedGenChannel<T extends GenModelChannelConfig & { id: string }>(
    models: readonly T[],
    selected: GenModelChannelId,
): T[] {
    return models.filter((model) => resolveGenModelChannel(model) === selected);
}

const SOON_ONLY_CHAT_MODEL_IDS = new Set(['jev-latest']);
const SOON_UNAVAILABLE_CHAT_MODEL_IDS = new Set(['gemini-4-argon', 'gemini-3-flash-thinking']);
const PLATFORM_SOON_ONLY_EXTRA_MODEL_IDS = new Set([
    SEEDANCE_26_SOON_MODEL_ID,
    SEEDANCE_26_FLASH_SOON_MODEL_ID,
    KLING_40_MODEL_ID,
    SEED_AUDIO_SOON_MODEL_ID,
]);

/** 判断 platform 渠道模型在当前中转网关下是否可见，避免 Soon 与 Comfly/T8Star 固定网关模型跨网关混列或重名。 */
export function isPlatformModelVisibleForGateway(
    modelId: string | undefined | null,
    gatewayId?: string | null,
): boolean {
    const id = String(modelId || '').trim();
    if (!id) return true;
    const isSoonGateway = gatewayId === 'soonstudio';
    const isComflyLikeGateway = gatewayId === 'comfly' || gatewayId === 't8star';
    if (isSoonGateway) {
        if (id === 'seedream-5.5-api' || id === 'grok-3' || id === 'gemini-nano-banana-3') return false;
        if (isKlingComflyModel(id) || isSeedance26SdolsModel(id)) return false;
        return true;
    }
    if (isSoonGatewayOnlyGenModel(id) || PLATFORM_SOON_ONLY_EXTRA_MODEL_IDS.has(id)) return false;
    if (!isComflyLikeGateway && isKlingComflyModel(id)) return false;
    return true;
}

export function filterModelsBySelectedChatChannel<T extends GenModelChannelConfig & { id: string }>(
    models: readonly T[],
    selected: ChatModelChannelId,
    isSoonGateway?: boolean,
): T[] {
    return models.filter((model) => {
        if (resolveChatModelChannel(model) !== selected) return false;
        if (selected === 'platform') {
            if (isSoonGateway === false && SOON_ONLY_CHAT_MODEL_IDS.has(model.id)) return false;
            if (isSoonGateway === true && SOON_UNAVAILABLE_CHAT_MODEL_IDS.has(model.id)) return false;
        }
        return true;
    });
}

export function filterModelsBySelectedAudioChannel<T extends GenModelChannelConfig & { id: string }>(
    models: readonly T[],
    selected: AudioModelChannelId,
): T[] {
    return models.filter((model) => resolveAudioModelChannel(model) === selected);
}

/** 当前渠道已标明来源时，按渠道整理展示名；不改 id / 实际发送的 model */
export function formatChannelModelLabel(
    label: string | undefined | null,
    channel: ModelChannelId,
    gatewayId?: string | null,
): string {
    const raw = String(label || '').trim();
    if (!raw) return '';
    let next = raw;
    if (channel === 'metaso') {
        next = next.replace(/\s*·\s*秘塔(?:\s+官)?$/, '');
    } else if (channel === 'runware') {
        next = next.replace(/\s*·\s*Runware$/i, '');
    } else if (channel === 'replicate') {
        next = next.replace(/\s*·\s*Replicate$/i, '');
    } else if (channel === 'runninghub') {
        next = next.replace(/\s*·\s*RH$/i, '');
    } else if (channel === 'openrouter') {
        next = next.replace(/\s*·\s*OpenRouter$/i, '');
    } else if (channel === 'openai') {
        next = next.replace(/\s*·\s*OpenAI$/i, '');
    } else if (channel === 'google') {
        next = next.replace(/\s*(?:·\s*Google|官)$/i, '');
    } else if (channel === 'platform') {
        next = next.replace(/\s+API$/i, '');
        if (gatewayId === 'soonstudio') {
            next = next.replace(/\s*[-–—]\s*Soon$/i, '');
        } else if (gatewayId === 'comfly' || gatewayId === 't8star') {
            next = next.replace(/\s*[-–—]\s*Comfly$/i, '');
        }
    } else if (channel === 'codex') {
        next = next.replace(/^Codex\s*[·•.\-–—]?\s*/i, '');
    } else if (channel === 'fal') {
        next = next.replace(/\s*[-–—]?\s*Fal$/i, '');
    } else if (channel === 'official') {
        next = next.replace(/\s*官$/, '');
        next = next.replace(/\bSeed(?=\s+2\.0\b)/g, 'Seedance');
    } else if (channel === 'jimengCli') {
        if (/^即梦\s*CLI\s+/i.test(next)) {
            next = next.replace(/^即梦\s*CLI\s+/i, '');
            if (/^\d/.test(next)) next = `Seedream ${next}`;
        } else if (next.startsWith('即梦 Seedance')) {
            next = next.slice('即梦 '.length);
        }
    }
    next = next.replace(/\s+/g, ' ').trim();
    return next || raw;
}

export function stripChannelFromModelLabel(
    label: string | undefined | null,
    channel: ModelChannelId,
    gatewayId?: string | null,
): string {
    return formatChannelModelLabel(label, channel, gatewayId);
}

/** 自定义别名原样显示；仅收起的按钮截短，不修改模型 ID 或下拉选项。 */
export function formatCustomModelLabel(label: string, config?: GenModelChannelConfig | null, compact = false): string {
    if (resolveGenModelChannel(config) !== 'custom') return label;
    const name = config?.provider?.trim() || label;
    const characters = Array.from(name);
    return compact && characters.length > 8 ? `${characters.slice(0, 8).join('')}...` : name;
}
