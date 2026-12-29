import React from 'react';
import { ImageOff, RotateCw } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export function CompactMediaPreviewFailCard({
    isDark,
    onRetry,
}: {
    isDark: boolean;
    onRetry: () => void;
}) {
    useUiLanguage();
    return (
        <div
            className={`absolute inset-0 z-[80] flex flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center pointer-events-auto ${
                isDark ? 'bg-[#1f1f1f]/80' : 'bg-white/80'
            }`}
            data-compact-media-preview-fail
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            <ImageOff
                size={48}
                className={isDark ? 'text-zinc-400' : 'text-zinc-500'}
                strokeWidth={1.25}
            />
            <p className={`text-sm font-medium ${isDark ? 'text-zinc-100' : 'text-zinc-800'}`}>
                {tUi("预览加载失败")}</p>
            <p className={`max-w-[200px] text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tUi("图片无法显示，可重试加载")}</p>
            <button
                type="button"
                className={`nodrag nopan mt-2 inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs ${
                    isDark
                        ? 'border-white/15 text-zinc-100 hover:bg-white/10'
                        : 'border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                }`}
                onClick={(e) => {
                    e.stopPropagation();
                    onRetry();
                }}
            >
                <RotateCw size={14} />
                {tUi("重试")}</button>
        </div>
    );
}
