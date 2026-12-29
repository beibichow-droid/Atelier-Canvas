import React from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenSeedanceReplaceMenuState = { x: number; y: number; index: number };

export type GenSeedanceReplaceMenuProps = {
    menu: GenSeedanceReplaceMenuState;
    isDark: boolean;
    onClose: () => void;
    onReplace: (index: number) => void;
};

export function GenSeedanceReplaceMenu({ menu, isDark, onClose, onReplace }: GenSeedanceReplaceMenuProps) {
    useUiLanguage();
    return createPortal(
        <>
            <div
                className="fixed inset-0 z-[9998]"
                aria-hidden
                onClick={onClose}
                onContextMenu={(e) => {
                    e.preventDefault();
                    onClose();
                }}
            />
            <div
                className={`fixed z-[9999] min-w-[120px] py-1 rounded-lg shadow-lg border text-[12px] ${
                    isDark ? 'bg-zinc-800 border-zinc-600 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                }`}
                style={{ left: menu.x, top: menu.y }}
            >
                <button
                    type="button"
                    className={`w-full px-3 py-2 text-left flex items-center gap-2 ${
                        isDark ? 'hover:bg-zinc-700' : 'hover:bg-zinc-100'
                    }`}
                    onClick={() => onReplace(menu.index)}
                >
                    <ImagePlus size={12} />
                    {tUi("替换素材")}</button>
            </div>
        </>,
        document.body,
    );
}
