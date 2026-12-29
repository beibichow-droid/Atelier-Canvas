import React, { forwardRef, memo, useMemo } from 'react';
import type { CanvasNode } from '../../../types';
import { getCompactGenResultEntries, type CompactGenResultEntry } from '../../../utils/compactGenVersions';
import { getViewportMediaShellClass } from '../../../utils/viewportMediaShell';
import { GenCompactPreviewMedia } from './GenCompactPreviewMedia';
import { GenNodeFailureOverlay } from './GenNodeFailureOverlay';
import { GenResultGallery } from './GenResultGallery';
import { GenResultStackFrame, stackBackCount } from './GenResultStackFrame';
import { compactResultBackSizes, isCompactResultsExpanded, shouldRevealCompactResultOverflow } from './compactResultExpandLayout';
import { preloadLightbox } from '../../../app/LightboxHost';
import type { LightingSettings } from '../../UI/lightControl/types';

export interface GenCompactPreviewSectionProps {
    node: CanvasNode;
    isDark: boolean;
    isVideoNode: boolean;
    isNodeSelected?: boolean;
    showGenNodeErrorBanner: boolean;
    hasCompactDisplayContent: boolean;
    showCompactVideoMediaPending: boolean;
    compactVideoFrameReady: boolean;
    compactGenErrorDisplay: string;
    showOssThumbViewportShell: boolean;
    mountOssThumbOnCanvas: boolean;
    compactGenImgSrc?: string;
    compactGenVideoPlaybackSrc?: string;
    compactGenImgLazyLoading: boolean;
    compactVideoBlobUrl: string | null;
    compactGenVideoPosterSrc?: string;
    compactVideoIntrinsic?: { w: number; h: number } | null;
    compactWidgetPromptOpen: boolean;
    compactSingleImagePreviewFailed: boolean;
    compactSingleImageDims?: { w: number; h: number } | null;
    showCompactCenterStartCta: boolean;
    isCompactGeneratingAny: boolean;
    compactProgressFadeOut: boolean;
    enableGenerationNodeAnimation?: boolean;
    onPreviewHoverEnter?: (e: React.MouseEvent) => void;
    onPreviewHoverLeave?: (e: React.MouseEvent) => void;
    onPreviewDoubleClick?: (e: React.MouseEvent) => void;
    onPreviewPointerDown: (e: React.PointerEvent) => void;
    onPreviewContextMenu?: (e: React.MouseEvent) => void;
    onCompactVideoLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
    onCompactVideoLoadedData: () => void;
    onCompactVideoCanPlay: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
    onCompactVideoPlaybackError?: () => void;
    onCompactSingleImageError: () => void;
    onCompactImageIntrinsicSize?: (width: number, height: number) => void;
    onRetryImagePreview?: () => void;
    onStartGenerate: () => void;
    onProgressFadeEnd?: (e: React.TransitionEvent) => void;
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    progressFillRef: React.RefObject<HTMLDivElement | null>;
    progressThinBarRef: React.RefObject<HTMLDivElement | null>;
    previewAnchorRef: React.RefObject<HTMLDivElement | null>;
    /** 紧凑视频节点：参考条 overlay（须落在预览容器内，避免拖动节点时漂到标题区） */
    referenceStripOverlay?: React.ReactNode;
    /** 供 memo 感知参考条变化（overlay 为 ReactNode 无法深比较） */
    referenceStripOverlayRevision?: string;
    /** 框选裁剪层（绘画节点顶栏剪刀） */
    cropSelectOverlay?: React.ReactNode;
    /** 供 memo 感知裁剪层开关 */
    cropSelectOverlayRevision?: string;
    onViewResult?: (entry: CompactGenResultEntry, card: HTMLElement) => void;
    onApplyResult?: (entry: CompactGenResultEntry) => void;
    relightImageUrl?: string;
    relightSettings?: LightingSettings;
    relightRevision?: string;
}

function areGenCompactPreviewSectionEqual(
    prev: GenCompactPreviewSectionProps,
    next: GenCompactPreviewSectionProps,
): boolean {
    return (
        prev.node.id === next.node.id &&
        prev.node.width === next.node.width &&
        prev.node.height === next.node.height &&
        prev.node.content === next.node.content &&
        prev.node.isGenerating === next.node.isGenerating &&
        prev.node.prompt === next.node.prompt &&
        prev.node.settings?.generationVersions === next.node.settings?.generationVersions &&
        prev.node.settings?.activeGenerationVersionIndex === next.node.settings?.activeGenerationVersionIndex &&
        prev.node.settings?.compactResultsExpanded === next.node.settings?.compactResultsExpanded &&
        prev.onViewResult === next.onViewResult &&
        prev.onApplyResult === next.onApplyResult &&
        prev.node.settings?.generatedImages === next.node.settings?.generatedImages &&
        prev.node.settings?.mjImages === next.node.settings?.mjImages &&
        prev.node.settings?._ossThumbnailUrl === next.node.settings?._ossThumbnailUrl &&
        prev.node.settings?._ossRemoteUrl === next.node.settings?._ossRemoteUrl &&
        prev.node.settings?._globalOssUrlOnly === next.node.settings?._globalOssUrlOnly &&
        prev.node.settings?._isSharedPreviewNode === next.node.settings?._isSharedPreviewNode &&
        prev.isDark === next.isDark &&
        prev.isVideoNode === next.isVideoNode &&
        prev.isNodeSelected === next.isNodeSelected &&
        prev.showGenNodeErrorBanner === next.showGenNodeErrorBanner &&
        prev.hasCompactDisplayContent === next.hasCompactDisplayContent &&
        prev.showCompactVideoMediaPending === next.showCompactVideoMediaPending &&
        prev.compactVideoFrameReady === next.compactVideoFrameReady &&
        prev.compactGenErrorDisplay === next.compactGenErrorDisplay &&
        prev.showOssThumbViewportShell === next.showOssThumbViewportShell &&
        prev.mountOssThumbOnCanvas === next.mountOssThumbOnCanvas &&
        prev.compactGenImgSrc === next.compactGenImgSrc &&
        prev.compactGenVideoPlaybackSrc === next.compactGenVideoPlaybackSrc &&
        prev.compactGenImgLazyLoading === next.compactGenImgLazyLoading &&
        prev.compactVideoBlobUrl === next.compactVideoBlobUrl &&
        prev.compactGenVideoPosterSrc === next.compactGenVideoPosterSrc &&
        prev.compactVideoIntrinsic === next.compactVideoIntrinsic &&
        prev.compactWidgetPromptOpen === next.compactWidgetPromptOpen &&
        prev.compactSingleImagePreviewFailed === next.compactSingleImagePreviewFailed &&
        prev.onRetryImagePreview === next.onRetryImagePreview &&
        prev.compactSingleImageDims === next.compactSingleImageDims &&
        prev.showCompactCenterStartCta === next.showCompactCenterStartCta &&
        prev.isCompactGeneratingAny === next.isCompactGeneratingAny &&
        prev.compactProgressFadeOut === next.compactProgressFadeOut &&
        prev.enableGenerationNodeAnimation === next.enableGenerationNodeAnimation &&
        prev.referenceStripOverlayRevision === next.referenceStripOverlayRevision &&
        prev.cropSelectOverlayRevision === next.cropSelectOverlayRevision &&
        prev.relightImageUrl === next.relightImageUrl &&
        prev.relightRevision === next.relightRevision
    );
}

const GenCompactPreviewSectionComponent = forwardRef<HTMLDivElement, GenCompactPreviewSectionProps>(
    function GenCompactPreviewSection(
        {
            node,
            isDark,
            isVideoNode,
            isNodeSelected = false,
            showGenNodeErrorBanner,
            hasCompactDisplayContent,
            showCompactVideoMediaPending,
            compactVideoFrameReady,
            compactGenErrorDisplay,
            showOssThumbViewportShell,
            mountOssThumbOnCanvas,
            compactGenImgSrc,
            compactGenVideoPlaybackSrc,
            compactGenImgLazyLoading,
            compactVideoBlobUrl,
            compactGenVideoPosterSrc,
            compactVideoIntrinsic,
            compactWidgetPromptOpen,
            compactSingleImagePreviewFailed,
            compactSingleImageDims,
            showCompactCenterStartCta,
            isCompactGeneratingAny,
            compactProgressFadeOut,
            enableGenerationNodeAnimation: _enableGenerationNodeAnimation,
            onPreviewHoverEnter,
            onPreviewHoverLeave,
            onPreviewDoubleClick,
            onPreviewPointerDown,
            onPreviewContextMenu,
            onCompactVideoLoadedMetadata,
            onCompactVideoLoadedData,
            onCompactVideoCanPlay,
            onCompactVideoPlaybackError,
            onCompactSingleImageError,
            onCompactImageIntrinsicSize,
            onRetryImagePreview,
            onStartGenerate,
            onProgressFadeEnd: _onProgressFadeEnd,
            updateNode,
            progressFillRef,
            progressThinBarRef,
            previewAnchorRef,
            referenceStripOverlay,
            cropSelectOverlay,
            onViewResult,
            onApplyResult,
            relightImageUrl,
            relightSettings,
            relightRevision,
        },
        previewContainerRef,
    ) {
        const entries = useMemo(() => getCompactGenResultEntries(node), [node]);
        const resultCount = entries.length;
        const expanded = isCompactResultsExpanded(node.settings as Record<string, unknown> | undefined);
        const stacked = stackBackCount(resultCount) > 0 && !expanded;
        const activeIndex = Math.min(
            Math.max(0, Number((node.settings as Record<string, unknown> | undefined)?.activeGenerationVersionIndex ?? 0)),
            Math.max(0, resultCount - 1),
        );
        const backSizes = compactResultBackSizes(
            entries,
            activeIndex,
            { width: node.width, height: node.height },
        );
        const revealOverflow = shouldRevealCompactResultOverflow(resultCount, expanded);
        const activeEntry = entries[activeIndex];
        const activeOssOriginalUrl =
            !isVideoNode
                ? String(
                      activeEntry?.ossRemoteUrl ||
                          activeEntry?.originalUrl ||
                          (node.settings as Record<string, unknown> | undefined)?._ossRemoteUrl ||
                          '',
                  ).trim() || undefined
                : undefined;
        const previewBody = (
            <>
                <GenCompactPreviewMedia
                        ref={previewAnchorRef as React.RefObject<HTMLDivElement>}
                        nodeId={node.id}
                        nodeWorldWidth={node.width}
                        nodeWorldHeight={node.height}
                        isDark={isDark}
                        isVideoNode={isVideoNode}
                        isNodeSelected={isNodeSelected}
                        isSharedPreviewNode={Boolean((node.settings as Record<string, unknown> | undefined)?._isSharedPreviewNode)}
                        showOssThumbViewportShell={showOssThumbViewportShell}
                        mountOssThumbOnCanvas={mountOssThumbOnCanvas}
                        compactGenImgSrc={compactGenImgSrc}
                        compactGenOriginalOssUrl={activeOssOriginalUrl}
                        compactGenVideoPlaybackSrc={compactGenVideoPlaybackSrc}
                        compactGenImgLazyLoading={compactGenImgLazyLoading}
                        compactVideoBlobUrl={compactVideoBlobUrl}
                        compactGenVideoPosterSrc={compactGenVideoPosterSrc}
                        compactVideoIntrinsic={compactVideoIntrinsic}
                        compactVideoFrameReady={compactVideoFrameReady}
                        compactWidgetPromptOpen={compactWidgetPromptOpen}
                        compactSingleImagePreviewFailed={compactSingleImagePreviewFailed}
                        compactSingleImageDims={compactSingleImageDims}
                        showGenNodeErrorBanner={showGenNodeErrorBanner}
                        showCompactCenterStartCta={showCompactCenterStartCta}
                        onCompactVideoLoadedMetadata={onCompactVideoLoadedMetadata}
                        onCompactVideoLoadedData={onCompactVideoLoadedData}
                        onCompactVideoCanPlay={onCompactVideoCanPlay}
                        onCompactVideoPlaybackError={onCompactVideoPlaybackError}
                        onCompactSingleImageError={onCompactSingleImageError}
                        onCompactImageIntrinsicSize={onCompactImageIntrinsicSize}
                        onRetryImagePreview={onRetryImagePreview}
                        onStartGenerate={onStartGenerate}
                        relightImageUrl={relightImageUrl}
                        relightSettings={relightSettings}
                        relightRevision={relightRevision}
                />
                {(isCompactGeneratingAny || compactProgressFadeOut) && (
                    <div
                        data-compact-gen-progress-layer
                        className="pointer-events-none absolute inset-0 z-[60] overflow-hidden"
                        aria-hidden
                    >
                        <div ref={progressFillRef as React.Ref<HTMLDivElement>} className="qiaodoumayi-generation-progress-probe" />
                        <div ref={progressThinBarRef as React.Ref<HTMLDivElement>} className="qiaodoumayi-generation-progress-probe" />
                    </div>
                )}
                {showGenNodeErrorBanner && (
                    <GenNodeFailureOverlay
                        message={compactGenErrorDisplay}
                        variant={hasCompactDisplayContent ? 'strip' : 'overlay'}
                    />
                )}
                {referenceStripOverlay}
                {cropSelectOverlay}
            </>
        );
        return (
            <div
                ref={previewContainerRef}
                data-compact-gen-preview
                data-compact-result-overflow={revealOverflow ? '' : undefined}
                data-node-hover-chrome-body
                onMouseEnter={(event) => {
                    if (resultCount > 1) preloadLightbox();
                    onPreviewHoverEnter?.(event);
                }}
                onMouseLeave={onPreviewHoverLeave}
                className={`relative flex-1 min-h-0 w-full rounded-2xl touch-none pointer-events-auto ${
                    stacked || expanded || resultCount > 1 ? 'overflow-visible' : 'overflow-hidden'
                } ${
                    showGenNodeErrorBanner && !hasCompactDisplayContent
                        ? 'bg-[#1f1f1f]'
                        : hasCompactDisplayContent
                          ? isVideoNode
                              ? showCompactVideoMediaPending || !compactVideoFrameReady
                                  ? `flex items-center justify-center border ${getViewportMediaShellClass(isDark)}`
                                  : 'flex items-center justify-center bg-transparent'
                              : 'bg-transparent'
                          : isDark
                            ? 'bg-[#1f1f1f]'
                            : 'bg-white'
                }`}
                style={{ width: '100%', height: '100%' }}
                onDoubleClick={onPreviewDoubleClick}
                onPointerDown={onPreviewPointerDown}
                onContextMenu={onPreviewContextMenu}
            >
                <GenResultStackFrame count={resultCount} expanded={expanded} isDark={isDark} backSizes={backSizes}>
                    {previewBody}
                </GenResultStackFrame>
                <GenResultGallery
                    node={node}
                    isVideoNode={isVideoNode}
                    isDark={isDark}
                    updateNode={updateNode}
                    onViewResult={onViewResult}
                    onApplyResult={onApplyResult}
                />
            </div>
        );
    },
);

export const GenCompactPreviewSection = memo(
    GenCompactPreviewSectionComponent,
    areGenCompactPreviewSectionEqual,
);
