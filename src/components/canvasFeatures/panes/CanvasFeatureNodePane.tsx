import React from 'react';
import { GENERATION_NODE_ANIMATION_MODE_OPTIONS } from '../../../utils/generationNodeAnimationMode';
import type { GenerationNodeAnimationMode } from '../../../utils/generationNodeAnimationMode';
import { setNodeDragLiftEnabled, useNodeDragLiftEnabled } from '../../../utils/nodeDragLift';
import { setPromptExpandMode, usePromptExpandMode } from '../../../utils/promptExpandMode';
import {
    PROMPT_PANEL_STYLE_OPTIONS,
    parsePromptPanelStyle,
    setPromptPanelStyle,
    usePromptPanelStyle,
} from '../../../utils/promptPanelStyle';
import {
    NODE_TOP_TOOLBAR_STYLE_OPTIONS,
    parseNodeTopToolbarStyle,
    setNodeTopToolbarStyle,
    useNodeTopToolbarStyle,
} from '../../../utils/nodeTopToolbarStyle';
import {
    MODEL_ROUTE_FOOTER_MODE_OPTIONS,
    parseModelRouteFooterMode,
    setModelRouteFooterMode,
    useModelRouteFooterMode,
} from '../../../utils/modelRouteFooterMode';
import { FeatureModeRow, FeatureMoreSection, FeatureToggleRow } from '../canvasFeatureRows';
import {
    FLOW_GENERATION_PALETTES,
    setFlowGenerationPalette,
    useFlowGenerationPaletteId,
} from '../../../utils/flowGenerationPalette';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface CanvasFeatureNodePaneProps {
    showNodeDeleteButton?: boolean;
    onNodeDeleteButtonToggle?: () => void;
    showCanvasGenerationTimer?: boolean;
    onCanvasGenerationTimerToggle?: () => void;
    enableGenerationNodeAnimation?: boolean;
    onEnableGenerationNodeAnimationToggle?: () => void;
    generationNodeAnimationMode?: GenerationNodeAnimationMode;
    onGenerationNodeAnimationModeChange?: (mode: GenerationNodeAnimationMode) => void;
    hideAllInputImagePreviews?: boolean;
    onHideAllInputImagePreviewsToggle?: () => void;
}

export const CanvasFeatureNodePane: React.FC<CanvasFeatureNodePaneProps> = ({
    showNodeDeleteButton = true,
    onNodeDeleteButtonToggle,
    showCanvasGenerationTimer = true,
    onCanvasGenerationTimerToggle,
    enableGenerationNodeAnimation = true,
    onEnableGenerationNodeAnimationToggle,
    generationNodeAnimationMode = 'default',
    onGenerationNodeAnimationModeChange,
    hideAllInputImagePreviews = false,
    onHideAllInputImagePreviewsToggle,
}) => {
    useUiLanguage();
    const promptExpandMode = usePromptExpandMode();
    const promptPanelStyle = usePromptPanelStyle();
    const nodeTopToolbarStyle = useNodeTopToolbarStyle();
    const modelRouteFooterMode = useModelRouteFooterMode();
    const nodeDragLiftEnabled = useNodeDragLiftEnabled();
    const flowPaletteId = useFlowGenerationPaletteId();
    const handleAnimMode = (id: string) => {
        if (onGenerationNodeAnimationModeChange) {
            onGenerationNodeAnimationModeChange(id as GenerationNodeAnimationMode);
            return;
        }
        onEnableGenerationNodeAnimationToggle?.();
    };

    const detailSummary = [
        `${tUi('抬起')} ${tUi(nodeDragLiftEnabled ? '开' : '关')}`,
        onNodeDeleteButtonToggle ? `${tUi('叉叉')} ${tUi(showNodeDeleteButton ? '开' : '关')}` : '',
        onCanvasGenerationTimerToggle ? `${tUi('秒表')} ${tUi(showCanvasGenerationTimer ? '开' : '关')}` : '',
        onHideAllInputImagePreviewsToggle ? `${tUi('隐藏输入图')} ${tUi(hideAllInputImagePreviews ? '开' : '关')}` : '',
    ].filter(Boolean).join(' · ');

    return (
        <div className="space-y-6">
            <FeatureModeRow
                title={tUi("提示词放大")}
                description={tUi("节点内拉高，或居中弹出编辑。")}
                value={promptExpandMode}
                options={[
                    { id: 'inline', label: tUi("节点内") },
                    { id: 'popup', label: tUi("弹出") },
                ]}
                onChange={(id) => setPromptExpandMode(id === 'popup' ? 'popup' : 'inline')}
            />
            <FeatureModeRow
                title={tUi("提示词面板风格")}
                description={tUi("输入框与参数弹层的视觉样式。")}
                value={promptPanelStyle}
                options={PROMPT_PANEL_STYLE_OPTIONS.map((opt) => ({
                    id: opt.id,
                    label: tUi(opt.label),
                }))}
                onChange={(id) => setPromptPanelStyle(parsePromptPanelStyle(id))}
            />
            <FeatureModeRow
                title={tUi("节点工具栏风格")}
                description={tUi("节点上方工具栏与菜单的展开方式。")}
                value={nodeTopToolbarStyle}
                options={NODE_TOP_TOOLBAR_STYLE_OPTIONS.map((opt) => ({
                    id: opt.id,
                    label: tUi(opt.label),
                }))}
                onChange={(id) => setNodeTopToolbarStyle(parseNodeTopToolbarStyle(id))}
            />
            <FeatureModeRow
                title={tUi("模型路由收纳")}
                description={tUi("渠道分组与 B64 收进模型下拉。")}
                value={modelRouteFooterMode}
                options={MODEL_ROUTE_FOOTER_MODE_OPTIONS.map((opt) => ({
                    id: opt.id,
                    label: tUi(opt.label),
                }))}
                onChange={(id) => setModelRouteFooterMode(parseModelRouteFooterMode(id))}
            />
            {(onGenerationNodeAnimationModeChange || onEnableGenerationNodeAnimationToggle) && (
                <FeatureModeRow
                    title={tUi("生成动画")}
                    description={tUi("生成时的等待动画。")}
                    value={
                        onGenerationNodeAnimationModeChange
                            ? generationNodeAnimationMode
                            : enableGenerationNodeAnimation
                              ? 'default'
                              : 'off'
                    }
                    options={GENERATION_NODE_ANIMATION_MODE_OPTIONS}
                    onChange={handleAnimMode}
                />
            )}
            {onGenerationNodeAnimationModeChange && generationNodeAnimationMode === 'flow' ? (
                <div className="settings-flow-palettes flex flex-col gap-2.5">
                    {([
                        { tone: 'light', title: tUi("流光配色 · 浅色") },
                        { tone: 'dark', title: tUi("流光配色 · 深色") },
                    ] as const).map((row) => (
                        <div key={row.tone} className="flex items-center justify-between gap-6">
                            <h4 className="settings-pref-title">{row.title}</h4>
                            <div className="settings-mode-pills" role="radiogroup" aria-label={row.title}>
                                {FLOW_GENERATION_PALETTES.filter((palette) => palette.tone === row.tone).map((palette) => (
                                    <button
                                        key={palette.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={flowPaletteId === palette.id}
                                        onClick={() => setFlowGenerationPalette(palette.id)}
                                        className={`settings-pill-btn inline-flex items-center gap-1.5${
                                            flowPaletteId === palette.id ? ' is-active' : ''
                                        }`}
                                    >
                                        <span
                                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                                            style={{ background: `linear-gradient(135deg, ${palette.a}, ${palette.b}), ${palette.base}` }}
                                            aria-hidden
                                        />
                                        {tUi(palette.label)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            ) : null}
            <FeatureMoreSection title={tUi("节点细节开关")} summary={detailSummary}>
                <FeatureToggleRow
                    title={tUi("拖动抬起")}
                    description={tUi("拖动节点时轻微浮起。")}
                    checked={nodeDragLiftEnabled}
                    onToggle={() => setNodeDragLiftEnabled(!nodeDragLiftEnabled)}
                />
                <FeatureToggleRow
                    title={tUi("叉叉")}
                    description={tUi("右上角删除按钮。")}
                    checked={showNodeDeleteButton}
                    onToggle={onNodeDeleteButtonToggle}
                />
                <FeatureToggleRow
                    title={tUi("秒表")}
                    description={tUi("节点上方显示生成计时。")}
                    checked={showCanvasGenerationTimer}
                    onToggle={onCanvasGenerationTimerToggle}
                />
                <FeatureToggleRow
                    title={tUi("隐藏输入图预览")}
                    description={tUi("收起输入图预览以省内存。")}
                    checked={hideAllInputImagePreviews}
                    onToggle={onHideAllInputImagePreviewsToggle}
                />
            </FeatureMoreSection>
        </div>
    );
};
