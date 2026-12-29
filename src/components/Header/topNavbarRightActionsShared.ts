import type { CSSProperties, RefObject } from 'react';
import type { GenerationNodeAnimationMode } from '../../utils/generationNodeAnimationMode';
import type { GenerationConnectionFlowMode } from '../../utils/generationConnectionFlowMode';
import type { ConnectionFlowSettings } from '../../utils/connectionFlowAppearance';

export interface TopNavbarRightActionsProps {
    isDark: boolean;
    compact?: boolean;
    className?: string;
    style?: CSSProperties;
    balanceBadgeRef?: RefObject<HTMLButtonElement>;
    rightActionsRef?: RefObject<HTMLDivElement>;
    isDownloading?: boolean;
    downloadProgress?: { current: number; total: number };
    onOpenSettings: () => void;
    onOpenConsole?: () => void;
    onOpenStorageManage?: () => void;
    onDownloadSelected?: () => void;
    showCanvasGrid?: boolean;
    onCanvasGridToggle?: () => void;
    canvasGridSpacing?: number;
    onCanvasGridSpacingChange?: (value: number) => void;
    canvasGridDotSize?: number;
    onCanvasGridDotSizeChange?: (value: number) => void;
    showCanvasSnap?: boolean;
    onCanvasSnapToggle?: () => void;
    followDownstreamOnDrag?: boolean;
    onFollowDownstreamOnDragToggle?: () => void;
    showCanvasMinimap?: boolean;
    onCanvasMinimapToggle?: () => void;
    hideAllInputImagePreviews?: boolean;
    onHideAllInputImagePreviewsToggle?: () => void;
    /** 连线全显（Canvas2D）/ 半显（当前稀疏） */
    showAllCanvasConnections?: boolean;
    onShowAllCanvasConnectionsToggle?: () => void;
    connectionHitWidth?: number;
    onConnectionHitWidthChange?: (value: number) => void;
    showAlignmentGuides?: boolean;
    onAlignmentGuidesToggle?: () => void;
    locateAnimationMaxNodes?: number;
    onLocateAnimationMaxNodesChange?: (value: number) => void;
    showCanvasBgGlow?: boolean;
    onCanvasBgGlowToggle?: () => void;
    showNodeDeleteButton?: boolean;
    onNodeDeleteButtonToggle?: () => void;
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
    enableGenerationNodeAnimation?: boolean;
    onEnableGenerationNodeAnimationToggle?: () => void;
    generationNodeAnimationMode?: GenerationNodeAnimationMode;
    onGenerationNodeAnimationModeChange?: (mode: GenerationNodeAnimationMode) => void;
    /** 画布节点上方生成秒表 */
    showCanvasGenerationTimer?: boolean;
    onCanvasGenerationTimerToggle?: () => void;
    connectionLineStrokeWidth?: number;
    onConnectionLineStrokeWidthChange?: (value: number) => void;
    connectionLineOpacityPercent?: number;
    onConnectionLineOpacityPercentChange?: (value: number) => void;
    connectionLineColor?: string;
    onConnectionLineColorChange?: (value: string) => void;
}

export function buildNavActionClass(
    isDark: boolean,
    compact?: boolean,
    opts?: { active?: boolean; disabled?: boolean },
): string {
    const pad = compact ? 'px-1.5 py-0.5' : 'px-2 py-1';
    if (opts?.disabled) {
        return `flex items-center gap-1 ${pad} rounded-lg text-xs font-medium transition-colors relative overflow-hidden ${
            isDark ? 'bg-blue-600/30 text-blue-300 cursor-wait' : 'bg-blue-100 text-blue-700 cursor-wait'
        }`;
    }
    if (opts?.active) {
        return `flex items-center gap-1 ${pad} rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            isDark ? 'text-zinc-200 bg-zinc-800/70' : 'text-zinc-800 bg-zinc-200/70'
        }`;
    }
    return `flex items-center gap-1 ${pad} rounded-lg text-xs font-medium transition-colors ${
        isDark
            ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
            : 'text-zinc-600 hover:text-zinc-800 hover:bg-zinc-900/[0.04]'
    }`;
}
