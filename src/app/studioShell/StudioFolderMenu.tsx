import { ChevronDown, ChevronRight, Ellipsis, FolderInput, Pin, PinOff, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudioProject } from './studioProjectTreeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioFolderMenu({ project, disabled, inbox = false, onAction }: {
    project: StudioProject;
    disabled: boolean;
    inbox?: boolean;
    onAction: (action: 'pin' | 'canvas' | 'fold' | 'release' | 'remove') => void;
}) {
    useUiLanguage();
    const trigger = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    useEffect(() => {
        if (!position) return;
        panel.current?.querySelector('button')?.focus();
        const outside = (event: PointerEvent) => {
            if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setPosition(null);
        };
        const close = () => setPosition(null);
        window.addEventListener('pointerdown', outside);
        window.addEventListener('resize', close);
        return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('resize', close); };
    }, [position]);
    const act = (action: Parameters<typeof onAction>[0]) => {
        setPosition(null);
        trigger.current?.focus({ preventScroll: true });
        onAction(action);
    };
    return <>
        <button ref={trigger} type="button" className="studio-tree-action" title={tUi("项目操作")} aria-label={tUi("项目操作")} aria-haspopup="menu" aria-expanded={!!position} data-project-menu-open={position ? '' : undefined} disabled={disabled}
            onClick={() => {
                if (position) { setPosition(null); return; }
                const rect = trigger.current!.getBoundingClientRect();
                setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 228)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 248)) });
            }}><Ellipsis size={16} /></button>
        {position && createPortal(<div ref={panel} role="menu" aria-label={tUi("项目操作")} className="studio-project-menu studio-folder-menu" style={position}
            onKeyDown={event => {
                if (event.key === 'Escape' || event.key === 'Tab') {
                    setPosition(null);
                    if (event.key === 'Escape') { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }
                } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                    event.preventDefault();
                    const items = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                    const index = items.indexOf(document.activeElement as HTMLButtonElement);
                    items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
                }
            }}>
            <button role="menuitem" onClick={() => act('pin')}>{project.pinned ? <PinOff size={16} /> : <Pin size={16} />}{project.pinned ? tUi("取消置顶") : tUi("置顶")}</button>
            <div role="separator" />
            <button role="menuitem" onClick={() => act('canvas')}><Plus size={16} />{tUi("新建画布")}</button>
            <button role="menuitem" onClick={() => act('fold')}>{project.collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}{project.collapsed ? tUi("展开项目") : tUi("收起项目")}</button>
            {inbox ? null : <>
                <div role="separator" />
                <button role="menuitem" disabled={!project.canvasIds.length} onClick={() => act('release')}><FolderInput size={16} />{tUi("移出全部画布")}</button>
                <button role="menuitem" onClick={() => act('remove')}><X size={16} />{tUi("移除项目")}</button>
            </>}
        </div>, document.body)}
    </>;
}
