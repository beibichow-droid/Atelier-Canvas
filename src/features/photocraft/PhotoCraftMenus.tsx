import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import type { PhotoCraftMenu } from './persistence';

const TOPS = [['File', '文件'], ['Edit', '编辑'], ['Image', '图像'], ['Layer', '图层'], ['Type', '文字'], ['Select', '选择'], ['Filter', '滤镜'], ['View', '视图'], ['Window', '窗口'], ['Help', '帮助']];
const enabled = (item: PhotoCraftMenu): boolean => item.children ? item.children.some(enabled) : item.enabled === true;

function MenuPanel({ items, anchor, nested = false, focus = false, theme, onCommand, onClose }: {
    items: PhotoCraftMenu[]; anchor: HTMLElement; nested?: boolean; focus?: boolean; theme: CSSProperties;
    onCommand: (id: string) => void; onClose: () => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [child, setChild] = useState<{ item: PhotoCraftMenu; anchor: HTMLElement; focus: boolean } | null>(null);
    useLayoutEffect(() => {
        const panel = ref.current;
        if (!panel) return;
        const rect = anchor.getBoundingClientRect();
        panel.style.maxHeight = `${Math.max(120, Math.min(340, window.innerHeight - (nested ? 16 : rect.bottom + 12)))}px`;
        const width = panel.offsetWidth, height = panel.offsetHeight;
        const left = nested ? (rect.right + width + 8 < window.innerWidth ? rect.right + 4 : rect.left - width - 4) : rect.left;
        panel.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
        panel.style.top = `${Math.max(8, Math.min(nested ? rect.top : rect.bottom + 4, window.innerHeight - height - 8))}px`;
        if (focus) panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }, [anchor, nested, focus, items]);
    return createPortal(<>
        <div ref={ref} className="pc-menu-popup" data-photocraft-menu role="menu" style={theme} onWheel={() => setChild(null)} onKeyDown={event => {
            const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)') || [])];
            const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                event.preventDefault(); event.stopPropagation();
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
                buttons[next]?.focus();
            } else if (event.key === 'Escape' || (nested && event.key === 'ArrowLeft')) {
                event.preventDefault(); event.stopPropagation(); onClose(); anchor.focus();
            }
        }}>
            {items.map((item, index) => item.separator ? <div className="pc-menu-separator" role="separator" key={index} /> : <button
                key={`${item.id || item.label}-${index}`} type="button" role={item.checked == null ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked ?? undefined}
                aria-haspopup={item.children ? 'menu' : undefined} aria-expanded={item.children ? child?.item === item : undefined}
                disabled={!enabled(item)} data-command={item.id} onPointerEnter={event => setChild(item.children && enabled(item) ? { item, anchor: event.currentTarget, focus: false } : null)}
                onKeyDown={event => { if (event.key === 'ArrowRight' && item.children) { event.preventDefault(); event.stopPropagation(); setChild({ item, anchor: event.currentTarget, focus: true }); } }}
                onClick={event => { if (item.children) setChild({ item, anchor: event.currentTarget, focus: true }); else if (item.id) onCommand(item.id); }}>
                <span className="pc-menu-check">{item.checked && <Check size={13} />}</span><span className="pc-menu-label">{item.label}</span>
                {item.children ? <ChevronRight size={13} /> : item.shortcut ? <kbd>{item.shortcut.replaceAll('Cmd', 'Ctrl')}</kbd> : null}
            </button>)}
        </div>
        {child?.item.children && <MenuPanel key={child.item.label} items={child.item.children} anchor={child.anchor} nested focus={child.focus} theme={theme} onCommand={onCommand} onClose={() => setChild(null)} />}
    </>, document.body);
}

export function PhotoCraftMenus({ disabled, active, theme, readMenus, onCommand, onError }: {
    disabled: boolean; active: boolean; theme: CSSProperties; readMenus: () => Promise<PhotoCraftMenu[]>;
    onCommand: (id: string) => void; onError: (error: unknown) => void;
}) {
    const [open, setOpen] = useState<{ id: string; anchor: HTMLElement; items: PhotoCraftMenu[]; focus: boolean } | null>(null);
    const sequence = useRef(0);
    const close = () => { sequence.current++; setOpen(null); };
    useEffect(() => { if (!active || disabled) close(); }, [active, disabled]);
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => { if (!(event.target as Element).closest('[data-photocraft-menu]')) close(); };
        document.addEventListener('pointerdown', outside);
        window.addEventListener('blur', close);
        window.addEventListener('resize', close);
        return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
    }, [Boolean(open)]);
    useEffect(() => () => { sequence.current++; }, []);
    const show = async (id: string, anchor: HTMLElement, focus: boolean) => {
        const current = ++sequence.current;
        try {
            const menus = await readMenus();
            const items = menus.find(menu => menu.id === id)?.children || [];
            if (sequence.current === current) setOpen({ id, anchor, items, focus });
        } catch (error) { if (sequence.current === current) { close(); onError(error); } }
    };
    return <nav className="pc-native-menus" role="menubar" aria-label={tUi('图片编辑菜单')} data-photocraft-menu>
        {TOPS.map(([id, label]) => <button key={id} type="button" role="menuitem" disabled={disabled} aria-haspopup="menu" aria-expanded={open?.id === id}
            onPointerEnter={event => { if (open && open.id !== id) void show(id, event.currentTarget, false); }}
            onClick={event => { if (open?.id === id) close(); else void show(id, event.currentTarget, false); }}
            onKeyDown={event => {
                if (event.key === 'ArrowDown') { event.preventDefault(); void show(id, event.currentTarget, true); }
                else if (event.key === 'Escape') close();
                else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault(); const index = TOPS.findIndex(item => item[0] === id);
                    const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + TOPS.length) % TOPS.length;
                    const button = event.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined;
                    button?.focus(); if (open && button) void show(TOPS[next][0], button, true);
                }
            }}>{tUi(label)}</button>)}
        {open && <MenuPanel key={open.id} items={open.items} anchor={open.anchor} focus={open.focus} theme={theme} onClose={close} onCommand={id => { close(); onCommand(id); }} />}
    </nav>;
}
