import React from 'react';
import {
    CANVAS_GRID_DOT_SIZE_MAX,
    CANVAS_GRID_DOT_SIZE_MIN,
    CANVAS_GRID_SPACING_MAX,
    CANVAS_GRID_SPACING_MIN,
    formatCanvasGridDotSizeLabel,
    formatCanvasGridSpacingLabel,
} from '../../../config/canvasGrid';
import {
    LOCATE_ANIMATION_MAX_NODES_MAX,
    LOCATE_ANIMATION_MAX_NODES_MIN,
    LOCATE_ANIMATION_MAX_NODES_STEP,
    formatLocateAnimationMaxNodesLabel,
} from '../../../app/viewportFocus/locateAnimation';
import { FeatureModeRow, FeatureMoreSection, FeatureSliderRow, FeatureToggleRow } from '../canvasFeatureRows';
import { TaskNotificationSettings } from '../../settings/TaskNotificationSettings';
import { setCompactPromptParams, useCompactPromptParams } from '../../../utils/compactPromptParams';
import {
    HISTORY_PANEL_STYLE_OPTIONS,
    setHistoryPanelStyle,
    useHistoryPanelStyle,
    type HistoryPanelStyle,
} from '../../../utils/historyPanelStyle';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface CanvasFeatureCanvasPaneProps {
    followDownstreamOnDrag?: boolean;
    onFollowDownstreamOnDragToggle?: () => void;
    showCanvasGrid?: boolean;
    onCanvasGridToggle?: () => void;
    showCanvasSnap?: boolean;
    onCanvasSnapToggle?: () => void;
    showCanvasMinimap?: boolean;
    onCanvasMinimapToggle?: () => void;
    canvasGridSpacing?: number;
    onCanvasGridSpacingChange?: (value: number) => void;
    canvasGridDotSize?: number;
    onCanvasGridDotSizeChange?: (value: number) => void;
    showAlignmentGuides?: boolean;
    onAlignmentGuidesToggle?: () => void;
    locateAnimationMaxNodes?: number;
    onLocateAnimationMaxNodesChange?: (value: number) => void;
    showCanvasBgGlow?: boolean;
    onCanvasBgGlowToggle?: () => void;
}

export const CanvasFeatureCanvasPane: React.FC<CanvasFeatureCanvasPaneProps> = ({
    followDownstreamOnDrag = false,
    onFollowDownstreamOnDragToggle,
    showCanvasGrid = true,
    onCanvasGridToggle,
    showCanvasSnap = false,
    onCanvasSnapToggle,
    showCanvasMinimap = true,
    onCanvasMinimapToggle,
    canvasGridSpacing = 20,
    onCanvasGridSpacingChange,
    canvasGridDotSize = 0.5,
    onCanvasGridDotSizeChange,
    showAlignmentGuides = true,
    onAlignmentGuidesToggle,
    locateAnimationMaxNodes = 100,
    onLocateAnimationMaxNodesChange,
    showCanvasBgGlow = false,
    onCanvasBgGlowToggle,
}) => {
    useUiLanguage();
    const compactPromptParams = useCompactPromptParams();
    const historyPanelStyle = useHistoryPanelStyle();
    const hasMoreControls = Boolean(
        onCanvasGridSpacingChange ||
        onCanvasGridDotSizeChange ||
        onAlignmentGuidesToggle ||
        onCanvasBgGlowToggle ||
        onLocateAnimationMaxNodesChange,
    );
    const moreSummary = [
        onCanvasGridSpacingChange ? formatCanvasGridSpacingLabel(canvasGridSpacing) : '',
        onCanvasGridDotSizeChange ? formatCanvasGridDotSizeLabel(canvasGridDotSize) : '',
        onAlignmentGuidesToggle ? `${tUi('辅助线')} ${tUi(showAlignmentGuides ? '开' : '关')}` : '',
        onCanvasBgGlowToggle ? `${tUi('光晕')} ${tUi(showCanvasBgGlow ? '开' : '关')}` : '',
    ].filter(Boolean).join(' · ');

    return (
        <div className="space-y-6">
            <TaskNotificationSettings />
            <FeatureModeRow
                title={tUi("生成历史样式")}
                description={tUi("双列纯图画廊或单列卡片。")}
                value={historyPanelStyle}
                options={HISTORY_PANEL_STYLE_OPTIONS.map((option) => ({
                    id: option.id,
                    label: tUi(option.label),
                }))}
                onChange={(id) => setHistoryPanelStyle(id as HistoryPanelStyle)}
            />
            <FeatureToggleRow
                title={tUi("简约提示词参数")}
                description={tUi("附加参数收进「…」。")}
                checked={compactPromptParams}
                onToggle={() => setCompactPromptParams(!compactPromptParams)}
            />
            <FeatureToggleRow
                title={tUi("跟随")}
                description={tUi("拖动时带动下游节点。")}
                checked={followDownstreamOnDrag}
                onToggle={onFollowDownstreamOnDragToggle}
            />
            <FeatureToggleRow
                title={tUi("网格")}
                description={tUi("显示点阵背景。")}
                checked={showCanvasGrid}
                onToggle={onCanvasGridToggle}
            />
            <FeatureToggleRow
                title={tUi("吸附")}
                description={tUi("拖动时对齐网格。")}
                checked={showCanvasSnap}
                onToggle={onCanvasSnapToggle}
            />
            <FeatureToggleRow
                title={tUi("导航")}
                description={tUi("显示小地图。")}
                checked={showCanvasMinimap}
                onToggle={onCanvasMinimapToggle}
            />
            {hasMoreControls && (
                <FeatureMoreSection title={tUi("网格与高级调节")} summary={moreSummary}>
                    <FeatureSliderRow
                        title={tUi("网格间隙")}
                        description={tUi("点阵间距。")}
                        min={CANVAS_GRID_SPACING_MIN}
                        max={CANVAS_GRID_SPACING_MAX}
                        step={1}
                        value={canvasGridSpacing}
                        valueLabel={formatCanvasGridSpacingLabel(canvasGridSpacing)}
                        onChange={onCanvasGridSpacingChange}
                    />
                    <FeatureSliderRow
                        title={tUi("网格点")}
                        description={tUi("圆点大小。")}
                        min={CANVAS_GRID_DOT_SIZE_MIN}
                        max={CANVAS_GRID_DOT_SIZE_MAX}
                        step="any"
                        value={canvasGridDotSize}
                        valueLabel={formatCanvasGridDotSizeLabel(canvasGridDotSize)}
                        formatValue={formatCanvasGridDotSizeLabel}
                        onChange={onCanvasGridDotSizeChange}
                    />
                    <FeatureToggleRow
                        title={tUi("对齐辅助线")}
                        description={tUi("吸附时显示参考线。")}
                        checked={showAlignmentGuides}
                        onToggle={onAlignmentGuidesToggle}
                    />
                    <FeatureToggleRow
                        title={tUi("背景光晕")}
                        description={tUi("顶部柔和氛围光。")}
                        checked={showCanvasBgGlow}
                        onToggle={onCanvasBgGlowToggle}
                    />
                    <FeatureSliderRow
                        title={tUi("定位动画上限")}
                        description={tUi("超出后定位改为瞬时跳转。")}
                        min={LOCATE_ANIMATION_MAX_NODES_MIN}
                        max={LOCATE_ANIMATION_MAX_NODES_MAX}
                        step={LOCATE_ANIMATION_MAX_NODES_STEP}
                        value={locateAnimationMaxNodes}
                        valueLabel={formatLocateAnimationMaxNodesLabel(locateAnimationMaxNodes)}
                        formatValue={formatLocateAnimationMaxNodesLabel}
                        onChange={onLocateAnimationMaxNodesChange}
                    />
                </FeatureMoreSection>
            )}
        </div>
    );
};
