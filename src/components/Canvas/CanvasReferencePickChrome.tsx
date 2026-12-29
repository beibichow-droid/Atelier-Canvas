import React, { useLayoutEffect, useRef } from 'react';
import { Check, MousePointerClick } from 'lucide-react';
import { attachCanvasReferencePickMotion } from './canvasReferencePickMotion';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface CanvasReferencePickChromeProps {
    label: string;
    isDark: boolean;
    selected?: boolean;
    blockedReason?: string;
    onSelect?: () => void;
}

/** Pick hit surface, hover feedback and persistent selection marker. */
export function CanvasReferencePickChrome({ label, isDark, selected = false, blockedReason, onSelect }: CanvasReferencePickChromeProps) {
    useUiLanguage();
    const chromeRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (blockedReason) return;
        const root = chromeRef.current?.closest<HTMLElement>('.node-wrapper');
        const surface = root?.querySelector<HTMLElement>('[data-connect-tilt-host]');
        if (root && surface) return attachCanvasReferencePickMotion(root, surface);
    }, [blockedReason]);
    return (
            <div
                ref={chromeRef}
                data-canvas-reference-pick-chrome
                data-selected={selected || undefined}
                data-blocked={Boolean(blockedReason) || undefined}
                className={`canvas-reference-pick-chrome absolute inset-0 z-[74] rounded-[inherit] ${isDark ? 'text-white' : 'text-zinc-800'}`}
                role={blockedReason ? undefined : 'checkbox'}
                aria-label={blockedReason ? undefined : `${selected ? tUi('取消选择 ') : tUi('选择 ')}${label}`}
                aria-checked={blockedReason ? undefined : selected}
                tabIndex={blockedReason ? undefined : 0}
                onMouseDown={blockedReason ? event => event.stopPropagation() : undefined}
                onClick={event => event.stopPropagation()}
                onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); }}
                onKeyDown={event => {
                    if (blockedReason || (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault(); event.stopPropagation(); onSelect?.();
                }}
            >
                {!blockedReason && <span className="canvas-reference-pick-check" aria-hidden>{selected && <Check size={14} strokeWidth={2.5} />}</span>}
                <div className="canvas-reference-pick-label absolute right-[calc(100%+9px)] top-1/2 flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-[#252525]/95 px-2.5 py-1.5 text-[11px] font-medium text-white opacity-0 shadow-[0_8px_22px_rgba(0,0,0,0.32)]">
                    <MousePointerClick size={12} strokeWidth={1.9} />
                    <span>{blockedReason || `${selected ? tUi('取消选择 ') : tUi('选择 ')}${label}`}</span>
                </div>
            </div>
    );
}

