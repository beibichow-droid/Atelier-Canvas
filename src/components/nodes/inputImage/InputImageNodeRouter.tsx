import React, { lazy, Suspense, useEffect } from 'react';
import type { InputImageNodeProps } from '../InputImageNode';
import { CanvasInputImageThumb } from '../CanvasInputImageThumb';
import { shouldUseCanvasLightThumb } from '../../../utils/canvasLightThumbPolicy';
import { getIsGenPromptPanelOpen } from '../../../utils/genPromptPanelOpenStore';
import type { RenderQuality } from '../../../hooks/useVisibleNodes';
import { useFloatingToolbarPresence } from '../../../app/canvasNodes/useFloatingToolbarPresence';

const fullInputImageImport = () =>
    import('./InputImageNodeFullEntry').then((m) => ({ default: m.InputImageNodeFullEntry }));

const LazyFullInputImage = lazy(fullInputImageImport);

/** 悬停/点按前预取完整壳，避免选中后等 chunk 才出描边与工具栏 */
export function preloadFullInputImageNode(): void {
    void fullInputImageImport();
}

export type InputImageNodeRouterProps = InputImageNodeProps & {
    renderQuality?: RenderQuality;
    /** Ctrl+框选多选：保持轻壳，不因主选中升完整 InputImageNode */
    boxSelectLightShell?: boolean;
    /** 焦点编辑：当前选中的图片源节点 id */
    focusEditActiveSourceNodeId?: string | null;
    hasOpenGenPromptPanel?: boolean;
    selectedNodeIds?: ReadonlySet<string>;
    /** Comfy 风格 dirty：父级传入以便完整壳随上游变更刷新 */
    nodeDirtyVersion?: number;
};

export function InputImageNodeRouter({
    renderQuality = 'high',
    selectedNodeId = null,
    boxSelectLightShell = false,
    focusEditActiveSourceNodeId = null,
    hasOpenGenPromptPanel: _unusedHasOpenGenPromptPanel = false,
    selectedNodeIds,
    node,
    ...rest
}: InputImageNodeRouterProps) {
    const useLightThumb = shouldUseCanvasLightThumb(
        renderQuality,
        node,
        selectedNodeId,
        boxSelectLightShell,
        focusEditActiveSourceNodeId,
        {
            genPromptPanelOpen: getIsGenPromptPanelOpen(node.id),
            selectedNodeIds,
        },
    );

    const isSelected = selectedNodeId === node.id;
    // 轻壳接管时只留刚退选的完整壳 160ms，让顶栏有时间播完退出动画。
    const keepSelectedFullShell = useFloatingToolbarPresence(isSelected && !useLightThumb);
    const mountFullShell = !useLightThumb || keepSelectedFullShell;

    // 即将/已经选中时预取完整壳，缩短描边与工具栏等待
    useEffect(() => {
        if (isSelected || !useLightThumb) {
            preloadFullInputImageNode();
        }
    }, [isSelected, useLightThumb]);

    return (
        <div
            className="relative h-full w-full"
            onPointerEnter={preloadFullInputImageNode}
            onPointerDown={preloadFullInputImageNode}
        >
            <div
                className={
                    useLightThumb
                        ? 'h-full w-full'
                        : 'pointer-events-none absolute inset-0 z-0'
                }
            >
                <CanvasInputImageThumb
                    enableHoverPlayback={useLightThumb && !mountFullShell}
                    node={node}
                    isDark={rest.isDark}
                    setNodes={rest.setNodes}
                    boxSelectLightShell={boxSelectLightShell}
                    matteColor={rest.isDark ? '#1f1f1f' : '#ffffff'}
                />
            </div>
            {mountFullShell ? (
                <div
                    className={`${useLightThumb ? 'absolute inset-0' : 'relative'} z-[1] h-full w-full`}
                    data-input-full-exiting={useLightThumb ? '' : undefined}
                >
                    <Suspense fallback={null}>
                        <LazyFullInputImage
                            node={node}
                            selectedNodeId={selectedNodeId}
                            focusEditActiveSourceNodeId={focusEditActiveSourceNodeId}
                            {...rest}
                        />
                    </Suspense>
                </div>
            ) : null}
        </div>
    );
}
