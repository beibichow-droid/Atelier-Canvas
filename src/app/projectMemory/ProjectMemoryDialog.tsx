import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useStudioContentTheme } from '../studioShell/studioContentTheme';
import { tUi } from '../../i18n/uiLanguage';
import '../studioShell/studioMemory.css';

export function MemoryDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const theme = useStudioContentTheme();
    useEffect(() => { const node = dialog.current!; node.showModal(); return () => node.close(); }, []);
    return <dialog ref={dialog} className="zm-dialog" style={theme.vars as CSSProperties} aria-label={tUi(title)} onCancel={event => {
        if (dialog.current?.querySelector('.node-dropdown-menu')) { event.preventDefault(); return; }
        onClose();
    }} onClose={onClose} onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) onClose();
    }}>
        <header><div><span className="zm-eyebrow">{tUi('知序 · 创作记忆')}</span><h2>{tUi(title)}</h2></div><button type="button" className="zm-icon" aria-label={tUi('关闭')} onClick={onClose}><X size={18} /></button></header>
        {children}
    </dialog>;
}
