import React from 'react';
import { Plus } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export interface CanvasReferencePickerButtonProps {
    isDark: boolean;
    active?: boolean;
    disabled?: boolean;
    title?: string;
    onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

/**
 * qiaodomayi-style reference slot shared by image, video, text, music and speech
 * prompt panels. The canvas-level picker owns the actual connection state.
 */
export function CanvasReferencePickerButton({
    isDark,
    active = false,
    disabled = false,
    title = '从画布选择参考节点',
    onClick,
}: CanvasReferencePickerButtonProps) {
    useUiLanguage();
    return (
        <button
            type="button"
            data-canvas-reference-picker-button
            data-active={active ? 'true' : undefined}
            aria-pressed={active}
            aria-label={active ? tUi("正在从画布选择参考") : title}
            title={active ? tUi("正在选择参考，点击顶部叉叉退出") : title}
            disabled={disabled}
            onMouseDown={(event) => {
                event.stopPropagation();
            }}
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onClick?.(event);
            }}
            className={`canvas-reference-picker-button relative flex size-[38px] shrink-0 items-center justify-center rounded-[10px] border transition-[color,background-color,border-color,box-shadow,transform] duration-150 ${
                active
                    ? 'border-sky-400 bg-sky-500/15 text-sky-300 shadow-[0_0_0_1px_rgba(56,189,248,0.18),0_0_18px_rgba(14,165,233,0.16)]'
                    : isDark
                      ? 'border-white/10 bg-white/[0.08] text-white/60 hover:bg-white/[0.12] hover:text-foreground'
                      : 'border-zinc-200 bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-600'
            } ${disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer active:scale-[0.96]'}`}
        >
            <Plus size={16} strokeWidth={2} aria-hidden />
        </button>
    );
}

