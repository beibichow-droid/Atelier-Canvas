import React, { useEffect } from 'react';
import { clearConnectionLineStrokeLive } from '../../utils/connectionLineStrokeLive';
import { WorkspaceLoadingBody, WorkspaceShell } from '../workspace/WorkspaceShell';
import { CanvasFeatureSidebarNav } from './CanvasFeatureSidebarNav';
import {
    CANVAS_FEATURE_PAGE_TITLES,
    resolveCanvasFeatureAvailability,
    visibleCanvasFeatureNavItems,
} from './canvasFeatureNav';
import {
    CANVAS_TOOL_PAGE_TITLES,
    isCanvasToolNavId,
    setCanvasFeaturePage,
    setCanvasToolContentHost,
    useCanvasFeaturePage,
    visibleCanvasToolNavItems,
} from './canvasFeatureTools.ts';
import type { CanvasFeaturePageId } from './CanvasFeatureSidebarNav';
import type { CanvasFeatureWorkspaceProps } from './canvasFeatureWorkspaceProps';
import { CanvasFeatureInteractionPane } from './panes/CanvasFeatureInteractionPane';
import { CanvasFeatureCanvasPane } from './panes/CanvasFeatureCanvasPane';
import { CanvasFeatureConnectionPane } from './panes/CanvasFeatureConnectionPane';
import { CanvasFeatureNodePane } from './panes/CanvasFeatureNodePane';
import { CanvasFeatureModelChannelPane } from './panes/CanvasFeatureModelChannelPane';
import { CanvasFeatureSoundPane } from './panes/CanvasFeatureSoundPane';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const CanvasToolContentSlot = () => { useUiLanguage(); return (<div ref={setCanvasToolContentHost} />); };

export const CanvasFeatureWorkspace: React.FC<CanvasFeatureWorkspaceProps> = (props) => {
    useUiLanguage();
    useEffect(() => () => clearConnectionLineStrokeLive(), []);
    const availability = resolveCanvasFeatureAvailability({
        hasConnectionDisplay: !!props.onShowAllCanvasConnectionsToggle,
        hasWireTilt: !!props.onEnableConnectWireTiltToggle,
        hasWireMarquee: !!props.onEnableConnectWireMarqueeToggle,
        hasFlowAnim: !!(
            props.onEnableGenerationConnectionFlowToggle || props.onGenerationConnectionFlowModeChange
        ),
        hasStrokeWidth: !!props.onConnectionLineStrokeWidthChange,
        hasOpacity: !!props.onConnectionLineOpacityPercentChange,
        hasHitWidth: !!props.onConnectionHitWidthChange,
        hasLineColor: !!props.onConnectionLineColorChange,
        hasFollow: !!props.onFollowDownstreamOnDragToggle,
        hasGrid: !!props.onCanvasGridToggle,
        hasSnap: !!props.onCanvasSnapToggle,
        hasMinimap: !!props.onCanvasMinimapToggle,
        hasGridSpacing: !!props.onCanvasGridSpacingChange,
        hasGridDot: !!props.onCanvasGridDotSizeChange,
        hasAlignmentGuides: !!props.onAlignmentGuidesToggle,
        hasLocateAnimation: !!props.onLocateAnimationMaxNodesChange,
        hasBgGlow: !!props.onCanvasBgGlowToggle,
        hasCompactPromptParams: true,
        hasHideInputPreviews: !!props.onHideAllInputImagePreviewsToggle,
        hasDeleteButton: !!props.onNodeDeleteButtonToggle,
        hasTimer: !!props.onCanvasGenerationTimerToggle,
        hasNodeDragLift: true,
        hasNodeAnim: !!(
            props.onEnableGenerationNodeAnimationToggle || props.onGenerationNodeAnimationModeChange
        ),
        hasInteraction: true,
        hasModelChannels: true,
        hasSound: true,
    });

    const requestedId = useCanvasFeaturePage();
    const toolItems = visibleCanvasToolNavItems();
    const featureItems = visibleCanvasFeatureNavItems(availability);
    const requestedTool = toolItems.find((item) => item.id === requestedId);
    const requestedFeature = featureItems.find((item) => item.id === requestedId);
    const currentId: CanvasFeaturePageId = requestedTool?.id
        ?? requestedFeature?.id
        ?? featureItems[0]?.id
        ?? toolItems[0]?.id
        ?? 'connection';

    return (
        <WorkspaceShell
            embedded={props.embedded}
            isDark={props.isDark}
            onClose={props.onClose}
            brand={tUi("功能")}
            title={isCanvasToolNavId(currentId) ? CANVAS_TOOL_PAGE_TITLES[currentId] : CANVAS_FEATURE_PAGE_TITLES[currentId]}
            sidebar={
                <CanvasFeatureSidebarNav
                    activeId={currentId}
                    onSelect={setCanvasFeaturePage}
                    availability={availability}
                />
            }
        >
            {currentId === 'connection' ? (
                <CanvasFeatureConnectionPane
                    showAllCanvasConnections={props.showAllCanvasConnections}
                    onShowAllCanvasConnectionsToggle={props.onShowAllCanvasConnectionsToggle}
                    enableConnectWireTilt={props.enableConnectWireTilt}
                    onEnableConnectWireTiltToggle={props.onEnableConnectWireTiltToggle}
                    enableConnectWireMarquee={props.enableConnectWireMarquee}
                    onEnableConnectWireMarqueeToggle={props.onEnableConnectWireMarqueeToggle}
                    enableGenerationConnectionFlow={props.enableGenerationConnectionFlow}
                    onEnableGenerationConnectionFlowToggle={props.onEnableGenerationConnectionFlowToggle}
                    generationConnectionFlowMode={props.generationConnectionFlowMode}
                    onGenerationConnectionFlowModeChange={props.onGenerationConnectionFlowModeChange}
                    connectionFlowSettings={props.connectionFlowSettings}
                    onConnectionFlowSettingsChange={props.onConnectionFlowSettingsChange}
                    connectionLineStrokeWidth={props.connectionLineStrokeWidth}
                    onConnectionLineStrokeWidthChange={props.onConnectionLineStrokeWidthChange}
                    connectionLineOpacityPercent={props.connectionLineOpacityPercent}
                    onConnectionLineOpacityPercentChange={props.onConnectionLineOpacityPercentChange}
                    connectionHitWidth={props.connectionHitWidth}
                    onConnectionHitWidthChange={props.onConnectionHitWidthChange}
                    isDark={props.isDark}
                    connectionLineColor={props.connectionLineColor}
                    onConnectionLineColorChange={props.onConnectionLineColorChange}
                />
            ) : null}
            {currentId === 'canvas' ? (
                <CanvasFeatureCanvasPane
                    followDownstreamOnDrag={props.followDownstreamOnDrag}
                    onFollowDownstreamOnDragToggle={props.onFollowDownstreamOnDragToggle}
                    showCanvasGrid={props.showCanvasGrid}
                    onCanvasGridToggle={props.onCanvasGridToggle}
                    showCanvasSnap={props.showCanvasSnap}
                    onCanvasSnapToggle={props.onCanvasSnapToggle}
                    showCanvasMinimap={props.showCanvasMinimap}
                    onCanvasMinimapToggle={props.onCanvasMinimapToggle}
                    canvasGridSpacing={props.canvasGridSpacing}
                    onCanvasGridSpacingChange={props.onCanvasGridSpacingChange}
                    canvasGridDotSize={props.canvasGridDotSize}
                    onCanvasGridDotSizeChange={props.onCanvasGridDotSizeChange}
                    showAlignmentGuides={props.showAlignmentGuides}
                    onAlignmentGuidesToggle={props.onAlignmentGuidesToggle}
                    locateAnimationMaxNodes={props.locateAnimationMaxNodes}
                    onLocateAnimationMaxNodesChange={props.onLocateAnimationMaxNodesChange}
                    showCanvasBgGlow={props.showCanvasBgGlow}
                    onCanvasBgGlowToggle={props.onCanvasBgGlowToggle}
                />
            ) : null}
            {currentId === 'interaction' ? <CanvasFeatureInteractionPane /> : null}
            {currentId === 'node' ? (
                <CanvasFeatureNodePane
                    showNodeDeleteButton={props.showNodeDeleteButton}
                    onNodeDeleteButtonToggle={props.onNodeDeleteButtonToggle}
                    showCanvasGenerationTimer={props.showCanvasGenerationTimer}
                    onCanvasGenerationTimerToggle={props.onCanvasGenerationTimerToggle}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    onEnableGenerationNodeAnimationToggle={props.onEnableGenerationNodeAnimationToggle}
                    generationNodeAnimationMode={props.generationNodeAnimationMode}
                    onGenerationNodeAnimationModeChange={props.onGenerationNodeAnimationModeChange}
                    hideAllInputImagePreviews={props.hideAllInputImagePreviews}
                    onHideAllInputImagePreviewsToggle={props.onHideAllInputImagePreviewsToggle}
                />
            ) : null}
            {currentId === 'channels' ? <CanvasFeatureModelChannelPane /> : null}
            {currentId === 'sound' ? <CanvasFeatureSoundPane /> : null}
            {isCanvasToolNavId(currentId) ? <CanvasToolContentSlot /> : null}
        </WorkspaceShell>
    );
};

export const CanvasFeatureWorkspaceLoadingShell: React.FC<{
    isDark: boolean;
    onClose: () => void;
}> = ({ isDark, onClose }) => { useUiLanguage(); return ((
    <WorkspaceShell
        isDark={isDark}
        onClose={onClose}
        brand={tUi("功能")}
        title={tUi("连线")}
        sidebar={<nav className="settings-workspace-nav" aria-hidden />}
    >
        <WorkspaceLoadingBody isDark={isDark} />
    </WorkspaceShell>
)); };

export default CanvasFeatureWorkspace;
