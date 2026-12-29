import { sortModelsByVendor } from '../../settings/settingsModelVendor';
import { useCustomProviderSelection, filterCustomProviderModels, useHasCustomModels } from '../../../features/apiAccess/customModelSelection';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { apiConfigManager } from '../../../config';
import { sharedEndpointId } from '../../../config/endpointConnections';
import { useModelListDisplay } from '../../../hooks/useModelListDisplay';
import { getModelProviderDisplayLabel } from '../../../config/api.constants';
import { measureDropdownMenuMinWidth } from '../../../utils/dropdownScrollToSelected';
import { getRunningHubSite, isRunningHubLlmModel, subscribeRunningHubSite } from '../../../utils/runningHubApi';
import { getRunningHubLlmModel } from '../../../config/runningHubLlm';
import { getRunningHubToolModel } from '../../../config/runningHubModels';
import {
    AUDIO_MODEL_CHANNEL_BAR_MIN_WIDTH,
    AUDIO_MODEL_CHANNEL_TABS,
    CHAT_MODEL_CHANNEL_BAR_MIN_WIDTH,
    CHAT_MODEL_CHANNEL_TABS,
    DEFAULT_AUDIO_MODEL_CHANNEL,
    DEFAULT_CHAT_MODEL_CHANNEL,
    DEFAULT_GEN_MODEL_CHANNEL,
    GEN_MODEL_CHANNEL_BAR_MIN_WIDTH,
    GEN_MODEL_CHANNEL_TABS,
    IMAGE_NODE_CHANNEL_TABS,
    TEXT_NODE_CHAT_CHANNEL_TABS,
    filterModelsBySelectedAudioChannel,
    filterModelsBySelectedChatChannel,
    filterModelsBySelectedGenChannel,
    isPlatformModelVisibleForGateway,
    resolveAudioModelChannel,
    resolveChatModelChannel,
    resolveGenModelChannel,
    stripChannelFromModelLabel,
    formatCustomModelLabel,
    type AudioModelChannelId,
    type ChatModelChannelId,
    type GenModelChannelId,
    type ModelChannelTab,
} from '../../../utils/genModelChannel';
import { isAntigravityModel } from '../../../config/antigravityModels';
import { isTauriEnvironment } from '../../../utils/tauriProxy';
import {
    collectNonEmptyChannelValues,
    getModelChannelVisibility,
    isModelChannelManuallyHidden,
    resolveEffectiveModelChannel,
    useConfiguredChannelMap,
    useModelChannelVisibility,
} from '../../../utils/modelChannelVisibility';

type ModelLike = {
    id: string;
    provider?: string;
    modelName?: string;
    url?: string;
};

function orderChannelModels<T extends ModelLike>(list: T[], channel: string, customProviderId: string): T[] {
    const filtered = channel === 'custom' ? filterCustomProviderModels(list, customProviderId)
        // 国内站 LLM 目录只有部分模型
        : channel === 'runninghub' && getRunningHubSite() === 'cn' ? list.filter(model => !isRunningHubLlmModel(model.id) || getRunningHubLlmModel(model.id)?.cn) : list;
    return sortModelsByVendor(filtered);
}

/** 每次打开从当前模型恢复渠道（跳过用户手动隐藏的渠道）；菜单内浏览其它渠道时不强制跳回。 */
export function useRestoreModelChannelOnOpen<C extends string>(open: boolean, model: ModelLike | undefined, onSelect: (channel: C) => void, resolve: (model: ModelLike) => C) {
    const wasOpen = useRef(false);
    useLayoutEffect(() => {
        if (open && !wasOpen.current && model) {
            const nextChannel = resolve(model);
            const gatewayId = sharedEndpointId(apiConfigManager.getGlobalBaseUrl());
            const activeGatewayValue = gatewayId ? `platform:${gatewayId}` : 'platform:current';
            if (!isModelChannelManuallyHidden(nextChannel, activeGatewayValue, getModelChannelVisibility())) {
                onSelect(nextChannel);
            }
        }
        wasOpen.current = open;
    }, [open, model, onSelect, resolve]);
}

export function formatGenModelChannelLabel(config: ModelLike, gatewayId?: string | null): string {
    const resolvedGatewayId = gatewayId === undefined
        ? sharedEndpointId(apiConfigManager.getGlobalBaseUrl())
        : gatewayId;
    return formatCustomModelLabel(stripChannelFromModelLabel(
        getModelProviderDisplayLabel(config.provider ?? ''),
        resolveGenModelChannel(config),
        resolvedGatewayId,
    ), config);
}

export function formatChatModelChannelLabel(config: ModelLike): string {
    return formatCustomModelLabel(stripChannelFromModelLabel(
        getModelProviderDisplayLabel(config.provider ?? ''),
        resolveChatModelChannel(config),
    ), config);
}

function useCustomChannelFallback<C extends string>(
    storedChannel: C,
    defaultChannel: C,
    setSelected: (channel: C) => void,
): C {
    const hasCustomModels = useHasCustomModels();
    const unavailable = storedChannel === 'custom' && !hasCustomModels;
    const selectedChannel = unavailable
        ? defaultChannel
        : storedChannel;

    useEffect(() => {
        if (unavailable) {
            setSelected(defaultChannel);
        }
    }, [defaultChannel, setSelected, unavailable]);

    return selectedChannel;
}

const subscribeGlobalBaseUrl = (listener: () => void) => apiConfigManager.subscribe(listener);
const readGlobalBaseUrl = () => apiConfigManager.getGlobalBaseUrl();

/** 订阅当前中转网关 ID（如 soonstudio / comfly / t8star） */
function useCurrentGatewayId(): string | null {
    const baseUrl = useSyncExternalStore(subscribeGlobalBaseUrl, readGlobalBaseUrl, readGlobalBaseUrl);
    return sharedEndpointId(baseUrl) ?? null;
}

function filterCandidateChannelIds<C extends string>(
    tabs: readonly ModelChannelTab<C>[],
    hasCustomModels: boolean,
): C[] {
    const isDesktop = isTauriEnvironment();
    return tabs
        .filter(
            (tab) =>
                (tab.id !== 'custom' || hasCustomModels)
                && (tab.id !== 'flow-web' || isDesktop),
        )
        .map((tab) => tab.id);
}

export function useGenModelChannelFilter<T extends ModelLike>(
    models: readonly T[],
    opts?: { channels?: readonly ModelChannelTab<GenModelChannelId>[] },
) {
    const gatewayId = useCurrentGatewayId();
    const activeGatewayValue = gatewayId ? `platform:${gatewayId}` : 'platform:current';
    const customProviderId = useCustomProviderSelection();
    const hasCustomModels = useHasCustomModels();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const { selectedGenModelChannel, setSelectedGenModelChannel } = useModelListDisplay();
    const hasGeminiWeb = useMemo(
        () => models.some((model) => resolveGenModelChannel(model) === 'gemini-web'),
        [models],
    );
    const storedChannel = selectedGenModelChannel === 'gemini-web' && !hasGeminiWeb
        ? DEFAULT_GEN_MODEL_CHANNEL : selectedGenModelChannel || DEFAULT_GEN_MODEL_CHANNEL;
    const baseChannel = useCustomChannelFallback(
        storedChannel,
        DEFAULT_GEN_MODEL_CHANNEL,
        setSelectedGenModelChannel,
    );
    const nonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(models, resolveGenModelChannel),
        [models],
    );
    const candidateChannels = useMemo(
        () => filterCandidateChannelIds(
            opts?.channels ?? (hasGeminiWeb ? IMAGE_NODE_CHANNEL_TABS : GEN_MODEL_CHANNEL_TABS),
            hasCustomModels,
        ),
        [opts?.channels, hasGeminiWeb, hasCustomModels],
    );
    const { effectiveChannel: selectedChannel, activeGatewayHidden } = useMemo(
        () => resolveEffectiveModelChannel({
            selectedChannel: baseChannel,
            candidateChannels,
            activeGatewayValue,
            settings: visibility,
            configuredMap,
            nonEmptyChannelValues,
        }),
        [baseChannel, candidateChannels, activeGatewayValue, visibility, configuredMap, nonEmptyChannelValues],
    );

    const visibleModels = useMemo(
        () => activeGatewayHidden && selectedChannel === 'platform'
            ? []
            : orderChannelModels(
                filterModelsBySelectedGenChannel(models, selectedChannel)
                    .filter((model) => selectedChannel !== 'platform' || isPlatformModelVisibleForGateway(model.id, gatewayId))
                    // RH 放大 / 增强 / 分层在图片增强、视频增强、拆分图层面板中使用
                    .filter((model) => !getRunningHubToolModel(model.id)),
                selectedChannel,
                customProviderId,
            ),
        [models, selectedChannel, activeGatewayHidden, customProviderId, gatewayId],
    );

    const onSelectChannel = useCallback((channel: GenModelChannelId) => {
        if (channel === selectedChannel && !(channel === 'platform' && activeGatewayHidden)) return;
        setSelectedGenModelChannel(channel);
    }, [selectedChannel, activeGatewayHidden, setSelectedGenModelChannel]);

    const menuWidth = useMemo(() => {
        const labelWidth = measureDropdownMenuMinWidth(
            visibleModels.map((m) => stripChannelFromModelLabel(
                getModelProviderDisplayLabel(m.provider ?? ''),
                selectedChannel,
                gatewayId,
            )),
            { minPx: GEN_MODEL_CHANNEL_BAR_MIN_WIDTH, padPx: 56 },
        );
        return Math.max(labelWidth, GEN_MODEL_CHANNEL_BAR_MIN_WIDTH);
    }, [selectedChannel, visibleModels, gatewayId]);

    return { visibleModels, selectedChannel, onSelectChannel, menuWidth, activeGatewayHidden };
}

export function useChatModelChannelFilter<T extends ModelLike>(
    models: readonly T[],
    opts?: { channels?: readonly ModelChannelTab<ChatModelChannelId>[] },
) {
    const gatewayId = useCurrentGatewayId();
    const isSoonGateway = gatewayId === 'soonstudio';
    const activeGatewayValue = gatewayId ? `platform:${gatewayId}` : 'platform:current';
    const customProviderId = useCustomProviderSelection();
    const hasCustomModels = useHasCustomModels();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const runningHubSite = useSyncExternalStore(subscribeRunningHubSite, getRunningHubSite, getRunningHubSite);
    const { selectedChatModelChannel, setSelectedChatModelChannel } = useModelListDisplay();
    const hasAntigravity = useMemo(
        () => models.some((model) => isAntigravityModel(model.id)),
        [models],
    );
    const storedChannel = (selectedChatModelChannel === 'antigravity' || selectedChatModelChannel === 'gemini-web')
        && !models.some((model) => resolveChatModelChannel(model) === selectedChatModelChannel)
        ? DEFAULT_CHAT_MODEL_CHANNEL : selectedChatModelChannel || DEFAULT_CHAT_MODEL_CHANNEL;
    const baseChannel = useCustomChannelFallback(
        storedChannel,
        DEFAULT_CHAT_MODEL_CHANNEL,
        setSelectedChatModelChannel,
    );
    const nonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(models, resolveChatModelChannel),
        [models],
    );
    const candidateChannels = useMemo(
        () => filterCandidateChannelIds(
            opts?.channels ?? (hasAntigravity ? TEXT_NODE_CHAT_CHANNEL_TABS : CHAT_MODEL_CHANNEL_TABS),
            hasCustomModels,
        ),
        [opts?.channels, hasAntigravity, hasCustomModels],
    );
    const { effectiveChannel: selectedChannel, activeGatewayHidden } = useMemo(
        () => resolveEffectiveModelChannel({
            selectedChannel: baseChannel,
            candidateChannels,
            activeGatewayValue,
            settings: visibility,
            configuredMap,
            nonEmptyChannelValues,
        }),
        [baseChannel, candidateChannels, activeGatewayValue, visibility, configuredMap, nonEmptyChannelValues],
    );

    const visibleModels = useMemo(
        () => activeGatewayHidden && selectedChannel === 'platform'
            ? []
            : orderChannelModels(
                filterModelsBySelectedChatChannel(models, selectedChannel, isSoonGateway),
                selectedChannel,
                customProviderId,
            ),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 站点切换时重新筛选
        [models, selectedChannel, activeGatewayHidden, customProviderId, runningHubSite, isSoonGateway],
    );

    const onSelectChannel = useCallback((channel: ChatModelChannelId) => {
        if (channel === selectedChannel && !(channel === 'platform' && activeGatewayHidden)) return;
        setSelectedChatModelChannel(channel);
    }, [selectedChannel, activeGatewayHidden, setSelectedChatModelChannel]);

    const menuWidth = useMemo(() => {
        const labelWidth = measureDropdownMenuMinWidth(
            visibleModels.map((m) => stripChannelFromModelLabel(
                getModelProviderDisplayLabel(m.provider ?? ''),
                selectedChannel,
            )),
            { minPx: CHAT_MODEL_CHANNEL_BAR_MIN_WIDTH, padPx: 56 },
        );
        return Math.max(labelWidth, CHAT_MODEL_CHANNEL_BAR_MIN_WIDTH);
    }, [selectedChannel, visibleModels]);

    return { visibleModels, selectedChannel, onSelectChannel, menuWidth, activeGatewayHidden };
}

export function useAudioModelChannelFilter<T extends ModelLike>(
    models: readonly T[],
    opts?: { channels?: readonly ModelChannelTab<AudioModelChannelId>[] },
) {
    const gatewayId = useCurrentGatewayId();
    const activeGatewayValue = gatewayId ? `platform:${gatewayId}` : 'platform:current';
    const customProviderId = useCustomProviderSelection();
    const hasCustomModels = useHasCustomModels();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const { selectedAudioModelChannel, setSelectedAudioModelChannel } = useModelListDisplay();
    const storedChannel = selectedAudioModelChannel || DEFAULT_AUDIO_MODEL_CHANNEL;
    const baseChannel = useCustomChannelFallback(
        storedChannel,
        DEFAULT_AUDIO_MODEL_CHANNEL,
        setSelectedAudioModelChannel,
    );
    const nonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(models, resolveAudioModelChannel),
        [models],
    );
    const candidateChannels = useMemo(
        () => filterCandidateChannelIds(
            opts?.channels ?? AUDIO_MODEL_CHANNEL_TABS,
            hasCustomModels,
        ),
        [opts?.channels, hasCustomModels],
    );
    const { effectiveChannel: selectedChannel, activeGatewayHidden } = useMemo(
        () => resolveEffectiveModelChannel({
            selectedChannel: baseChannel,
            candidateChannels,
            activeGatewayValue,
            settings: visibility,
            configuredMap,
            nonEmptyChannelValues,
        }),
        [baseChannel, candidateChannels, activeGatewayValue, visibility, configuredMap, nonEmptyChannelValues],
    );

    const visibleModels = useMemo(
        () => activeGatewayHidden && selectedChannel === 'platform'
            ? []
            : orderChannelModels(
                filterModelsBySelectedAudioChannel(models, selectedChannel)
                    .filter((model) => selectedChannel !== 'platform' || isPlatformModelVisibleForGateway(model.id, gatewayId)),
                selectedChannel,
                customProviderId,
            ),
        [models, selectedChannel, activeGatewayHidden, customProviderId, gatewayId],
    );

    const onSelectChannel = useCallback((channel: AudioModelChannelId) => {
        if (channel === selectedChannel && !(channel === 'platform' && activeGatewayHidden)) return;
        setSelectedAudioModelChannel(channel);
    }, [selectedChannel, activeGatewayHidden, setSelectedAudioModelChannel]);

    const menuWidth = useMemo(() => {
        const labelWidth = measureDropdownMenuMinWidth(
            visibleModels.map((m) => stripChannelFromModelLabel(
                getModelProviderDisplayLabel(m.provider ?? '') || String(m.id || ''),
                selectedChannel,
                gatewayId,
            )),
            { minPx: AUDIO_MODEL_CHANNEL_BAR_MIN_WIDTH, padPx: 56 },
        );
        return Math.max(labelWidth, AUDIO_MODEL_CHANNEL_BAR_MIN_WIDTH);
    }, [selectedChannel, visibleModels, gatewayId]);

    return { visibleModels, selectedChannel, onSelectChannel, menuWidth, activeGatewayHidden };
}
