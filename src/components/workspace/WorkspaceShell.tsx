import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface WorkspaceShellProps {
    embedded?: boolean;
    isDark: boolean;
    onClose: () => void;
    brand: string;
    title: string;
    sidebar: React.ReactNode;
    children: React.ReactNode;
    hidden?: boolean;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
    isDark,
    onClose,
    brand,
    title,
    sidebar,
    children,
    embedded = false,
    hidden = false,
}) => {
    useUiLanguage();
    useEffect(() => {
        if (embedded || hidden) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose, embedded, hidden]);

    if (embedded) return <div className="studio-settings-features">
        <aside>{sidebar}</aside>
        <section><h3 className="settings-workspace-page-title">{tUi(title)}</h3>{children}</section>
    </div>;

    const dialog = (
        <div
            className="sketch-modal-overlay sketch-modal-enter settings-workspace-overlay fixed inset-0 z-[100] flex items-center justify-center"
            hidden={hidden}
            onClick={onClose}
        >
            <div
                className={`sketch-modal sketch-modal-enter settings-workspace${isDark ? ' sketch-modal-dark settings-workspace-dark' : ''}`}
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="workspace-page-title"
            >
                <aside className="settings-workspace-sidebar">
                    <div className="settings-workspace-brand">{tUi(brand)}</div>
                    {sidebar}
                </aside>
                <section className="settings-workspace-main">
                    <header className="settings-workspace-header">
                        <h2 id="workspace-page-title" className="settings-workspace-page-title">
                            {tUi(title)}
                        </h2>
                        <button
                            type="button"
                            onClick={onClose}
                            className={`settings-workspace-close${isDark ? ' is-dark' : ''}`}
                            aria-label={tUi("返回应用")}
                            title={tUi("返回应用")}
                        >
                            <X size={16} strokeWidth={1.75} />
                        </button>
                    </header>
                    <div className="settings-workspace-body hide-scrollbar">{children}</div>
                </section>
            </div>
        </div>
    );

    return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
};

export const WorkspaceLoadingBody: React.FC<{ isDark: boolean }> = ({ isDark }) => { useUiLanguage(); return ((
    <div className="space-y-3" aria-hidden>
        <div className={`h-4 w-1/3 rounded ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
        <div className={`h-9 w-full rounded-xl ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
        <div className={`h-9 w-full rounded-xl ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
        <div className={`h-9 w-2/3 rounded-xl ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
    </div>
)); };
