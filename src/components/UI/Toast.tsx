/**
 * Toast 通知组件
 * 用于显示操作反馈，如下载完成、错误提示等
 */

import React, { useEffect, useLayoutEffect, useRef, useState, memo } from 'react';
import { CheckCircle, XCircle, AlertCircle, X, Download, Loader2 } from 'lucide-react';
import { removeToast as removeToastFromStore, useToasts } from '../../utils/toastStore';
import { useShouldHideCanvasToastsForPet } from '../../features/desktopPet/desktopPetNotifications';
import './projectOpenToast.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface ToastItem {
    id: string;
    type: ToastType;
    message: string;
    duration?: number; // 毫秒，0 表示不自动关闭
    progress?: number; // 0-100，用于显示进度
    placement?: 'canvas-top';
    /** 同一 key 只保留一条，避免下载提示顶掉项目保存提示 */
    noticeKey?: string;
}

interface ToastProps {
    toast: ToastItem;
    onClose: (id: string) => void;
    isDark: boolean;
}

const ToastComponent: React.FC<ToastProps> = ({ toast, onClose, isDark }) => {
    useUiLanguage();
    const [isExiting, setIsExiting] = useState(false);
    
    useEffect(() => {
        if (toast.duration && toast.duration > 0) {
            const timer = setTimeout(() => {
                setIsExiting(true);
                setTimeout(() => onClose(toast.id), 300);
            }, toast.duration);
            return () => clearTimeout(timer);
        }
    }, [toast.id, toast.duration, onClose]);
    
    const handleClose = () => {
        if (toast.type === 'loading') {
            try {
                window.dispatchEvent(
                    new CustomEvent('qdm-loading-toast-closed', { detail: { id: toast.id } }),
                );
            } catch {
                /* ignore */
            }
        }
        setIsExiting(true);
        setTimeout(() => onClose(toast.id), 300);
    };
    
    const getIcon = () => {
        switch (toast.type) {
            case 'success':
                return <CheckCircle size={18} className="text-green-500" />;
            case 'error':
                return <XCircle size={18} className="text-red-500" />;
            case 'warning':
                return <AlertCircle size={18} className="text-amber-500" />;
            case 'loading':
                return <Loader2 size={18} className="text-blue-500 animate-spin" />;
            default:
                return <Download size={18} className="text-blue-500" />;
        }
    };
    
    const getBgColor = () => {
        if (isDark) {
            switch (toast.type) {
                case 'success': return 'bg-green-900/90 border-green-700';
                case 'error': return 'bg-red-900/90 border-red-700';
                case 'warning': return 'bg-amber-900/90 border-amber-700';
                case 'loading': return 'bg-blue-900/90 border-blue-700';
                default: return 'bg-zinc-800/95 border-zinc-700';
            }
        } else {
            switch (toast.type) {
                case 'success': return 'bg-green-50 border-green-300';
                case 'error': return 'bg-red-50 border-red-300';
                case 'warning': return 'bg-amber-50 border-amber-300';
                case 'loading': return 'bg-blue-50 border-blue-300';
                default: return 'bg-white border-zinc-300';
            }
        }
    };
    
    return (
        <div
            role={toast.placement === 'canvas-top' ? 'status' : undefined}
            data-project-open-toast={toast.placement === 'canvas-top' ? (isDark ? 'dark' : 'light') : undefined}
            data-exiting={isExiting || undefined}
            className={`
                flex items-center gap-3 px-4 py-3 rounded-lg border backdrop-blur-sm
                transition-all duration-300 min-w-[280px] max-w-[400px]
                ${toast.placement === 'canvas-top' ? '' : `shadow-lg ${getBgColor()}`}
                ${isExiting ? 'opacity-0 translate-x-4' : 'opacity-100 translate-x-0'}
            `}
        >
            {getIcon()}
            <div className="flex-1 min-w-0">
                <p className={`text-sm font-medium whitespace-pre-line break-words ${isDark ? 'text-zinc-100' : 'text-zinc-800'}`}>
                    {tUi(toast.message)}
                </p>
                {/* 进度条 */}
                {toast.progress !== undefined && toast.progress >= 0 && (
                    <div className="mt-2 h-1.5 bg-zinc-700/30 rounded-full overflow-hidden">
                        <div 
                            className="h-full bg-blue-500 rounded-full transition-all duration-300"
                            style={{ width: `${toast.progress}%` }}
                        />
                    </div>
                )}
            </div>
            <button
                type="button"
                onClick={handleClose}
                aria-label={tUi("关闭")}
                className={`p-1 rounded-full transition-colors ${
                    isDark ? 'hover:bg-zinc-700 text-zinc-400' : 'hover:bg-zinc-200 text-zinc-500'
                }`}
            >
                <X size={14} />
            </button>
        </div>
    );
};

// Toast 容器
interface ToastContainerProps {
    toasts?: ToastItem[];
    onClose?: (id: string) => void;
    isDark: boolean;
}

export const ToastContainer: React.FC<Partial<ToastContainerProps> & { isDark: boolean }> = memo(({
    toasts: toastsProp,
    onClose,
    isDark,
}) => {
    useUiLanguage();
    const storeToasts = useToasts();
    const hideCanvasToasts = useShouldHideCanvasToastsForPet();
    const toasts = (toastsProp ?? storeToasts).filter((toast) => {
        if (!hideCanvasToasts) return true;
        return toast.type !== 'success' && toast.type !== 'error';
    });
    const handleClose = onClose ?? removeToastFromStore;
    const layerRef = useRef<HTMLDivElement>(null);
    const toastLayerKey = toasts.map(toast => toast.id).join('\n');
    useLayoutEffect(() => {
        const layer = layerRef.current;
        if (!layer || toasts.length === 0 || typeof layer.showPopover !== 'function') return;
        // 模态 dialog 在浏览器顶层，普通 z-index 盖不住。提示改走同一顶层，并排到当前弹窗之上。
        layer.setAttribute('popover', 'manual');
        try {
            const coveredByDialog = layer.matches(':popover-open') && !!document.querySelector('dialog[open]');
            if (coveredByDialog) layer.hidePopover();
            if (!layer.matches(':popover-open')) layer.showPopover();
        } catch {
            /* 弹层正在切换时忽略 */
        }
    }, [toastLayerKey, toasts.length]);
    if (toasts.length === 0) return null;
    
    return (
        <div ref={layerRef} className="toast-top-layer">
        <div className="fixed bottom-[72px] right-4 z-[9999] flex flex-col gap-2 pointer-events-auto">
            {toasts.filter(toast => toast.placement !== 'canvas-top').map(toast => (
                <ToastComponent
                    key={toast.id}
                    toast={toast}
                    onClose={handleClose}
                    isDark={isDark}
                />
            ))}
        </div>
        <div className="project-open-toast-position">
            {toasts.filter(toast => toast.placement === 'canvas-top').map(toast => (
                <ToastComponent key={toast.id} toast={toast} onClose={handleClose} isDark={isDark} />
            ))}
        </div>
        </div>
    );
});

ToastContainer.displayName = 'ToastContainer';

export {
    useToast,
    addToast,
    removeToast,
    updateToast,
    toastSuccess,
    toastError,
    toastWarning,
    toastInfo,
    toastLoading,
} from '../../utils/toastStore';

export default ToastContainer;
