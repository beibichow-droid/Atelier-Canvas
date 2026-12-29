import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeSoonStudioPricing, soonStudioGroupPriceDetail } from '../soonStudioPricing';
import { fetchPricingGroups, getModelEnableGroups, getPlatformGroupQuotaPriceDetail, loadPricingCache, refreshPricingCacheFromPlatform } from '../platformGroupTokens';
import { platformApiFetch } from '../platformApi';

vi.mock('../apiSettingsDiskCache', () => ({ scheduleApiSettingsDiskSync: vi.fn() }));
vi.mock('../platformApi', async original => ({ ...await original<typeof import('../platformApi')>(), platformApiFetch: vi.fn() }));

const fixed = (modelPrice: number, useGroupMultiplier = false) => ({ quotaType: 1, modelPrice, useGroupMultiplier });
const catalog = () => ({
    groups: { fal: false },
    modelGroups: { 'gpt-image-2.5-flare': ['default', 'image2-4k', 'origin', 'fal'], gemini: ['default'], video: ['default'], free: ['default'] },
    pricing: {
        groups: { default: 1, 'image2-4k': 2, origin: 7.3 },
        sellDiscounts: { byModelGroup: { gemini: { default: 0.5 } } },
        models: {
            'gpt-image-2.5-flare': { quotaType: 1, modelPrice: 0.08, groupPricing: {
                default: fixed(0.18), 'image2-4k': fixed(0.192),
                origin: { quotaType: 0, modelRatio: 21.9, completionRatio: 6, useGroupMultiplier: false },
            } },
            gemini: { groupPricing: { default: { quotaType: 0, modelRatio: 1, completionRatio: 5, useGroupMultiplier: false } } },
            video: { groupPricing: { default: { ...fixed(3, true), displayPriceTable: '5s ¥3\n10s ¥6' } } },
            free: { groupPricing: { default: fixed(0) } },
        },
    },
});
const auth = { baseUrl: 'https://soonstudio.ai', userId: 'fixture-user', systemToken: 'fixture-integration' };
let store: Map<string, string>;

beforeEach(() => {
    vi.clearAllMocks();
    store = new Map([
        ['qiaodoumayi_global_base_url', auth.baseUrl], ['qiaodoumayi_platform_user_id', auth.userId],
        ['qiaodoumayi_platform_system_token', auth.systemToken],
    ]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.mocked(platformApiFetch).mockResolvedValue(catalog());
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('Soon catalog pricing', () => {
    it('keeps a model channel allowlist when Soon has not published a price for it', () => {
        const source = catalog();
        source.modelGroups['veo3.1-lite'] = ['veo&grok-备用1', 'fal'];
        const cache = normalizeSoonStudioPricing(source);
        expect(getModelEnableGroups('veo3.1-lite', cache)).toEqual(['veo&grok-备用1']);
    });

    it('uses the model group allowlist and final group prices rather than another platform multiplier', () => {
        const cache = normalizeSoonStudioPricing(catalog());
        expect(getModelEnableGroups('gpt-image-2.5-flare', cache)).toEqual(['default', 'image2-4k', 'origin']);
        expect(soonStudioGroupPriceDetail(cache, 'gpt-image-2.5-flare', 'default').label).toBe('0.18 积分');
        expect(soonStudioGroupPriceDetail(cache, 'gpt-image-2.5-flare', 'image2-4k').label).toBe('0.192 积分');
        expect(soonStudioGroupPriceDetail(cache, 'gpt-image-2.5-flare', 'ssvip').label).toBe('暂无报价');
    });

    it('shows Soon input and output token prices even on an image group with a legacy async hint', () => {
        const detail = getPlatformGroupQuotaPriceDetail('gpt-image-2.5-flare', 'origin', {
            pricing: normalizeSoonStudioPricing(catalog()), configId: 'gpt-image-2.5-flare', uiResolution: '2K',
        });
        expect(detail.label).toBe('0.0438/千token');
        expect(detail.title).toContain('输出：0.2628 积分/千token');
    });

    it('applies current model/group discounts and preserves zero-price quotes', () => {
        const cache = normalizeSoonStudioPricing(catalog());
        expect(soonStudioGroupPriceDetail(cache, 'gemini', 'default').label).toBe('0.001/千token');
        expect(soonStudioGroupPriceDetail(cache, 'gemini', 'default').title).toContain('输出：0.005');
        expect(soonStudioGroupPriceDetail(cache, 'free', 'default').label).toBe('0 积分');
    });

    it('keeps parameter-dependent prices explicit instead of showing a per-request flat price', () => {
        const detail = soonStudioGroupPriceDetail(normalizeSoonStudioPricing(catalog()), 'video', 'default');
        expect(detail.label).toBe('按参数计费');
        expect(detail.title).toContain('10s ¥6');
    });

    it('uses group multipliers when requested by the platform', () => {
        const source = catalog();
        source.pricing.models['gpt-image-2.5-flare'].groupPricing['image2-4k'] = fixed(0.1, true);
        expect(soonStudioGroupPriceDetail(normalizeSoonStudioPricing(source), 'gpt-image-2.5-flare', 'image2-4k').label).toBe('0.2 积分');
    });

    it('does not fall back to the active platform price when an explicitly selected source has no cache', () => {
        store.set('qiaodoumayi_platform_pricing_cache_v1', JSON.stringify({
            fetchedAt: 1, autoGroups: ['default'], allGroups: ['default'], usableGroups: [], usableGroupLabels: {}, groupRatio: { default: 1 },
            models: [{ model_name: 'foreign', quota_type: 1, model_price: 99 }],
        }));
        expect(getPlatformGroupQuotaPriceDetail('foreign', 'default', { pricing: null }).label).toBe('');
        expect(getModelEnableGroups('foreign', null)).toEqual(['default']);
    });

    it.each([null, {}, { pricing: { models: [] } }, { pricing: { models: {} } }])('rejects malformed or empty catalogs: %j', source => {
        expect(() => normalizeSoonStudioPricing(source)).toThrow('价格数据格式异常');
    });

    it('fetches the public catalog without account credentials and persists it under Soon', async () => {
        const cache = await fetchPricingGroups(auth);
        expect(platformApiFetch).toHaveBeenCalledWith({
            auth: { baseUrl: auth.baseUrl, systemToken: '', userId: '' }, path: '/api/web/catalog-overrides', signal: undefined,
        });
        expect(cache.source).toBe('soonstudio');
        expect(loadPricingCache()?.source).toBe('soonstudio');
        expect(JSON.parse(store.get('qiaodoumayi_endpoint_connections_v1')!).soonstudio.platform.pricing.source).toBe('soonstudio');
    });

    it('deduplicates simultaneous node refreshes and refreshes again on the next activation', async () => {
        const pending = [refreshPricingCacheFromPlatform(auth.baseUrl, auth), refreshPricingCacheFromPlatform(auth.baseUrl, auth), refreshPricingCacheFromPlatform(auth.baseUrl, auth)];
        expect(pending[0]).toBe(pending[1]);
        await Promise.all(pending);
        expect(platformApiFetch).toHaveBeenCalledTimes(1);
        await refreshPricingCacheFromPlatform(auth.baseUrl, auth);
        expect(platformApiFetch).toHaveBeenCalledTimes(2);
    });

    it('does not write a late Soon catalog into the platform selected afterward', async () => {
        vi.mocked(platformApiFetch).mockImplementation(async () => {
            store.set('qiaodoumayi_global_base_url', 'https://ai.comfly.org');
            return catalog() as any;
        });
        await expect(fetchPricingGroups(auth)).rejects.toMatchObject({ name: 'AbortError' });
        expect(store.has('qiaodoumayi_platform_pricing_cache_v1')).toBe(false);
    });

    it('keeps the previous quote when a refresh fails', async () => {
        await fetchPricingGroups(auth);
        const cached = store.get('qiaodoumayi_platform_pricing_cache_v1');
        vi.mocked(platformApiFetch).mockRejectedValue(new Error('offline'));
        expect(await refreshPricingCacheFromPlatform(auth.baseUrl, auth)).toBeNull();
        expect(store.get('qiaodoumayi_platform_pricing_cache_v1')).toBe(cached);
    });
});
