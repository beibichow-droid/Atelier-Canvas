import { describe, expect, it } from 'vitest';
import {
    parseModelChannelStyle,
    MODEL_CHANNEL_STYLE_OPTIONS,
    isSplitModelChannelStyle,
    isSingleColumnMinimalStyle,
} from './modelChannelStyle';
import {
    DEFAULT_MODEL_CHANNEL_VISIBILITY,
    collectNonEmptyChannelValues,
    filterVisibleChannelOptions,
    isChannelEnabledBySettings,
    isModelChannelManuallyHidden,
    parseModelChannelVisibility,
    resolveEffectiveModelChannel,
} from './modelChannelVisibility';
import {
    extractModelFamilyAndVariant,
    filterAndSortModelItems,
    groupModelItemsByFamily,
} from './modelFamilyGrouping';

describe('modelChannelStyle', () => {
    it('supports all four selectable UI styles and falls back to split', () => {
        expect(MODEL_CHANNEL_STYLE_OPTIONS.map((item) => item.id)).toEqual([
            'split',
            'pills',
            'grouped',
            'bubbles',
        ]);
        expect(parseModelChannelStyle('split')).toBe('split');
        expect(parseModelChannelStyle('pills')).toBe('pills');
        expect(parseModelChannelStyle('grouped')).toBe('grouped');
        expect(parseModelChannelStyle('bubbles')).toBe('bubbles');
        expect(parseModelChannelStyle('unknown')).toBe('split');
        expect(parseModelChannelStyle(null)).toBe('split');
        expect(isSplitModelChannelStyle('split')).toBe(true);
        expect(isSplitModelChannelStyle('pills')).toBe(false);
        expect(isSingleColumnMinimalStyle('pills')).toBe(true);
        expect(isSingleColumnMinimalStyle('grouped')).toBe(true);
        expect(isSingleColumnMinimalStyle('bubbles')).toBe(false);
    });
});

describe('modelChannelVisibility', () => {
    const options = [
        { value: 'platform:soonstudio', label: 'Soon' },
        { value: 'platform:t8star', label: 'T8Star' },
        { value: 'fal', label: 'Fal' },
        { value: 'metaso', label: '秘塔' },
        { value: 'runware', label: 'Runware' },
    ];
    const configured = {
        'platform:soonstudio': true,
        'platform:t8star': false,
        fal: true,
        metaso: false,
        runware: false,
    };

    it('filters out unconfigured channels while keeping activeValue as safety guard', () => {
        const settings = {
            ...DEFAULT_MODEL_CHANNEL_VISIBILITY,
            autoHideUnconfigured: true,
        };
        const res = filterVisibleChannelOptions(options, settings, configured, {
            activeValue: 'metaso',
        });
        expect(res.visible.map((o) => o.value)).toEqual([
            'platform:soonstudio',
            'fal',
            'metaso',
        ]);
        expect(res.hiddenCount).toBe(2);
    });

    it('honors manual hiddenChannels and hideEmptyChannels and never returns empty list', () => {
        const settings = parseModelChannelVisibility({
            autoHideUnconfigured: false,
            hideEmptyChannels: true,
            hiddenChannels: ['platform:t8star', 'runware', 'platform:soonstudio', 'fal', 'metaso'],
        });
        const nonEmpty = collectNonEmptyChannelValues(
            [{ ch: 'platform' }, { ch: 'fal' }],
            (item) => item.ch,
        );
        expect(nonEmpty.has('platform:soonstudio')).toBe(true);
        expect(nonEmpty.has('fal')).toBe(true);
        expect(nonEmpty.has('metaso')).toBe(false);

        const res = filterVisibleChannelOptions(options, settings, configured, {
            nonEmptyChannelValues: nonEmpty,
        });
        expect(res.visible.length).toBe(1);
        expect(isChannelEnabledBySettings('fal', settings, configured)).toBe(false);
    });

    it('removes manually hidden activeValue and empty activeValue when other options remain', () => {
        const manualHidden = parseModelChannelVisibility({
            hiddenChannels: ['metaso'],
        });
        const manualRes = filterVisibleChannelOptions(options, manualHidden, configured, {
            activeValue: 'metaso',
        });
        expect(manualRes.visible.map((o) => o.value)).toEqual([
            'platform:soonstudio',
            'platform:t8star',
            'fal',
            'runware',
        ]);
        expect(manualRes.hiddenCount).toBe(1);

        const emptyHidden = parseModelChannelVisibility({
            hideEmptyChannels: true,
        });
        const nonEmpty = new Set(['platform:soonstudio', 'fal']);
        const emptyRes = filterVisibleChannelOptions(options, emptyHidden, configured, {
            activeValue: 'metaso',
            nonEmptyChannelValues: nonEmpty,
        });
        expect(emptyRes.visible.map((o) => o.value)).toEqual([
            'platform:soonstudio',
            'fal',
        ]);
        expect(emptyRes.hiddenCount).toBe(3);
    });

    it('falls back effective channel away from manually hidden channel or active gateway', () => {
        const nonEmpty = collectNonEmptyChannelValues(
            [{ ch: 'platform' }, { ch: 'fal' }, { ch: 'openai' }],
            (item) => item.ch,
        );
        const candidates = ['platform', 'metaso', 'openai', 'fal'] as const;

        expect(isModelChannelManuallyHidden('fal', 'platform:soonstudio', parseModelChannelVisibility({
            hiddenChannels: ['fal'],
        }))).toBe(true);
        expect(isModelChannelManuallyHidden('platform', 'platform:soonstudio', parseModelChannelVisibility({
            hiddenChannels: ['platform:soonstudio'],
        }))).toBe(true);

        // 手动隐藏当前非平台渠道时，回退到可见且有模型的渠道
        expect(resolveEffectiveModelChannel({
            selectedChannel: 'fal',
            candidateChannels: candidates,
            activeGatewayValue: 'platform:soonstudio',
            settings: parseModelChannelVisibility({ hiddenChannels: ['fal'] }),
            configuredMap: configured,
            nonEmptyChannelValues: nonEmpty,
        })).toEqual({
            effectiveChannel: 'platform',
            activeGatewayHidden: false,
            hiddenSelectedFallback: true,
        });

        // 手动隐藏当前激活网关时，跳过空渠道 metaso，回退到可见且有模型的非平台渠道 openai
        expect(resolveEffectiveModelChannel({
            selectedChannel: 'platform',
            candidateChannels: candidates,
            activeGatewayValue: 'platform:soonstudio',
            settings: parseModelChannelVisibility({ hiddenChannels: ['platform:soonstudio'] }),
            configuredMap: { ...configured, openai: true },
            nonEmptyChannelValues: nonEmpty,
        })).toEqual({
            effectiveChannel: 'openai',
            activeGatewayHidden: false,
            hiddenSelectedFallback: true,
        });

        // 非平台渠道全隐藏、当前网关也隐藏但有其他可见网关时，标记 activeGatewayHidden 以防泄露隐藏网关模型
        expect(resolveEffectiveModelChannel({
            selectedChannel: 'platform',
            candidateChannels: candidates,
            activeGatewayValue: 'platform:soonstudio',
            settings: parseModelChannelVisibility({
                hiddenChannels: ['platform:soonstudio', 'metaso', 'openai', 'fal'],
            }),
            configuredMap: configured,
            nonEmptyChannelValues: nonEmpty,
        })).toEqual({
            effectiveChannel: 'platform',
            activeGatewayHidden: true,
            hiddenSelectedFallback: true,
        });
    });

    it('keeps autoHideUnconfigured active channel and falls back from empty active channel', () => {
        const nonEmpty = new Set(['platform:soonstudio', 'fal']);
        expect(resolveEffectiveModelChannel({
            selectedChannel: 'metaso',
            candidateChannels: ['platform', 'metaso', 'fal'],
            activeGatewayValue: 'platform:soonstudio',
            settings: parseModelChannelVisibility({ autoHideUnconfigured: true }),
            configuredMap: configured,
            nonEmptyChannelValues: nonEmpty,
        })).toEqual({
            effectiveChannel: 'metaso',
            activeGatewayHidden: false,
            hiddenSelectedFallback: false,
        });

        expect(resolveEffectiveModelChannel({
            selectedChannel: 'metaso',
            candidateChannels: ['platform', 'metaso', 'fal'],
            activeGatewayValue: 'platform:soonstudio',
            settings: parseModelChannelVisibility({ hideEmptyChannels: true }),
            configuredMap: configured,
            nonEmptyChannelValues: nonEmpty,
        })).toEqual({
            effectiveChannel: 'platform',
            activeGatewayHidden: false,
            hiddenSelectedFallback: true,
        });
    });
});

describe('modelFamilyGrouping', () => {
    it('extracts family and variant cleanly for multi-version model families', () => {
        expect(extractModelFamilyAndVariant('Seedream 5.0 Lite')).toEqual({
            family: 'Seedream',
            variant: '5.0 Lite',
        });
        expect(extractModelFamilyAndVariant('Seedream 5.0 Pro US')).toEqual({
            family: 'Seedream',
            variant: '5.0 Pro US',
        });
        expect(extractModelFamilyAndVariant('Seedream 5.5')).toEqual({
            family: 'Seedream',
            variant: '5.5',
        });
        expect(extractModelFamilyAndVariant('Kling V4 Long Image')).toEqual({
            family: 'Kling',
            variant: 'V4 Long Image',
        });
    });

    it('sorts starred favorites first and folds same-family variants into one row', () => {
        const entries = [
            { item: 'a', id: '1', label: 'Seedream 5.0 Lite', channelKey: 'fal', channelLabel: 'Fal' },
            { item: 'b', id: '2', label: 'Seedream 5.0 Pro', channelKey: 'fal', channelLabel: 'Fal' },
            { item: 'c', id: '3', label: 'Kling V4 Long Image', channelKey: 'fal', channelLabel: 'Fal' },
            { item: 'd', id: '4', label: 'Seedream 5.5', channelKey: 'fal', channelLabel: 'Fal' },
        ];

        const sorted = filterAndSortModelItems(entries, '', new Set(['3']));
        expect(sorted.favorites.map((i) => i.id)).toEqual(['3']);
        expect(sorted.rest.map((i) => i.id)).toEqual(['1', '2', '4']);

        const grouped = groupModelItemsByFamily(sorted.all);
        expect(grouped).toHaveLength(2);
        expect(grouped[0].family).toBe('Kling');
        expect(grouped[0].items).toHaveLength(1);
        expect(grouped[1].family).toBe('Seedream');
        expect(grouped[1].items.map((i) => i.variant)).toEqual(['5.0 Lite', '5.0 Pro', '5.5']);
    });
});
