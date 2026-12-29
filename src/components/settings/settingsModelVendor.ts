import type { ApiType } from '../../config/api.types';
import { getChatModelLogoUrl } from '../../utils/chatModelLogo';
import { getImageModelLogoUrl } from '../../utils/imageModelLogo';
import { getMusicModelLogoUrl } from '../../utils/musicModelLogo';
import { getVideoModelLogoUrl } from '../../utils/videoModelLogo';
import { resolveRunningHubBrandText } from '../../config/runningHubModels';

export interface SettingsModelVendor {
    id: string;
    name: string;
    logoUrl: string | null;
}

const VENDORS: { id: string; name: string; test: RegExp }[] = [
    { id: 'jimeng', name: '即梦', test: /jimeng/ },
    { id: 'gemini', name: 'Gemini', test: /gemini|nano-banana|veo|omini|omni[_-]flash/ },
    { id: 'openai', name: 'OpenAI', test: /gpt|openai|sora|codex|(^|[^a-z0-9])(o1|o3|o4)([^a-z0-9]|$)/ },
    { id: 'claude', name: 'Claude', test: /claude/ },
    { id: 'deepseek', name: 'DeepSeek', test: /deepseek/ },
    { id: 'moonshot', name: 'Kimi', test: /kimi|moonshot/ },
    { id: 'grok', name: 'Grok', test: /grok/ },
    { id: 'metaso', name: '秘塔', test: /metaso|秘塔/ },
    { id: 'minimax', name: 'MiniMax', test: /minimax|hailuo/ },
    { id: 'zhipu', name: '智谱', test: /glm|zhipu/ },
    { id: 'qwen', name: '通义', test: /qwen|wan-|wan2|(^|[^a-z])wan([^a-z]|$)|happy-?wan|happy-?horse|happy horse/ },
    { id: 'zai', name: 'Z-Image', test: /z-image|zai/ },
    { id: 'doubao', name: '豆包', test: /doubao|seedance|seedream|seed-audio|seed-2|seed_2/ },
    { id: 'xiaomi', name: '小米', test: /mimo|xiaomi/ },
    { id: 'flux', name: 'Flux', test: /flux|blackforestlabs/ },
    { id: 'midjourney', name: 'Midjourney', test: /midjourney|mj-v|mj-video/ },
    { id: 'meta', name: 'Meta', test: /muse-image/ },
    { id: 'bria', name: 'Bria', test: /fibo|bria/ },
    { id: 'moss', name: 'MOSS', test: /moss/ },
    { id: 'microsoft', name: 'Microsoft', test: /mai-image|microsoft/ },
    { id: 'kling', name: '可灵', test: /kling/ },
    { id: 'vidu', name: 'Vidu', test: /vidu/ },
    { id: 'hunyuan', name: '混元', test: /hunyuan/ },
    { id: 'tripo', name: 'Tripo', test: /tripo/ },
    { id: 'suno', name: 'Suno', test: /suno/ },
    { id: 'elevenlabs', name: 'ElevenLabs', test: /elevenlabs/ },
    { id: 'heygen', name: 'HeyGen', test: /heygen/ },
    { id: 'jev', name: 'JEV', test: /jev/ },
];

function logoUrlFor(type: ApiType, text: string, isDark: boolean): string | null {
    if (type === 'Chat') return getChatModelLogoUrl(text, isDark);
    if (type === 'Video') return getVideoModelLogoUrl(text, isDark);
    if (type === 'Music' || type === 'Speech') return getMusicModelLogoUrl(text, isDark);
    return getImageModelLogoUrl(text, isDark);
}

const MODEL_TABS: readonly ApiType[] = ['Chat', 'Image', 'Video', '3D', 'Music', 'Speech'];

export function isSettingsModelTab(tab: string): tab is ApiType {
    return (MODEL_TABS as readonly string[]).includes(tab);
}

const vendorCache = new Map<string, SettingsModelVendor>();
const vendorCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function vendorText(config: { id: string; modelName?: string; provider?: string }): string {
    if (config.id.startsWith('runware:klingai-')) return 'kling';
    if (config.id.startsWith('rh:')) return `${resolveRunningHubBrandText(config.id)} ${config.provider || ''}`.toLowerCase();
    return `${config.id} ${config.modelName || ''} ${config.provider || ''}`.toLowerCase();
}

// Kling O1 / O3 会被 OpenAI 的 o1|o3 规则误判，先认可灵
const KLING_INDEX = VENDORS.findIndex((vendor) => vendor.id === 'kling');

function vendorIndex(text: string): number {
    if (VENDORS[KLING_INDEX].test.test(text)) return KLING_INDEX;
    return VENDORS.findIndex((vendor) => vendor.test.test(text));
}

function vendorRank(config: { id: string; modelName?: string; provider?: string }): number {
    const index = vendorIndex(vendorText(config));
    return index < 0 ? VENDORS.length : index;
}

/** 模型下拉：同一厂商排在一起，组内按型号名数字序。 */
export function sortModelsByVendor<T extends { id: string; modelName?: string; provider?: string }>(models: readonly T[]): T[] {
    return models.map((model, index) => ({ model, index }))
        .sort((a, b) => {
            const rank = vendorRank(a.model) - vendorRank(b.model);
            if (rank) return rank;
            const name = vendorCollator.compare(
                String(a.model.provider || a.model.modelName || a.model.id),
                String(b.model.provider || b.model.modelName || b.model.id),
            );
            return name || a.index - b.index;
        })
        .map((item) => item.model);
}

export function resolveSettingsModelVendor(
    config: { id: string; modelName?: string; provider?: string },
    type: ApiType,
    isDark: boolean,
): SettingsModelVendor {
    const key = `${type}|${isDark ? 1 : 0}|${config.id}|${config.modelName || ''}|${config.provider || ''}`;
    const cached = vendorCache.get(key);
    if (cached) return cached;
    const text = vendorText(config);
    const hit = VENDORS[vendorIndex(text)];
    const vendor = {
        id: hit?.id || 'other',
        name: hit?.name || '其他',
        logoUrl: logoUrlFor(type, text, isDark),
    };
    vendorCache.set(key, vendor);
    return vendor;
}
