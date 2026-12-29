import React, { useRef } from 'react';
import { Download, Expand } from 'lucide-react';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass } from '../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 与上传节点 InputImageTopToolbar 一致：工具栏底边到节点顶边 52px */
const GAP_PX = 52;

export function ImageTileToolbar({
    isSelected,
    isDark,
    canvasZoomMediaOpacity,
    canExport,
    onDownload,
    onFullscreen,
}: {
    isSelected: boolean;
    isDark: boolean;
    canvasZoomMediaOpacity: number;
    canExport: boolean;
    onDownload: (e: React.MouseEvent) => void;
    onFullscreen: (e: React.MouseEvent) => void;
}) {
    useUiLanguage();
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const btnClass = canvasFloatToolbarBtnClass(isDark);

    return (
        <div
            className="pointer-events-auto absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-image-tile-toolbar
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            style={{
                marginBottom: `${GAP_PX}px`,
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
                >
                    <div
                        data-canvas-float-toolbar=""
                        className={canvasFloatToolbarClass(isDark)}
                    >
                        <button
                            type="button"
                            className={btnClass}
                            data-tip={tUi("下载当前视窗")}
                            data-download-button="1"
                            aria-label={tUi("下载当前视窗")}
                            disabled={!canExport}
                            onClick={onDownload}
                        >
                            <Download size={16} />
                        </button>
                        <button
                            type="button"
                            className={btnClass}
                            data-tip={tUi("全屏查看")}
                            aria-label={tUi("全屏查看")}
                            disabled={!canExport}
                            onClick={onFullscreen}
                        >
                            <Expand size={16} />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
