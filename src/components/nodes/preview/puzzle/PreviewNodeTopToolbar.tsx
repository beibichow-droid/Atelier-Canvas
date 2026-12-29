import React, { useRef } from 'react';
import { ArrowRightSquare, CopyPlus, LayoutGrid, MessageSquare } from 'lucide-react';
import { canvasCapsuleToolbarClass } from '../../../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../../../hooks/useApplyCanvasLockedUiScale';
import { tUi, useUiLanguage } from '../../../../i18n/uiLanguage';


const TOP_TOOLBAR_GAP_PX = 52;

export function PreviewNodeTopToolbar({
    isDark,
    visible,
    opacity,
    puzzleOpen,
    canPuzzle,
    showStoryboard,
    onTogglePuzzle,
    onSendToCanvas,
    onSendToChat,
    onSendToStoryboard,
}: {
    isDark: boolean;
    visible: boolean;
    opacity: number;
    puzzleOpen: boolean;
    canPuzzle: boolean;
    showStoryboard: boolean;
    onTogglePuzzle: () => void;
    onSendToCanvas: () => void;
    onSendToChat: () => void;
    onSendToStoryboard?: () => void;
}) {
    useUiLanguage();
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const labelBtn =
        'toolbar-label-btn h-11 px-3 flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap text-[12px]';
    const labelIdle = isDark ? 'text-zinc-200' : 'text-zinc-700';
    const labelActive = isDark ? 'text-white' : 'text-blue-600';
    const labelDisabled = isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-zinc-400 cursor-not-allowed';

    return (
        <div
            className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 nodrag nopan nowheel transition-opacity duration-200 ease-out"
            data-preview-node-toolbar
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
                marginBottom: `${TOP_TOOLBAR_GAP_PX}px`,
                opacity,
                pointerEvents: visible ? 'auto' : 'none',
            }}
        >
            <div ref={zoomCompRef} style={{ transition: 'none', willChange: 'transform' }}>
                <div
                    className={`transition-all duration-150 ${
                        visible
                            ? 'opacity-100 translate-y-0 scale-100'
                            : 'opacity-0 -translate-y-1 scale-[0.98] pointer-events-none'
                    }`}
                >
                    <div
                        className={`input-node-fast-tooltip ${
                            isDark ? 'input-node-fast-tooltip--dark' : 'input-node-fast-tooltip--light'
                        } box-select-toolbar-capsule flex items-center overflow-hidden ${canvasCapsuleToolbarClass(isDark)}`}
                    >
                        <button
                            type="button"
                            className={`${labelBtn} toolbar-label-btn--capsule-start ${
                                !canPuzzle ? labelDisabled : puzzleOpen ? labelActive : labelIdle
                            }`}
                            data-toolbar-active={puzzleOpen ? 'true' : 'false'}
                            disabled={!canPuzzle}
                            onClick={onTogglePuzzle}
                        >
                            <CopyPlus size={16} className="shrink-0" />
                            <span>{puzzleOpen ? tUi("收起拼图") : tUi("拼图")}</span>
                        </button>
                        <button
                            type="button"
                            className={`${labelBtn} ${labelIdle}`}
                            onClick={onSendToCanvas}
                        >
                            <ArrowRightSquare size={16} className="shrink-0" />
                            <span>{tUi("发送到画布")}</span>
                        </button>
                        <button
                            type="button"
                            className={`${labelBtn} ${labelIdle}`}
                            onClick={onSendToChat}
                        >
                            <MessageSquare size={16} className="shrink-0" />
                            <span>{tUi("发送到对话")}</span>
                        </button>
                        {showStoryboard && (
                            <button
                                type="button"
                                className={`${labelBtn} ${labelIdle}`}
                                onClick={onSendToStoryboard}
                            >
                                <LayoutGrid size={16} className="shrink-0" />
                                <span>{tUi("发送到分镜")}</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
