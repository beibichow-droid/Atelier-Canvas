import React from 'react';
import {
    CONNECTION_LINE_STROKE_MAX,
    CONNECTION_LINE_STROKE_MIN,
    CONNECTION_LINE_STROKE_STEP,
    formatConnectionLineStrokeLabel,
} from '../../Canvas/ConnectionsLayerDirect';
import {
    CONNECTION_HIT_WIDTH_MAX,
    CONNECTION_HIT_WIDTH_MIN,
    CONNECTION_HIT_WIDTH_STEP,
    formatConnectionHitWidthLabel,
} from '../../../utils/staticConnectionHit';
import { GENERATION_CONNECTION_FLOW_MODE_OPTIONS } from '../../../utils/generationConnectionFlowMode';
import type { GenerationConnectionFlowMode } from '../../../utils/generationConnectionFlowMode';
import { CONNECTION_FLOW_DEFAULTS, type ConnectionFlowSettings } from '../../../utils/connectionFlowAppearance';
import { setConnectionLineStrokeLive } from '../../../utils/connectionLineStrokeLive';
import {
    CONNECTION_LINE_COLOR_DEFAULT_DARK,
    CONNECTION_LINE_COLOR_DEFAULT_LIGHT,
    CONNECTION_LINE_COLOR_PRESETS_DARK,
    CONNECTION_LINE_COLOR_PRESETS_LIGHT,
    CONNECTION_LINE_COLOR_RECENT_KEY_DARK,
    CONNECTION_LINE_COLOR_RECENT_KEY_LIGHT,
} from '../../../utils/connectionLineColor';
import { FeatureColorRow, FeatureModeRow, FeatureMoreSection, FeatureSliderRow, FeatureToggleRow } from '../canvasFeatureRows';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface CanvasFeatureConnectionPaneProps {
    showAllCanvasConnections?: boolean;
    onShowAllCanvasConnectionsToggle?: () => void;
    enableConnectWireTilt?: boolean;
    onEnableConnectWireTiltToggle?: () => void;
    enableConnectWireMarquee?: boolean;
    onEnableConnectWireMarqueeToggle?: () => void;
    enableGenerationConnectionFlow?: boolean;
    onEnableGenerationConnectionFlowToggle?: () => void;
    generationConnectionFlowMode?: GenerationConnectionFlowMode;
    onGenerationConnectionFlowModeChange?: (mode: GenerationConnectionFlowMode) => void;
    connectionFlowSettings?: Readonly<ConnectionFlowSettings>;
    onConnectionFlowSettingsChange?: (settings: ConnectionFlowSettings) => void;
    connectionLineStrokeWidth?: number;
    onConnectionLineStrokeWidthChange?: (value: number) => void;
    connectionLineOpacityPercent?: number;
    onConnectionLineOpacityPercentChange?: (value: number) => void;
    connectionHitWidth?: number;
    onConnectionHitWidthChange?: (value: number) => void;
    isDark?: boolean;
    connectionLineColor?: string;
    onConnectionLineColorChange?: (value: string) => void;
}

export const CanvasFeatureConnectionPane: React.FC<CanvasFeatureConnectionPaneProps> = ({
    showAllCanvasConnections = false,
    onShowAllCanvasConnectionsToggle,
    enableConnectWireTilt = true,
    onEnableConnectWireTiltToggle,
    enableConnectWireMarquee = true,
    onEnableConnectWireMarqueeToggle,
    enableGenerationConnectionFlow = true,
    onEnableGenerationConnectionFlowToggle,
    generationConnectionFlowMode = 'default',
    onGenerationConnectionFlowModeChange,
    connectionFlowSettings = CONNECTION_FLOW_DEFAULTS,
    onConnectionFlowSettingsChange,
    connectionLineStrokeWidth = 0.75,
    onConnectionLineStrokeWidthChange,
    connectionLineOpacityPercent = 100,
    onConnectionLineOpacityPercentChange,
    connectionHitWidth = 16,
    onConnectionHitWidthChange,
    isDark = true,
    connectionLineColor,
    onConnectionLineColorChange,
}) => {
    useUiLanguage();
    const handleFlowMode = (id: string) => {
        if (onGenerationConnectionFlowModeChange) {
            onGenerationConnectionFlowModeChange(id as GenerationConnectionFlowMode);
            return;
        }
        onEnableGenerationConnectionFlowToggle?.();
    };
    const defaultLineColor = isDark ? CONNECTION_LINE_COLOR_DEFAULT_DARK : CONNECTION_LINE_COLOR_DEFAULT_LIGHT;
    const lineFollowsFlow = enableGenerationConnectionFlow && generationConnectionFlowMode !== 'off'
        && (!connectionLineColor || connectionLineColor === defaultLineColor);

    const hasMoreControls = Boolean(
        onEnableConnectWireTiltToggle ||
        onEnableConnectWireMarqueeToggle ||
        onConnectionHitWidthChange ||
        onConnectionLineOpacityPercentChange,
    );
    const moreSummary = [
        onEnableConnectWireTiltToggle ? `${tUi('3D')} ${tUi(enableConnectWireTilt ? '开' : '关')}` : '',
        onEnableConnectWireMarqueeToggle ? `${tUi('跑马灯')} ${tUi(enableConnectWireMarquee ? '开' : '关')}` : '',
        onConnectionHitWidthChange ? `${tUi('热区')} ${formatConnectionHitWidthLabel(connectionHitWidth)}` : '',
        onConnectionLineOpacityPercentChange ? `${connectionLineOpacityPercent}%` : '',
    ].filter(Boolean).join(' · ');

    return (
        <div className="space-y-6">
            <FeatureToggleRow
                title={showAllCanvasConnections ? tUi("连线全显") : tUi("连线半显")}
                description={tUi("全显绘制全部连线；半显自动精简。")}
                checked={showAllCanvasConnections}
                onToggle={onShowAllCanvasConnectionsToggle}
            />
            {(onGenerationConnectionFlowModeChange || onEnableGenerationConnectionFlowToggle) && (
                <FeatureModeRow
                    title={tUi("流光动画")}
                    description={tUi("交互与生成时的连线流光。")}
                    value={
                        onGenerationConnectionFlowModeChange
                            ? generationConnectionFlowMode
                            : enableGenerationConnectionFlow
                              ? 'default'
                              : 'off'
                    }
                    options={onGenerationConnectionFlowModeChange ? GENERATION_CONNECTION_FLOW_MODE_OPTIONS
                        : GENERATION_CONNECTION_FLOW_MODE_OPTIONS.filter(option => option.id !== 'custom')}
                    onChange={handleFlowMode}
                />
            )}
            {generationConnectionFlowMode === 'custom' && onConnectionFlowSettingsChange && (
                <div className="space-y-5">
                    <FeatureColorRow title={tUi("流光起始色")} isDark={isDark}
                        value={connectionFlowSettings.startColor} defaultValue={CONNECTION_FLOW_DEFAULTS.startColor}
                        recentStorageKey="qiaodoumayi_connection_flow_recent_colors"
                        presets={['#e89448', '#f59e0b', '#38bdf8', '#a78bfa', '#fb7185']}
                        onChange={startColor => onConnectionFlowSettingsChange({ ...connectionFlowSettings, startColor })} />
                    <FeatureColorRow title={tUi("流光结束色")} isDark={isDark}
                        value={connectionFlowSettings.endColor} defaultValue={CONNECTION_FLOW_DEFAULTS.endColor}
                        recentStorageKey="qiaodoumayi_connection_flow_recent_colors"
                        presets={['#c59a55', '#fde68a', '#2dd4bf', '#f472b6', '#818cf8']}
                        onChange={endColor => onConnectionFlowSettingsChange({ ...connectionFlowSettings, endColor })} />
                    <FeatureSliderRow title={tUi("流光速度")} min={0.5} max={2} step={0.1}
                        value={connectionFlowSettings.speed} valueLabel={`${connectionFlowSettings.speed.toFixed(1)}×`}
                        formatValue={speed => `${speed.toFixed(1)}×`} commitOnRelease
                        onChange={speed => onConnectionFlowSettingsChange({ ...connectionFlowSettings, speed })} />
                </div>
            )}
            <FeatureSliderRow
                title={tUi("连线粗细")}
                description={tUi("描边宽度，松手保存。")}
                min={CONNECTION_LINE_STROKE_MIN}
                max={CONNECTION_LINE_STROKE_MAX}
                step={CONNECTION_LINE_STROKE_STEP}
                value={connectionLineStrokeWidth}
                valueLabel={formatConnectionLineStrokeLabel(connectionLineStrokeWidth)}
                formatValue={formatConnectionLineStrokeLabel}
                commitOnRelease
                onLiveChange={setConnectionLineStrokeLive}
                onChange={onConnectionLineStrokeWidthChange}
            />
            <FeatureColorRow
                title={tUi("连线颜色")}
                description={tUi("默认随流光，暗/亮色分别保存。")}
                isDark={isDark}
                value={
                    lineFollowsFlow
                        ? (generationConnectionFlowMode === 'custom' ? connectionFlowSettings : CONNECTION_FLOW_DEFAULTS).startColor
                        : connectionLineColor ?? defaultLineColor
                }
                defaultValue={isDark ? CONNECTION_LINE_COLOR_DEFAULT_DARK : CONNECTION_LINE_COLOR_DEFAULT_LIGHT}
                onChange={onConnectionLineColorChange}
                presets={isDark ? CONNECTION_LINE_COLOR_PRESETS_DARK : CONNECTION_LINE_COLOR_PRESETS_LIGHT}
                recentStorageKey={
                    isDark ? CONNECTION_LINE_COLOR_RECENT_KEY_DARK : CONNECTION_LINE_COLOR_RECENT_KEY_LIGHT
                }
            />
            {hasMoreControls && (
                <FeatureMoreSection title={tUi("更多效果与热区")} summary={moreSummary}>
                    <FeatureToggleRow
                        title={tUi("3D 倾斜")}
                        description={tUi("随节点高度差轻微透视。")}
                        checked={enableConnectWireTilt}
                        onToggle={onEnableConnectWireTiltToggle}
                    />
                    <FeatureToggleRow
                        title={tUi("跑马灯")}
                        description={tUi("选中连线时播放描边。")}
                        checked={enableConnectWireMarquee}
                        onToggle={onEnableConnectWireMarqueeToggle}
                    />
                    <FeatureSliderRow
                        title={tUi("连线命中范围")}
                        description={tUi("点选热区，不影响粗细。")}
                        min={CONNECTION_HIT_WIDTH_MIN}
                        max={CONNECTION_HIT_WIDTH_MAX}
                        step={CONNECTION_HIT_WIDTH_STEP}
                        value={connectionHitWidth}
                        valueLabel={formatConnectionHitWidthLabel(connectionHitWidth)}
                        formatValue={formatConnectionHitWidthLabel}
                        commitOnRelease
                        onChange={onConnectionHitWidthChange}
                    />
                    <FeatureSliderRow
                        title={tUi("连线透明")}
                        description={tUi("静态连线不透明度。")}
                        min={5}
                        max={100}
                        step={1}
                        value={connectionLineOpacityPercent}
                        valueLabel={`${connectionLineOpacityPercent}%`}
                        onChange={onConnectionLineOpacityPercentChange}
                    />
                </FeatureMoreSection>
            )}
        </div>
    );
};
