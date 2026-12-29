/**
 * 兼容旧入口：存储已并入设置侧栏。
 * 仍保留独立弹窗壳，避免外部 import 断裂。
 */
import React from 'react';
import { X } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { StorageSettingsPane } from '../settings/StorageSettingsPane';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface StorageManageModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    history?: HistoryItem[];
}

export const StorageManageModal: React.FC<StorageManageModalProps> = ({
    isOpen,
    onClose,
    isDark,
    history = [],
}) => {
    useUiLanguage();
    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 sketch-modal-overlay sketch-modal-enter z-[100] flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                className={`sketch-modal sketch-modal-enter w-[700px] max-h-[90vh] flex flex-col ${isDark ? 'sketch-modal-dark' : ''}`}
                onClick={(e) => e.stopPropagation()}
            >
                <header className={isDark ? 'sketch-modal-header sketch-modal-header-dark' : 'sketch-modal-header'}>
                    <h3 className={`sketch-section-title ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{tUi("存储")}</h3>
                    <button type="button" onClick={onClose} className={isDark ? 'sketch-modal-close sketch-modal-close-dark' : 'sketch-modal-close'} aria-label={tUi("关闭")}>
                        <X size={16} strokeWidth={1.75} />
                    </button>
                </header>
                <div className={`flex-1 overflow-y-auto hide-scrollbar px-6 py-5${isDark ? ' settings-workspace-dark' : ''}`}>
                    <StorageSettingsPane isDark={isDark} history={history} active={isOpen} />
                </div>
            </div>
        </div>
    );
};

export default StorageManageModal;
