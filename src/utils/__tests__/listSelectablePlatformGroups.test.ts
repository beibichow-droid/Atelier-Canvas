import { describe, expect, it } from 'vitest';
import {
    listSelectablePlatformGroups,
    pricingCacheForActiveSite,
    resolveAutoPlatformGroup,
    type PlatformGroupTokenItem,
    type PricingCache,
} from '../platformGroupTokens';

const tokens = (groups: string[]): PlatformGroupTokenItem[] =>
    groups.map((group) => ({
        group,
        key: `sk-${group.padEnd(16, 'x')}`,
        name: `qdm-${group}`,
        updatedAt: 1,
    }));

const pricing = (partial: Partial<PricingCache>): PricingCache => ({
    fetchedAt: 1,
    autoGroups: ['default'],
    allGroups: ['default'],
    usableGroups: [],
    usableGroupLabels: {},
    groupRatio: {},
    models: [],
    ...partial,
});

describe('listSelectablePlatformGroups', () => {
    it('keeps one-click token groups when pricing has no usable_group allowlist', () => {
        expect(
            listSelectablePlatformGroups(
                tokens(['gemini-t3', 'vip', 'default']),
                pricing({ usableGroups: ['default'] }),
            ),
        ).toEqual(['gemini-t3', 'vip', 'default']);
    });

    it('does not show unrelated token groups when the model catalog lists other channels', () => {
        expect(
            listSelectablePlatformGroups(
                tokens(['gemini-t3', 'vip']),
                pricing({
                    models: [{ model_name: 'unknown-video', enable_groups: ['claude官'] }],
                }),
                'unknown-video',
            ),
        ).toEqual([]);
    });

    it('lists every synced key when this site has no catalog row for the model', () => {
        expect(
            listSelectablePlatformGroups(
                tokens(['default', 'gemini优质', 'veo&grok-备用1']),
                pricing({ models: [{ model_name: 'other-model', enable_groups: ['default'] }] }),
                'veo3.1-lite',
            ),
        ).toEqual(['default', 'gemini优质', 'veo&grok-备用1']);
    });

    it('keeps only the channel this model can use on the current site', () => {
        const cache = pricing({
            models: [{ model_name: 'veo3.1-lite', enable_groups: ['veo&grok-备用1'] }],
        });
        const siteTokens = tokens(['default', 'gemini优质', 'veo&grok-备用1']);
        expect(listSelectablePlatformGroups(siteTokens, cache, 'veo3.1-lite', 'google-veo3.1-lite')).toEqual([
            'veo&grok-备用1',
        ]);
        expect(resolveAutoPlatformGroup('veo3.1-lite', {
            tokens: siteTokens,
            pricing: cache,
            configId: 'google-veo3.1-lite',
        })).toBe('veo&grok-备用1');
    });

    it('shows only Soon Fal-channel tokens for a Fal model on the Soon gateway', () => {
        const cache = pricing({
            source: 'soonstudio',
            models: [{ model_name: 'seedream-5.0-lite', enable_groups: ['default', 'origin'] }],
        });
        expect(
            listSelectablePlatformGroups(
                tokens(['default', 'origin', 'fal', 'fal.ai-all']),
                cache,
                'seedream-5.0-lite',
                'seedream-5.0-lite-fal',
            ),
        ).toEqual(['fal', 'fal.ai-all']);
    });

    it('shows only the Soon OpenRouter-channel token for an OpenRouter model on Soon', () => {
        const cache = pricing({
            source: 'soonstudio',
            models: [{ model_name: 'openai/gpt-image-2.5-flare', enable_groups: ['default', 'origin'] }],
        });
        expect(
            listSelectablePlatformGroups(
                tokens(['default', 'origin', 'openrouter', 'fal']),
                cache,
                'openai/gpt-image-2.5-flare',
                'openrouter:openai/gpt-image-2.5-flare',
            ),
        ).toEqual(['openrouter']);
    });

    it('still narrows to the model enable_groups when they intersect tokens', () => {
        expect(
            listSelectablePlatformGroups(
                tokens(['gemini-t3', 'vip', 'default']),
                pricing({
                    models: [{ model_name: 'nano-banana', enable_groups: ['gemini-t3'] }],
                }),
                'nano-banana',
            ),
        ).toEqual(['gemini-t3']);
    });

    it('ignores another site catalog when the active gateway is different', () => {
        const soon = pricing({ source: 'soonstudio', endpointId: 'soonstudio', models: [] });
        expect(pricingCacheForActiveSite(soon, 'https://ai.t8star.org')).toBeNull();
        expect(pricingCacheForActiveSite(soon, 'https://soonstudio.ai')).toBe(soon);
        const t8 = pricing({ endpointId: 't8star', models: [{ model_name: 'veo3.1-lite', enable_groups: ['veo&grok-备用1'] }] });
        expect(pricingCacheForActiveSite(t8, 'https://ai.comfly.org')).toBeNull();
        expect(pricingCacheForActiveSite(t8, 'https://ai.t8star.org')).toBe(t8);
    });
});
