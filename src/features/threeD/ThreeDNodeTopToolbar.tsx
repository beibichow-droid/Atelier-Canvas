import React from 'react';
import { Download, Expand, Tag } from 'lucide-react';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass } from '../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const TOOLBAR_GAP_PX = 52;

export function startCanvasNodeLabelEdit(nodeId: string) {
    window.dispatchEvent(new CustomEvent('qiaodoumayi-edit-node-label', { detail: { nodeId } }));
}

export function ThreeDNodeTopToolbar({
    nodeId,
    isSelected,
    isDark,
    canvasZoomMediaOpacity,
    canPreview,
    onPreview,
    onDownload,
}: {
    nodeId: string;
    isSelected: boolean;
    isDark: boolean;
    canvasZoomMediaOpacity: number;
    canPreview: boolean;
    onPreview: (event: React.MouseEvent) => void;
    onDownload: (event: React.MouseEvent) => void;
}) {
    useUiLanguage();
    const zoomCompRef = React.useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const btnClass = canvasFloatToolbarBtnClass(isDark);

    return (
        <div
            className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-three-d-node-toolbar=""
            onDoubleClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
            }}
            style={{
                marginBottom: `${TOOLBAR_GAP_PX}px`,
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
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                >
                    <div
                        data-canvas-float-toolbar=""
                        className={canvasFloatToolbarClass(isDark)}
                    >
                        <button
                            type="button"
                            className={`${btnClass} disabled:opacity-40`}
                            data-tip={tUi("预览")}
                            disabled={!canPreview}
                            onClick={(event) => {
                                event.stopPropagation();
                                onPreview(event);
                            }}
                        >
                            <Expand size={16} />
                        </button>
                        <button
                            type="button"
                            className={btnClass}
                            data-tip={tUi("标签")}
                            onClick={(event) => {
                                event.stopPropagation();
                                startCanvasNodeLabelEdit(nodeId);
                            }}
                        >
                            <Tag size={16} />
                        </button>
                        <button
                            type="button"
                            className={`${btnClass} disabled:opacity-40`}
                            data-tip={tUi("下载")}
                            disabled={!canPreview}
                            onClick={(event) => {
                                event.stopPropagation();
                                onDownload(event);
                            }}
                        >
                            <Download size={16} />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
