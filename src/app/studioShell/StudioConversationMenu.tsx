import { Ellipsis } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export type ConversationMenuItem = { id: string; label: string; icon?: ReactNode; checked?: boolean; disabled?: boolean; heading?: boolean; separator?: boolean; danger?: boolean };
export type ConversationMenuHandle = { openAt: (x: number, y: number) => void };

/** Homepage-only menu, sharing the existing sidebar's rounded menu appearance. */
export const StudioConversationMenu = forwardRef<ConversationMenuHandle, {
    label: string; items: ConversationMenuItem[]; onChoose: (id: string) => void; className?: string; icon?: ReactNode;
}>(function StudioConversationMenu({ label, items, onChoose, className = '', icon = <Ellipsis size={16} /> }, ref) {
    useUiLanguage();
    const trigger = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    const openAt = (x: number, y: number) => setPosition({ left: Math.max(8, Math.min(x, window.innerWidth - 228)), top: Math.max(8, Math.min(y, window.innerHeight - Math.min(480, items.length * 36 + 12))) });
    useImperativeHandle(ref, () => ({ openAt }));
    useEffect(() => {
        if (!position) return;
        panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
        const outside = (event: PointerEvent) => {
            if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setPosition(null);
        };
        const close = () => setPosition(null);
        window.addEventListener('pointerdown', outside);
        window.addEventListener('resize', close);
        return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('resize', close); };
    }, [position]);
    const close = () => { setPosition(null); trigger.current?.focus({ preventScroll: true }); };
    return <>
        <button ref={trigger} type="button" className={`studio-tree-action ${className}`} title={label} aria-label={label} aria-haspopup="menu" aria-expanded={!!position} data-canvas-menu-open={position ? '' : undefined}
            onClick={() => { if (position) close(); else { const rect = trigger.current!.getBoundingClientRect(); openAt(rect.left, rect.bottom + 6); } }}>{icon}</button>
        {position && createPortal(<div ref={panel} role="menu" aria-label={label} className="studio-project-menu studio-folder-menu studio-conversation-menu" style={position}
            onKeyDown={event => {
                if (event.key === 'Escape' || event.key === 'Tab') { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); } close(); }
                else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                    event.preventDefault();
                    const buttons = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                    buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
                }
            }}>
            {items.map(item => item.separator ? <div role="separator" key={item.id} /> : item.heading ? <div className="studio-conversation-menu-heading" key={item.id}>{tUi(item.label)}</div>
                : <button key={item.id} type="button" className={item.danger ? 'is-danger' : undefined} role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} disabled={item.disabled}
                    onClick={() => { close(); onChoose(item.id); }}>{item.checked === undefined ? item.icon : <span className={`studio-organize-radio${item.checked ? ' is-on' : ''}`} />}{tUi(item.label)}</button>)}
        </div>, document.body)}
    </>;
});
