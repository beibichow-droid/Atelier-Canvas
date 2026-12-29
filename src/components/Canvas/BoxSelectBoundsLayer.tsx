/**
 * Ctrl/Cmd + 左键框选后的多选包围框：贴齐选中节点外沿，在框上拖动可整体移动选中节点。
 * 右侧「+」与节点右侧手柄同一套：从框内 24px 弹出、四向跟手，再走批量拉线。
 *
 * 「+」单独抬到节点之上（z≈140），避免被节点壳挡住点不中；组拖时顶栏 / 「+」跟手。
 */

import React, { memo, useMemo, useCallback, useLayoutEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { calculateBoxSelectBounds } from '../../utils/groupHelpers';
import { BOX_SELECT_MARQUEE_RECT_CLASS } from '../../utils/selectionFrameStyles';
import {
    BOX_SELECT_BATCH_PLUS_GAP_PX,
    BOX_SELECT_BATCH_PLUS_HIT_HALF_PX,
    reapplyLastBoxSelectDragChromeOffset,
} from '../../utils/boxSelectDragChrome';
import { shouldStartBoxSelectBoundsGroupDrag } from '../../utils/boxSelectDragPointer';
import { HANDLE_PROXIMITY } from '../../utils/canvasNodeConnectorFollow';
import { useConnectorMagnet } from './useConnectorMagnet';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface BoxSelectBoundsLayerProps {
    nodes: CanvasNode[];
    selectedNodeIds: Set<string>;
    isSelecting: boolean;
    visible: boolean;
    isDark?: boolean;
    onDragAreaMouseDown: (
        clientX: number,
        clientY: number,
        options?: { altKey?: boolean },
    ) => void;
    /** 可作正向批量连出的源节点 id（≥2 时显示右侧「+」） */
    batchConnectSourceIds?: string[] | null;
    /** 已在批量拉线 / 反向拨盘时隐藏「+」，避免叠两套手柄 */
    hideBatchConnectPlus?: boolean;
    zoom?: number;
    onStartBatchConnect?: (
        sourceNodeIds: string[],
        anchor: { x: number; y: number },
        e: React.MouseEvent,
    ) => void;
}

const BoxSelectBoundsLayerComponent: React.FC<BoxSelectBoundsLayerProps> = ({
    nodes,
    selectedNodeIds,
    isSelecting,
    visible,
    isDark = false,
    onDragAreaMouseDown,
    batchConnectSourceIds = null,
    hideBatchConnectPlus = false,
    zoom = 1,
    onStartBatchConnect,
}) => {
    useUiLanguage();
    const bounds = useMemo(() => {
        if (selectedNodeIds.size < 2) return null;
        const ids = Array.from(selectedNodeIds);
        const b = calculateBoxSelectBounds(ids, nodes);
        if (b.width <= 0 || b.height <= 0) return null;
        return b;
    }, [selectedNodeIds, nodes]);

    const handleMouseDown = useCallback(
        (e: React.MouseEvent | React.PointerEvent) => {
            if (
                !shouldStartBoxSelectBoundsGroupDrag({
                    button: e.button,
                    ctrlKey: e.ctrlKey,
                    metaKey: e.metaKey,
                })
            ) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            onDragAreaMouseDown(e.clientX, e.clientY, { altKey: e.altKey });
        },
        [onDragAreaMouseDown]
    );

    const show = visible && !isSelecting && bounds && selectedNodeIds.size >= 2;

    const showBatchPlus =
        !!show &&
        !!onStartBatchConnect &&
        !!batchConnectSourceIds &&
        batchConnectSourceIds.length >= 2 &&
        !hideBatchConnectPlus;

    const handleBatchPlusMouseDown = useCallback(
        (e: React.MouseEvent | React.PointerEvent) => {
            if (e.button !== 0 || !bounds || !batchConnectSourceIds || batchConnectSourceIds.length < 2) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            onStartBatchConnect?.(
                batchConnectSourceIds,
                { x: bounds.x + bounds.width + 20, y: bounds.y + bounds.height / 2 },
                e as React.MouseEvent,
            );
        },
        [bounds, batchConnectSourceIds, onStartBatchConnect],
    );

    const handleBatchPlusLeave = useCallback((_e: React.MouseEvent<HTMLDivElement>) => {}, []);
    const {
        elementRef: batchPlusFollowRef,
        onMouseEnter: handleBatchPlusEnter,
        onMouseMove: handleBatchPlusMove,
        onMouseLeave: handleBatchPlusMagnetLeave,
    } = useConnectorMagnet(zoom, handleBatchPlusLeave, HANDLE_PROXIMITY.right);

    const [batchPlusPopped, setBatchPlusPopped] = useState(false);
    useLayoutEffect(() => {
        if (!showBatchPlus) {
            setBatchPlusPopped(false);
            return;
        }
        const frame = window.requestAnimationFrame(() => setBatchPlusPopped(true));
        return () => window.cancelAnimationFrame(frame);
    }, [showBatchPlus]);

    // 组拖期间 React 重渲染可能冲掉包围框 / 顶栏 / 「+」transform，按最近 delta 重放。
    useLayoutEffect(() => {
        if (!show) return;
        if (typeof document === 'undefined') return;
        if (
            !document.body.classList.contains('canvas-box-select-group-dragging') &&
            !document.body.classList.contains('canvas-node-dragging')
        ) {
            return;
        }
        reapplyLastBoxSelectDragChromeOffset();
    }, [show, bounds, selectedNodeIds, nodes, showBatchPlus]);

    if (!show) return null;

    const plusLeft = bounds.x + bounds.width + BOX_SELECT_BATCH_PLUS_GAP_PX;
    const plusTop = bounds.y + bounds.height / 2 - BOX_SELECT_BATCH_PLUS_HIT_HALF_PX;

    return (
        <>
            <div
                className="absolute pointer-events-none"
                style={{
                    // 在分组氛围底(z=3)之上、节点壳(≥10)之下：填充只铺在节点缝隙，不盖住节点内容
                    zIndex: 4,
                    left: bounds.x,
                    top: bounds.y,
                    width: bounds.width,
                    height: bounds.height,
                }}
                data-box-select-bounds
            >
                <div
                    className={`absolute inset-0 pointer-events-none ${BOX_SELECT_MARQUEE_RECT_CLASS}`}
                    data-box-select-frame-visual
                />
                {/* 框选后的包围框内部可直接拖动整组选中节点，画布平移从包围框外空白处开始。
                    层级在节点下：点到节点走节点交互（多选联动组拖），点到节点缝隙仍可组拖。 */}
                <div
                    className="absolute inset-0 pointer-events-auto cursor-grab active:cursor-grabbing rounded-2xl"
                    data-box-select-drag-handle
                    onPointerDown={handleMouseDown}
                />
            </div>
            {showBatchPlus && (
                <div
                    data-box-select-batch-connect
                    className="absolute z-[140] flex h-20 w-20 items-center justify-center pointer-events-auto touch-none"
                    style={{
                        // 不用 CSS translate 垂直居中，留给组拖 chrome 写 translate3d
                        left: plusLeft,
                        top: plusTop,
                    }}
                    onMouseEnter={handleBatchPlusEnter}
                    onMouseMove={handleBatchPlusMove}
                    onMouseLeave={handleBatchPlusMagnetLeave}
                    onPointerDown={handleBatchPlusMouseDown}
                >
                    <div className={`qiaodoumayi-node-handle-slide ${batchPlusPopped ? 'is-active' : ''}`}>
                        <div
                            ref={batchPlusFollowRef}
                            className="connector connector-right qiaodoumayi-node-handle"
                            role="button"
                            aria-label={tUi("从框选批量连接下游节点")}
                            tabIndex={-1}
                            style={{
                                '--qiaodoumayi-handle-color': isDark ? 'rgb(122 122 122)' : 'rgb(113 113 122)',
                                '--qiaodoumayi-handle-hover-color': isDark ? 'rgb(245 245 245)' : 'rgb(24 24 27)',
                                '--qiaodoumayi-handle-bg': isDark ? 'transparent' : 'rgba(255,255,255,0.94)',
                            } as React.CSSProperties}
                        >
                            <Plus size={22} strokeWidth={2} aria-hidden style={{ pointerEvents: 'none' }} />
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export const BoxSelectBoundsLayer = memo(BoxSelectBoundsLayerComponent);
