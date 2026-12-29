import React, { useRef } from 'react';
import { Columns2, Expand, Eye, Sparkles, Square } from 'lucide-react';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass } from '../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import type { CompareMode } from '../../utils/imageCompareLogic';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const GAP_PX = 52;

const MODE_ITEMS: { id: CompareMode; label: string; icon: React.ReactNode }[] = [
    { id: 'slider', label: '滑动对比', icon: <Square size={16} /> },
    { id: 'sideBySide', label: '并排对比', icon: <Columns2 size={16} /> },
    { id: 'overlay', label: '叠加对比', icon: <Eye size={16} /> },
    { id: 'tap', label: '点按', icon: <Sparkles size={16} /> },
];

export function ImageCompareToolbar({
    isSelected,
    isDark,
    canvasZoomMediaOpacity,
    mode,
    onModeChange,
    onFullscreen,
}: {
    isSelected: boolean;
    isDark: boolean;
    canvasZoomMediaOpacity: number;
    mode: CompareMode;
    onModeChange: (mode: CompareMode) => void;
    onFullscreen: (e: React.MouseEvent) => void;
}) {
    useUiLanguage();
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const btnClass = canvasFloatToolbarBtnClass(isDark);

    return (
        <div
            className="pointer-events-auto absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-image-compare-toolbar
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
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div
                        data-canvas-float-toolbar=""
                        className={canvasFloatToolbarClass(isDark)}
                    >
                        {MODE_ITEMS.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                className={btnClass}
                                data-tip={item.label}
                                data-toolbar-active={mode === item.id ? 'true' : 'false'}
                                aria-label={item.label}
                                aria-pressed={mode === item.id}
                                onClick={() => onModeChange(item.id)}
                            >
                                {item.icon}
                            </button>
                        ))}
                        <button
                            type="button"
                            className={btnClass}
                            data-tip={tUi("全屏")}
                            aria-label={tUi("全屏")}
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
