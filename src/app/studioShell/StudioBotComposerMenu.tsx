import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Clock3, MessagesSquare, Paperclip, Plus } from 'lucide-react';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { useStudioContentTheme } from './studioContentTheme';

export function StudioBotComposerMenu({ disabled, onFile, onReference, onSchedule }: { disabled: boolean; onFile: () => void; onReference: () => void; onSchedule: () => void }) {
    const [open, setOpen] = useState(false), anchor = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), { isDark } = useStudioContentTheme();
    const keyboardOpen = useRef(false);
    useLayoutEffect(() => { if (open && keyboardOpen.current) { menu.current?.querySelector('button')?.focus(); keyboardOpen.current = false; } }, [open]);
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false); anchor.current?.focus(); } };
        document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape); };
    }, [open]);
    useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
    const choose = (action: () => void) => { setOpen(false); action(); };
    return <><button ref={anchor} type="button" className="studio-bot-icon-button studio-icon-btn studio-bot-add" aria-label="添加" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={event => { keyboardOpen.current = event.detail === 0; setOpen(!open); }} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); keyboardOpen.current = true; setOpen(true); if (open) menu.current?.querySelector('button')?.focus(); } }}><Plus size={18} /></button>
        <FloatingPortalMenu open={open} anchorRef={anchor} isDark={isDark} placement="above" align="right" className="studio-content-menu studio-bot-composer-menu"><div ref={menu} role="menu" aria-label="添加到 Bot 对话" onKeyDown={event => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); const buttons = Array.from(menu.current?.querySelectorAll('button') || []), index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
        }}><button type="button" role="menuitem" onClick={() => choose(onFile)}><Paperclip size={15} />添加文件</button><button type="button" role="menuitem" onClick={() => choose(onReference)}><MessagesSquare size={15} />引用对话</button><button type="button" role="menuitem" onClick={() => choose(onSchedule)}><Clock3 size={15} />定时任务</button></div></FloatingPortalMenu>
    </>;
}
