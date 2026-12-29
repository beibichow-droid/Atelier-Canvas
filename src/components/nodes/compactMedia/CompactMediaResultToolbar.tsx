import React, { useRef } from 'react';
import { Download, Expand } from 'lucide-react';
import { CanvasPinTrigger } from '../../Canvas/pin/CanvasPinTrigger';
import { isPinnableNode, parseColorPins } from '../../../utils/canvasColorPins';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass } from '../../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../../hooks/useApplyCanvasLockedUiScale';
import type { CanvasNode } from '../../../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** 与绘画 / 图片输入顶栏一致：底边距节点顶边固定世界坐标间距 */
const COMPACT_MEDIA_TOP_TOOLBAR_GAP_PX = 52;

export function CompactMediaResultToolbar({
    node,
    isSelected,
    isDark,
    canvasZoomMediaOpacity,
    onDownload,
    onFullscreen,
}: {
    node: CanvasNode;
    isSelected: boolean;
    isDark: boolean;
    canvasZoomMediaOpacity: number;
    onDownload: (e: React.MouseEvent) => void;
    onFullscreen: (e: React.MouseEvent) => void;
}) {
    useUiLanguage();
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const btnClass = canvasFloatToolbarBtnClass(isDark);

    return (
        <div
            className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-compact-media-toolbar
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            style={{
                marginBottom: `${COMPACT_MEDIA_TOP_TOOLBAR_GAP_PX}px`,
                opacity: canvasZoomMediaOpacity,
                pointerEvents: isSelected ? 'auto' : 'none',
            }}
        >
            <div ref={zoomCompRef} style={{ transition: 'none', willChange: 'transform' }}>
                <div
                    className={`transition-all duration-150 ${
                        isSelected
                            ? 'opacity-100 translate-y-0 scale-100'
                            : 'opacity-0 -translate-y-1 scale-[0.98] pointer-events-none'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div
                        data-canvas-pin-toolbar=""
                        data-canvas-float-toolbar=""
                        className={canvasFloatToolbarClass(isDark)}
                    >
                        <div className="flex items-center">
                            {isPinnableNode(node) && (
                                <CanvasPinTrigger
                                    nodeIds={[node.id]}
                                    pins={parseColorPins(node)}
                                    isDark={isDark}
                                    size="compact"
                                />
                            )}
                            <button
                                type="button"
                                className={btnClass}
                                onClick={onDownload}
                                data-tip={tUi("下载")}
                            >
                                <Download size={16} />
                            </button>
                            <button
                                type="button"
                                className={btnClass}
                                onClick={onFullscreen}
                                data-tip={tUi("全屏")}
                            >
                                <Expand size={16} />
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
