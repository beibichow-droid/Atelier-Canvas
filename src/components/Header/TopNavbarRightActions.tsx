/**
 * TopNavbarRightActions - 顶栏右侧：平台余额 + 下载 + 设置内的画布功能挂载
 */

import React, { memo } from 'react';
import { createPortal } from 'react-dom';
import { useCanvasFeatureSettingsHost } from '../settings/CanvasFeatureSettingsSlot';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { isStudioShellActive } from '../../app/studioShell/studioShellStore';
import { closeSettingsPanel } from '../../utils/settingsStorageModalStore';
import { Download } from 'lucide-react';
import { CANVAS_GRID_SPACING_DEFAULT, CANVAS_GRID_DOT_SIZE_DEFAULT } from '../../config/canvasGrid';
import { buildNavActionClass, type TopNavbarRightActionsProps } from './topNavbarRightActionsShared';
import { TokenBalanceBadge } from './TokenBalanceBadge';
import { JimengBalanceBadge } from './JimengBalanceBadge';
import { OpenAiBalanceBadge } from './OpenAiBalanceBadge';
import { GoogleBalanceBadge } from './GoogleBalanceBadge';
import {
    LazyCanvasFeatureWorkspace,
    MountWhen,
} from '../../app/lazyDeferredUi';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const ICON_SIZE = 15;
const ICON_STROKE = 1.75;

const TopNavbarRightActionsComponent: React.FC<TopNavbarRightActionsProps> = ({
    isDark,
    compact = false,
    className = '',
    style,
    isDownloading,
    downloadProgress,
    onDownloadSelected,
    showCanvasGrid = true,
    onCanvasGridToggle,
    canvasGridSpacing = CANVAS_GRID_SPACING_DEFAULT,
    onCanvasGridSpacingChange,
    canvasGridDotSize = CANVAS_GRID_DOT_SIZE_DEFAULT,
    onCanvasGridDotSizeChange,
    showCanvasSnap = false,
    onCanvasSnapToggle,
    followDownstreamOnDrag = false,
    onFollowDownstreamOnDragToggle,
    showCanvasMinimap = true,
    onCanvasMinimapToggle,
    showAllCanvasConnections = false,
    onShowAllCanvasConnectionsToggle,
    connectionHitWidth = 16,
    onConnectionHitWidthChange,
    hideAllInputImagePreviews = false,
    onHideAllInputImagePreviewsToggle,
    showAlignmentGuides = true,
    onAlignmentGuidesToggle,
    locateAnimationMaxNodes = 100,
    onLocateAnimationMaxNodesChange,
    showCanvasBgGlow = false,
    onCanvasBgGlowToggle,
    showNodeDeleteButton = true,
    onNodeDeleteButtonToggle,
    enableConnectWireTilt = true,
    onEnableConnectWireTiltToggle,
    enableConnectWireMarquee = true,
    onEnableConnectWireMarqueeToggle,
    enableGenerationConnectionFlow = true,
    onEnableGenerationConnectionFlowToggle,
    generationConnectionFlowMode = 'default',
    onGenerationConnectionFlowModeChange,
    connectionFlowSettings,
    onConnectionFlowSettingsChange,
    enableGenerationNodeAnimation = true,
    onEnableGenerationNodeAnimationToggle,
    generationNodeAnimationMode = 'default',
    onGenerationNodeAnimationModeChange,
    showCanvasGenerationTimer = true,
    onCanvasGenerationTimerToggle,
    connectionLineStrokeWidth = 0.75,
    onConnectionLineStrokeWidthChange,
    connectionLineOpacityPercent = 100,
    onConnectionLineOpacityPercentChange,
    connectionLineColor,
    onConnectionLineColorChange,
    onOpenSettings,
    balanceBadgeRef,
    rightActionsRef,
}) => {
    useUiLanguage();
    const featureHost = useCanvasFeatureSettingsHost();
    const settingsTheme = useStudioContentTheme();

    return (
        <div
            ref={rightActionsRef}
            className={`flex flex-row items-center top-navbar-fast-tooltip ${
                isDark ? 'top-navbar-fast-tooltip--dark' : 'top-navbar-fast-tooltip--light'
            } ${compact ? 'gap-1' : 'gap-1.5'} ${className}`}
            style={style}
        >
            <TokenBalanceBadge ref={balanceBadgeRef} isDark={isDark} compact={compact} onClick={onOpenSettings} />
            <JimengBalanceBadge isDark={isDark} compact={compact} />
            <OpenAiBalanceBadge isDark={isDark} compact={compact} />
            <GoogleBalanceBadge isDark={isDark} compact={compact} />

            <button
                onClick={() => onDownloadSelected?.()}
                disabled={isDownloading}
                className={buildNavActionClass(isDark, compact, { disabled: isDownloading })}
            >
                {isDownloading && downloadProgress && downloadProgress.total > 0 && (
                    <div
                        className="absolute left-0 top-0 bottom-0 bg-blue-500/30 transition-all duration-300 rounded-lg"
                        style={{ width: `${(downloadProgress.current / downloadProgress.total) * 100}%` }}
                    />
                )}
                <Download
                    size={ICON_SIZE}
                    strokeWidth={ICON_STROKE}
                    className={`shrink-0 ${isDownloading ? 'animate-pulse' : ''}`}
                />
                <span className="relative z-10">{tUi("下载")}</span>
            </button>

            {featureHost && createPortal(
                    <MountWhen show fallback={<div className="settings-pref-desc">{tUi("正在加载画布功能…")}</div>}>
                        <LazyCanvasFeatureWorkspace embedded
                            isDark={isStudioShellActive() ? settingsTheme.isDark : isDark}
                            onClose={closeSettingsPanel}
                            showAllCanvasConnections={showAllCanvasConnections}
                            onShowAllCanvasConnectionsToggle={onShowAllCanvasConnectionsToggle}
                            enableConnectWireTilt={enableConnectWireTilt}
                            onEnableConnectWireTiltToggle={onEnableConnectWireTiltToggle}
                            enableConnectWireMarquee={enableConnectWireMarquee}
                            onEnableConnectWireMarqueeToggle={onEnableConnectWireMarqueeToggle}
                            enableGenerationConnectionFlow={enableGenerationConnectionFlow}
                            onEnableGenerationConnectionFlowToggle={onEnableGenerationConnectionFlowToggle}
                            generationConnectionFlowMode={generationConnectionFlowMode}
                            onGenerationConnectionFlowModeChange={onGenerationConnectionFlowModeChange}
                            connectionFlowSettings={connectionFlowSettings}
                            onConnectionFlowSettingsChange={onConnectionFlowSettingsChange}
                            connectionLineStrokeWidth={connectionLineStrokeWidth}
                            onConnectionLineStrokeWidthChange={onConnectionLineStrokeWidthChange}
                            connectionLineOpacityPercent={connectionLineOpacityPercent}
                            onConnectionLineOpacityPercentChange={onConnectionLineOpacityPercentChange}
                            connectionLineColor={connectionLineColor}
                            onConnectionLineColorChange={onConnectionLineColorChange}
                            connectionHitWidth={connectionHitWidth}
                            onConnectionHitWidthChange={onConnectionHitWidthChange}
                            followDownstreamOnDrag={followDownstreamOnDrag}
                            onFollowDownstreamOnDragToggle={onFollowDownstreamOnDragToggle}
                            showCanvasGrid={showCanvasGrid}
                            onCanvasGridToggle={onCanvasGridToggle}
                            showCanvasSnap={showCanvasSnap}
                            onCanvasSnapToggle={onCanvasSnapToggle}
                            showCanvasMinimap={showCanvasMinimap}
                            onCanvasMinimapToggle={onCanvasMinimapToggle}
                            canvasGridSpacing={canvasGridSpacing}
                            onCanvasGridSpacingChange={onCanvasGridSpacingChange}
                            canvasGridDotSize={canvasGridDotSize}
                            onCanvasGridDotSizeChange={onCanvasGridDotSizeChange}
                            showAlignmentGuides={showAlignmentGuides}
                            onAlignmentGuidesToggle={onAlignmentGuidesToggle}
                            locateAnimationMaxNodes={locateAnimationMaxNodes}
                            onLocateAnimationMaxNodesChange={onLocateAnimationMaxNodesChange}
                            showCanvasBgGlow={showCanvasBgGlow}
                            onCanvasBgGlowToggle={onCanvasBgGlowToggle}
                            showNodeDeleteButton={showNodeDeleteButton}
                            onNodeDeleteButtonToggle={onNodeDeleteButtonToggle}
                            showCanvasGenerationTimer={showCanvasGenerationTimer}
                            onCanvasGenerationTimerToggle={onCanvasGenerationTimerToggle}
                            enableGenerationNodeAnimation={enableGenerationNodeAnimation}
                            onEnableGenerationNodeAnimationToggle={onEnableGenerationNodeAnimationToggle}
                            generationNodeAnimationMode={generationNodeAnimationMode}
                            onGenerationNodeAnimationModeChange={onGenerationNodeAnimationModeChange}
                            hideAllInputImagePreviews={hideAllInputImagePreviews}
                            onHideAllInputImagePreviewsToggle={onHideAllInputImagePreviewsToggle}
                        />
                    </MountWhen>, featureHost
            )}
        </div>
    );
};

export const TopNavbarRightActions = memo(TopNavbarRightActionsComponent);

export default TopNavbarRightActions;
