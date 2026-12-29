import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

/**
 * 面板头只放图标与标题；关闭键浮在右上角的独立层。
 * 关闭键自己拦 mousedown，避免以后接入拖拽时点关闭触发拖动。
 */
export function WorkspacePreviewHeader({ icon, tag, title, onClose }: { icon: ReactNode; tag?: string; title: string; onClose: () => void }) {
    useUiLanguage();
    return (
        <>
            <header className="pw-preview-head">
                <span className="pw-preview-head__icon" aria-hidden>{icon}</span>
                {tag ? <span className="pw-type-tag">{tUi(tag)}</span> : null}
                <strong title={title}>{title}</strong>
            </header>
            <div className="pw-floating-close" data-floating-close onMouseDown={event => event.stopPropagation()}>
                <button type="button" aria-label={tUi('关闭')} title={tUi('关闭')} onClick={onClose}><X size={15} /></button>
            </div>
        </>
    );
}
