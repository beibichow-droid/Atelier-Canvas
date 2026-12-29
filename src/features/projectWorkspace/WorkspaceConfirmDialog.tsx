import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

/** 关闭守卫用的确认框。挂载即聚焦，键盘用户可以直接 Esc。 */
export function WorkspaceConfirmDialog({ title, description, confirmText, onConfirm, onCancel }: {
    title: string;
    description?: string;
    confirmText: string;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    useUiLanguage();
    const dialog = useRef<HTMLDivElement>(null);
    useEffect(() => { dialog.current?.focus(); }, []);
    return createPortal(
        <div className="pw-dialog-mask" onPointerDown={event => { if (event.target === event.currentTarget) onCancel(); }}>
            <div ref={dialog} className="pw-dialog" role="alertdialog" aria-modal="true" aria-label={title} tabIndex={-1}
                onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } }}>
                <h2>{title}</h2>
                {description ? <p>{description}</p> : null}
                <div className="pw-dialog__actions">
                    <button type="button" onClick={onCancel}>{tUi('取消')}</button>
                    <button type="button" className="is-danger" onClick={onConfirm}>{confirmText}</button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
