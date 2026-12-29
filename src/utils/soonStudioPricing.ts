import type { PricingCache } from './platformGroupTokens';

export type SoonModelPrice = {
    quotaType?: number;
    modelPrice?: number;
    modelRatio?: number;
    completionRatio?: number;
    cacheRatio?: number;
    useGroupMultiplier?: boolean;
    displayPriceTable?: string;
    priceTiers?: Record<string, { modelPrice?: number }>;
    groupPricing?: Record<string, SoonModelPrice>;
};

export type SoonSellDiscounts = {
    byGroup?: Record<string, number>;
    byModelGroup?: Record<string, Record<string, number>>;
};

export function normalizeSoonStudioPricing(payload: unknown): PricingCache {
    const root = payload as {
        groups?: Record<string, boolean>;
        modelGroups?: Record<string, string[]>;
        deletedModels?: Record<string, unknown>;
        pricing?: { models?: Record<string, SoonModelPrice>; groups?: Record<string, number>; sellDiscounts?: SoonSellDiscounts };
    } | null;
    const prices = root?.pricing?.models;
    if (!prices || typeof prices !== 'object' || Array.isArray(prices) || Object.keys(prices).length === 0) {
        throw new Error('Soon 返回的价格数据格式异常');
    }
    const groupRatio = Object.fromEntries(Object.entries(root?.pricing?.groups || {})
        .filter(([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0));
    const enabledGroups = (groups: unknown) => (Array.isArray(groups) ? groups : [])
        .filter((group): group is string => typeof group === 'string' && group.trim() !== '' && root?.groups?.[group] !== false);
    const models: PricingCache['models'] = Object.entries(prices).filter(([name, value]) => value && typeof value === 'object' && !root?.deletedModels?.[name])
        .map(([name, value]) => ({
            model_name: name,
            enable_groups: (Array.isArray(root?.modelGroups?.[name]) ? enabledGroups(root.modelGroups[name]) : enabledGroups(Object.keys(value.groupPricing || {}))),
            quota_type: value.quotaType, model_price: value.modelPrice, model_ratio: value.modelRatio,
            completion_ratio: value.completionRatio, soonStudio: value,
        }));
    const pricedNames = new Set(models.map(model => model.model_name));
    for (const [name, groups] of Object.entries(root?.modelGroups || {})) {
        if (!name || pricedNames.has(name) || root?.deletedModels?.[name]) continue;
        const enable_groups = enabledGroups(groups);
        if (!enable_groups.length) continue;
        models.push({ model_name: name, enable_groups });
    }
    const allGroups = [...new Set(models.flatMap(model => model.enable_groups || []))];
    return {
        source: 'soonstudio', fetchedAt: Date.now(), autoGroups: allGroups, allGroups,
        usableGroups: [], usableGroupLabels: {}, groupRatio, models,
        soonSellDiscounts: root?.pricing?.sellDiscounts,
    };
}

const priceNumber = (value: number) => Number(value.toPrecision(6)).toString();

/** Soon groupPricing 可为最终价，useGroupMultiplier=false 时不能再乘分组倍率。 */
export function soonStudioGroupPriceDetail(cache: PricingCache, modelName: string, group: string): {
    label: string; isRatio: boolean; title: string;
} {
    const entry = cache.models.find(model => model.model_name.toLowerCase() === modelName.toLowerCase());
    const root = entry?.soonStudio;
    const price = root?.groupPricing?.[group];
    const missing = { label: '暂无报价', isRatio: false, title: 'Soon 暂未提供此模型在该分组的公开报价' };
    if (!price) return missing;
    const factor = price.useGroupMultiplier === false ? 1 : cache.groupRatio[group] ?? 1;
    const discount = cache.soonSellDiscounts?.byModelGroup?.[entry!.model_name]?.[group]
        ?? cache.soonSellDiscounts?.byGroup?.[group] ?? 1;
    const multiplier = factor * discount;
    if (!Number.isFinite(multiplier) || multiplier < 0) return missing;
    const context = `Soon · ${modelName} · ${group}`;
    if (price.displayPriceTable || Object.keys(price.priceTiers || {}).length > 0) {
        const tiers = Object.entries(price.priceTiers || {}).filter(([, tier]) => typeof tier.modelPrice === 'number' && Number.isFinite(tier.modelPrice))
            .map(([name, tier]) => `${name}：${priceNumber(tier.modelPrice! * multiplier)} 积分`).join('\n');
        return { label: '按参数计费', isRatio: false, title: `${context}\n${tiers || price.displayPriceTable}${discount !== 1 ? `\n当前折扣：${priceNumber(discount * 100)}%` : ''}` };
    }
    if (price.quotaType === 1 && typeof price.modelPrice === 'number' && Number.isFinite(price.modelPrice) && price.modelPrice >= 0) {
        const amount = priceNumber(price.modelPrice * multiplier);
        return { label: `${amount} 积分`, isRatio: false, title: `${context}\n分组报价：${amount} 积分` };
    }
    if (price.quotaType === 0 && typeof price.modelRatio === 'number' && Number.isFinite(price.modelRatio) && price.modelRatio >= 0) {
        const input = price.modelRatio * multiplier / 500;
        const completion = typeof price.completionRatio === 'number' ? price.completionRatio : root?.completionRatio ?? 1;
        return { label: `${priceNumber(input)}/千token`, isRatio: true,
            title: `${context}\n输入：${priceNumber(input)} 积分/千token\n输出：${priceNumber(input * completion)} 积分/千token` };
    }
    return missing;
}
