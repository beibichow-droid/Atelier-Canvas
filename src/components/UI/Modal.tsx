import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/** 弹层遮罩层级（需高于加号溢出菜单 100001） */
export const MODAL_Z_INDEX = 100050;
/** Portal 下拉挂 body 时需高于遮罩，否则菜单会压在弹窗下面看不见 */
export const MODAL_NESTED_MENU_Z_INDEX = 100060;

type ModalLayerValue = { nestedMenuZIndex: number };

const ModalLayerContext = createContext<ModalLayerValue | null>(null);

/** 在 Modal 内的 Portal 菜单自动抬到遮罩之上；弹窗外仍用 fallback */
export function useModalNestedMenuZIndex(explicit?: number, fallback = 9999): number {
    const layer = useContext(ModalLayerContext);
    if (explicit != null) return explicit;
    return layer?.nestedMenuZIndex ?? fallback;
}

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    theme?: 'dark' | 'light';
    /** 面板宽度 Tailwind class，默认 w-[680px] */
    panelWidthClass?: string;
}

export const Modal: React.FC<ModalProps> = ({ 
    isOpen, 
    onClose, 
    title, 
    children, 
    theme = 'dark',
    panelWidthClass = 'w-[680px]',
}) => {
    if (!isOpen) return null;
    
    const isDark = theme === 'dark';
    
    return createPortal(
        <ModalLayerContext.Provider value={{ nestedMenuZIndex: MODAL_NESTED_MENU_Z_INDEX }}>
            <div 
                className="fixed inset-0 z-[100050] flex items-center justify-center bg-black/45 backdrop-blur-md" 
                onClick={onClose}
            >
                <div
                    className={`rounded-xl shadow-2xl ${panelWidthClass} max-w-[90vw] overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[85vh] border ${
                        isDark ? 'bg-[#09090b] border-zinc-800' : 'bg-white border-zinc-200'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div
                        className={`flex items-center justify-between p-5 border-b shrink-0 ${
                            isDark ? 'border-zinc-800/50' : 'border-zinc-200'
                        }`}
                    >
                        <h3 className={`font-bold text-lg ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                            {title}
                        </h3>
                        <button
                            onClick={onClose}
                            className={isDark ? 'text-zinc-500 hover:text-white' : 'text-zinc-500 hover:text-zinc-900'}
                        >
                            <X size={20} />
                        </button>
                    </div>
                    <div className={`p-0 overflow-y-auto custom-scrollbar flex-1 ${isDark ? 'bg-[#09090b]' : 'bg-white'}`}>
                        {children}
                    </div>
                </div>
            </div>
        </ModalLayerContext.Provider>,
        document.body,
    );
};
