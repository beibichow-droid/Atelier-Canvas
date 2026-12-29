import React from 'react';
import { FeatureModeRow, FeatureToggleRow } from '../canvasFeatureRows';
import { SettingsPreferenceRow } from '../../settings/SettingsPreferenceRow';
import {
    MODEL_CHANNEL_STYLE_OPTIONS,
    setModelChannelStyle,
    useModelChannelStyle,
    type ModelChannelStyle,
} from '../../../utils/modelChannelStyle';
import {
    MODEL_CHANNEL_CATALOG,
    MODEL_CHANNEL_GROUP_LABELS,
    isChannelEnabledBySettings,
    keepOnlyConfiguredChannels,
    patchModelChannelVisibility,
    resetModelChannelVisibility,
    setAllChannelsVisible,
    toggleChannelHidden,
    useConfiguredChannelMap,
    useModelChannelVisibility,
    type ModelChannelGroupId,
} from '../../../utils/modelChannelVisibility';
import { isTauriEnvironment } from '../../../utils/tauriProxy';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';

const CHANNEL_GROUPS: readonly ModelChannelGroupId[] = ['gateway', 'thirdParty', 'officialLocal'];

export const CanvasFeatureModelChannelPane: React.FC = () => {
    useUiLanguage();
    const channelStyle = useModelChannelStyle();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const isDesktop = isTauriEnvironment();

    const availableEntries = MODEL_CHANNEL_CATALOG.filter((entry) => !entry.desktopOnly || isDesktop);
    const enabledCount = availableEntries.filter((entry) =>
        isChannelEnabledBySettings(entry.value, visibility, configuredMap),
    ).length;
    const configuredCount = availableEntries.filter((entry) => configuredMap[entry.value]).length;

    const activeStyleMeta = MODEL_CHANNEL_STYLE_OPTIONS.find((item) => item.id === channelStyle);

    return (
        <div className="space-y-7">
            <FeatureModeRow
                title={tUi('模型列表样式')}
                description={
                    activeStyleMeta
                        ? tUi(activeStyleMeta.description)
                        : tUi('切换模型下拉菜单布局。')
                }
                value={channelStyle}
                options={MODEL_CHANNEL_STYLE_OPTIONS.map((option) => ({
                    id: option.id,
                    label: tUi(option.label),
                }))}
                onChange={(id) => setModelChannelStyle(id as ModelChannelStyle)}
            />

            <FeatureToggleRow
                title={tUi('自动隐藏未配置渠道')}
                description={tUi('隐藏未填 Key 的渠道，已选中的保留。')}
                checked={visibility.autoHideUnconfigured}
                onToggle={() =>
                    patchModelChannelVisibility({
                        autoHideUnconfigured: !visibility.autoHideUnconfigured,
                    })
                }
            />

            <FeatureToggleRow
                title={tUi('隐藏当前无模型的空渠道')}
                description={tUi('隐藏当前类型下无模型的渠道。')}
                checked={visibility.hideEmptyChannels}
                onToggle={() =>
                    patchModelChannelVisibility({
                        hideEmptyChannels: !visibility.hideEmptyChannels,
                    })
                }
            />

            <SettingsPreferenceRow
                title={tUi('自定义显示渠道')}
                description={
                    <span>
                        {tUi('已显示')} {enabledCount}/{availableEntries.length} · {tUi('已配置')} {configuredCount}（{tUi('绿点为可用')}）
                    </span>
                }
                action={
                    <div className="settings-mode-pills">
                        <button
                            type="button"
                            onClick={keepOnlyConfiguredChannels}
                            className={`settings-pill-btn${visibility.autoHideUnconfigured && visibility.hiddenChannels.length === 0 ? ' is-active' : ''}`}
                        >
                            {tUi('仅留已配置')}
                        </button>
                        <button
                            type="button"
                            onClick={setAllChannelsVisible}
                            className={`settings-pill-btn${!visibility.autoHideUnconfigured && visibility.hiddenChannels.length === 0 ? ' is-active' : ''}`}
                        >
                            {tUi('全部显示')}
                        </button>
                        <button
                            type="button"
                            onClick={resetModelChannelVisibility}
                            className="settings-pill-btn"
                        >
                            {tUi('恢复默认')}
                        </button>
                    </div>
                }
            >
                <div className="mt-4 space-y-4">
                    {CHANNEL_GROUPS.map((groupId) => {
                        const entries = availableEntries.filter((item) => item.group === groupId);
                        if (entries.length === 0) return null;
                        return (
                            <div key={groupId} className="space-y-2">
                                <div className="text-[11px] font-medium opacity-55">
                                    {tUi(MODEL_CHANNEL_GROUP_LABELS[groupId])}
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                    {entries.map((entry) => {
                                        const visible = isChannelEnabledBySettings(
                                            entry.value,
                                            visibility,
                                            configuredMap,
                                        );
                                        const configured = Boolean(configuredMap[entry.value]);
                                        return (
                                            <button
                                                key={entry.value}
                                                type="button"
                                                aria-pressed={visible}
                                                onClick={() => toggleChannelHidden(entry.value, configuredMap)}
                                                className={`settings-pill-btn flex items-center justify-between gap-2 px-3 py-2 text-left transition-all ${
                                                    visible ? 'is-active' : 'opacity-50 hover:opacity-80'
                                                }`}
                                                style={{ width: '100%', justifyContent: 'space-between' }}
                                                title={
                                                    configured
                                                        ? `${tUi(entry.label)} · ${tUi('已配置')}`
                                                        : `${tUi(entry.label)} · ${tUi('未配置')}`
                                                }
                                            >
                                                <span className="flex items-center gap-2 min-w-0">
                                                    <span
                                                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                                                        style={{
                                                            backgroundColor: configured
                                                                ? '#22c55e'
                                                                : 'rgba(148, 163, 184, 0.55)',
                                                        }}
                                                        aria-hidden
                                                    />
                                                    <span className="truncate text-[12px] font-medium">
                                                        {tUi(entry.label)}
                                                    </span>
                                                </span>
                                                <span className="shrink-0 text-[10px] opacity-70">
                                                    {visible ? tUi('显示') : tUi('隐藏')}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </SettingsPreferenceRow>
        </div>
    );
};
