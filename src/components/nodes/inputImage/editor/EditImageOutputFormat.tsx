import React from 'react';
import { GPT_IMAGE_2_FAL_FORMAT_LABELS } from '../../../../utils/gptImage2Fal';

type Props = { value: string; open: boolean; disabled: boolean; isDark: boolean;
    onToggle: () => void; onSelect: (format: string) => void };
/** Display and event isolation only; no node, model memory or document writes. */
export function EditImageOutputFormat({ value, open, disabled, isDark, onToggle, onSelect }: Props) {
    return (
    <div className="relative shrink-0 overflow-visible">
        <button
            type="button"
            disabled={disabled}
            onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                onToggle();
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border whitespace-nowrap ${
                isDark
                    ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                    : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
            }`}
        >
            {GPT_IMAGE_2_FAL_FORMAT_LABELS[
                String(
                    value || 'png',
                ).toLowerCase()
            ] || 'PNG'}
        </button>
        {open ? (
            <div
                className={`node-dropdown-menu absolute bottom-full right-0 mb-1 w-24 rounded-lg shadow-xl p-1 z-[100] border ${
                    isDark
                        ? 'bg-[#1f1f1f] border-zinc-700'
                        : 'bg-white border-zinc-200'
                }`}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {['png', 'jpeg', 'webp'].map((v) => (
                    <button
                        key={v}
                        type="button"
                        onClick={() => {
                            onSelect(v);
                        }}
                        className={`w-full px-2 py-1.5 rounded text-left text-xs transition-colors ${
                            isDark
                                ? 'hover:bg-zinc-800 text-zinc-300'
                                : 'hover:bg-zinc-100 text-zinc-700'
                        } ${String(value || 'png') === v ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                    >
                        {GPT_IMAGE_2_FAL_FORMAT_LABELS[v] || v.toUpperCase()}
                    </button>
                ))}
            </div>
                ) : null}
    </div>

    );
}
