import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { apiConfigManager } from '../../../config';
import { DEFAULT_API_CONFIGS } from '../../../config/api.constants';
import { formatGenModelChannelLabel, useAudioModelChannelFilter, useGenModelChannelFilter } from './useGenModelChannelFilter';
import * as modelChannelVisibility from '../../../utils/modelChannelVisibility';
import * as modelListDisplay from '../../../hooks/useModelListDisplay';
import { GEN_MODEL_CHANNEL_TABS, resolveGenModelChannel } from '../../../utils/genModelChannel';

afterEach(() => vi.restoreAllMocks());

function Seedream55Options() {
    const { visibleModels } = useGenModelChannelFilter(DEFAULT_API_CONFIGS);
    return visibleModels.filter(model => formatGenModelChannelLabel(model) === 'Seedream 5.5')
        .map(model => model.id).join(',');
}

it.each([
    ['https://api.soonstudio.ai', 'seedream-5.5-soon'],
    ['https://ai.comfly.org', 'seedream-5.5-api'],
    ['https://ai.t8star.org', 'seedream-5.5-api'],
])('shows one Seedream 5.5 for %s', (baseUrl, expectedId) => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue(baseUrl);
    expect(renderToStaticMarkup(<Seedream55Options />)).toBe(expectedId);
});

function Grok3Visibility() {
    const { visibleModels } = useGenModelChannelFilter(DEFAULT_API_CONFIGS);
    return visibleModels.some(model => model.id === 'grok-3') ? 'shown' : 'hidden';
}

it.each([
    ['https://api.soonstudio.ai', 'hidden'],
    ['https://ai.comfly.org', 'shown'],
    ['https://ai.t8star.org', 'shown'],
])('filters retired Grok3 on Soon while keeping it on Comfly/T8Star (%s)', (baseUrl, expected) => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue(baseUrl);
    expect(renderToStaticMarkup(<Grok3Visibility />)).toBe(expected);
});

function GptImage26SoonOrder() {
    const { visibleModels } = useGenModelChannelFilter(DEFAULT_API_CONFIGS);
    return visibleModels
        .filter(model => model.id.startsWith('gpt-image-2.6'))
        .map(model => formatGenModelChannelLabel(model))
        .join(',');
}

it.each([
    ['https://api.soonstudio.ai', 'GPT Image 2.6,GPT Image 2.6 1K,GPT Image 2.6 Fast,GPT Image 2.6 Pro'],
    ['https://ai.comfly.org', 'GPT Image 2.6 Fast,GPT Image 2.6 Pro'],
])('shows GPT Image 2.6 1K alongside GPT Image 2.6 only on Soon (%s)', (baseUrl, expected) => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue(baseUrl);
    expect(renderToStaticMarkup(<GptImage26SoonOrder />)).toBe(expected);
});

function VideoGatewayScopedLabels() {
    const { visibleModels } = useGenModelChannelFilter(DEFAULT_API_CONFIGS);
    return visibleModels
        .filter(model => [
            'seedance-2.6-soon',
            'seedance-2.6-flash-soon',
            'kling-4.0',
            'kling-4.0-comfly',
            'kling-4.0-flash-comfly',
            'kling-4.5-preview-comfly',
        ].includes(model.id))
        .map(model => `${model.id}:${formatGenModelChannelLabel(model)}`)
        .join('|');
}

it.each([
    ['https://api.soonstudio.ai', 'seedance-2.6-soon:Seedance 2.6|seedance-2.6-flash-soon:Seedance 2.6 Flash|kling-4.0:Kling 4.0'],
    ['https://ai.comfly.org', 'kling-4.0-comfly:Kling 4.0|kling-4.0-flash-comfly:Kling 4.0 Flash|kling-4.5-preview-comfly:Kling 4.5 Preview'],
    ['https://ai.t8star.org', 'kling-4.0-comfly:Kling 4.0|kling-4.0-flash-comfly:Kling 4.0 Flash|kling-4.5-preview-comfly:Kling 4.5 Preview'],
])('splits Soon and Comfly/T8Star video models and strips matching suffix (%s)', (baseUrl, expected) => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue(baseUrl);
    expect(renderToStaticMarkup(<VideoGatewayScopedLabels />)).toBe(expected);
});

function AudioGatewayScopedLabels() {
    const { visibleModels } = useAudioModelChannelFilter(DEFAULT_API_CONFIGS);
    return visibleModels
        .filter(model => model.id === 'seed-audio-1.5-soon')
        .map(model => `${model.id}:${formatGenModelChannelLabel(model)}`)
        .join('|');
}

it.each([
    ['https://api.soonstudio.ai', 'seed-audio-1.5-soon:Seed Audio 1.5'],
    ['https://ai.comfly.org', ''],
    ['https://ai.t8star.org', ''],
])('shows Seed Audio 1.5 only on Soon without suffix (%s)', (baseUrl, expected) => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue(baseUrl);
    expect(renderToStaticMarkup(<AudioGatewayScopedLabels />)).toBe(expected);
});

it('keeps gateway suffix when formatting a model from another gateway', () => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue('https://api.soonstudio.ai');
    const comflyKling = DEFAULT_API_CONFIGS.find(model => model.id === 'kling-4.0-comfly')!;
    expect(formatGenModelChannelLabel(comflyKling)).toBe('Kling 4.0 - Comfly');
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue('https://ai.comfly.org');
    const soonSeedance = DEFAULT_API_CONFIGS.find(model => model.id === 'seedance-2.6-soon')!;
    expect(formatGenModelChannelLabel(soonSeedance)).toBe('Seedance 2.6 - Soon');
});

function ChannelFilterSummary() {
    const { selectedChannel, activeGatewayHidden, visibleModels } = useGenModelChannelFilter(DEFAULT_API_CONFIGS);
    return `${selectedChannel}|${activeGatewayHidden}|${visibleModels.length}|${visibleModels.every(m => resolveGenModelChannel(m) === selectedChannel)}`;
}

it('falls back away from a manually hidden selected channel', () => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue('https://api.soonstudio.ai');
    vi.spyOn(modelListDisplay, 'useModelListDisplay').mockReturnValue({
        hiddenModelIds: [],
        isModelHiddenInList: () => false,
        setModelHiddenInList: () => {},
        clearHiddenModelsInList: () => {},
        filterModelListDisplay: (items) => items,
        showHiddenModelsInGenNodes: false,
        setShowHiddenModelsInGenNodes: () => {},
        selectedGenModelChannel: 'fal',
        setSelectedGenModelChannel: () => {},
        selectedChatModelChannel: 'platform',
        setSelectedChatModelChannel: () => {},
        selectedAudioModelChannel: 'platform',
        setSelectedAudioModelChannel: () => {},
    });
    vi.spyOn(modelChannelVisibility, 'useModelChannelVisibility').mockReturnValue({
        ...modelChannelVisibility.DEFAULT_MODEL_CHANNEL_VISIBILITY,
        hiddenChannels: ['fal'],
    });

    expect(renderToStaticMarkup(<ChannelFilterSummary />)).toMatch(/^platform\|false\|[1-9]\d*\|true$/);
});

it('hides models from a manually hidden active gateway by switching to a visible channel or returning empty', () => {
    vi.spyOn(apiConfigManager, 'getGlobalBaseUrl').mockReturnValue('https://api.soonstudio.ai');
    vi.spyOn(modelChannelVisibility, 'useModelChannelVisibility').mockReturnValue({
        ...modelChannelVisibility.DEFAULT_MODEL_CHANNEL_VISIBILITY,
        hiddenChannels: ['platform:soonstudio'],
    });
    expect(renderToStaticMarkup(<ChannelFilterSummary />)).not.toMatch(/^platform\|false\|[1-9]/);

    vi.spyOn(modelChannelVisibility, 'useModelChannelVisibility').mockReturnValue({
        ...modelChannelVisibility.DEFAULT_MODEL_CHANNEL_VISIBILITY,
        hiddenChannels: [
            'platform:soonstudio',
            ...GEN_MODEL_CHANNEL_TABS.filter((tab) => tab.id !== 'platform').map((tab) => tab.id),
        ],
    });
    expect(renderToStaticMarkup(<ChannelFilterSummary />)).toBe('platform|true|0|true');
});
