import React from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface PromptExpandButtonProps {
    expanded: boolean;
    isDark: boolean;
    onToggle: () => void;
    className?: string;
}

export const PromptExpandButton: React.FC<PromptExpandButtonProps> = ({
    expanded,
    isDark,
    onToggle,
    className = '',
}) => {
    useUiLanguage();
    const accessibleLabel = expanded ? '收起提示词区域' : '放大提示词区域';

    return (
        <button
            type="button"
            aria-label={tUi(accessibleLabel)}
            aria-expanded={expanded}
            className={`flex h-7 w-7 items-center justify-center rounded-md bg-transparent transition-colors ${
                isDark ? 'text-zinc-300 hover:text-white' : 'text-zinc-600 hover:text-zinc-950'
            } ${className}`}
            onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                onToggle();
            }}
            onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
        >
            {expanded ? <Minimize2 size={15} strokeWidth={2} /> : <Maximize2 size={15} strokeWidth={2} />}
        </button>
    );
};
