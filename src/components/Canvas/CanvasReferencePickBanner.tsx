import React from 'react';
import { Crosshair, X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface CanvasReferencePickBannerProps {
    active: boolean;
    onCancel: () => void;
    selectedCount?: number;
}

/** Viewport-locked status pill shown while a prompt panel is picking a node. */
export function CanvasReferencePickBanner({ active, onCancel, selectedCount = 0 }: CanvasReferencePickBannerProps) {
    useUiLanguage();
    if (!active) return null;

    return (
        <div
            data-canvas-reference-pick-banner
            className="canvas-reference-pick-banner pointer-events-none absolute left-1/2 top-[18px] z-[10020] -translate-x-1/2"
            role="status"
            aria-live="polite"
        >
            <div className="pointer-events-auto flex h-9 items-center gap-2 rounded-xl border border-sky-300/25 bg-[#0d9bd8] px-3 text-[13px] font-semibold text-white shadow-[0_10px_34px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-xl">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/15" aria-hidden>
                    <Crosshair size={13} strokeWidth={2.2} />
                </span>
                <span>{tUi("从画布选择参考")}</span>
                <span className="text-[11px] font-normal text-white/80">{tUi('已选 ')}{selectedCount}</span>
                <span className="h-4 w-px bg-white/25" aria-hidden />
                <button
                    type="button"
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onCancel();
                    }}
                    className="flex h-6 items-center gap-1 rounded-full bg-black/15 px-2 text-[11px] font-medium text-white/95 transition-colors hover:bg-black/25"
                    aria-label={tUi("退出画布参考选择")}
                    title={tUi("退出并保留已选参考")}
                >
                    <X size={11} strokeWidth={2.2} aria-hidden />
                </button>
            </div>
        </div>
    );
}

