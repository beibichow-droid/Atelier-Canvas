import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import type { CustomStyleTag } from '../../hooks/useScriptWriter';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ScriptStylePicker({ value, onChange, styles, disabled, label, isDark = true }: {
    value: string; onChange: (id: string) => void; styles: CustomStyleTag[]; disabled?: boolean; label: string; isDark?: boolean;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [placement, setPlacement] = useState<'above' | 'below'>('below');
    const [listHeight, setListHeight] = useState(300);
    const anchor = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (event: MouseEvent) => { if (!anchor.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); anchor.current?.focus(); } };
        document.addEventListener('mousedown', close); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
    }, [open]);
    const options = [{ id: 'auto', label: '跟随全局设定', prompt: '沿用当前项目的整体视觉风格', category: 'default' }, ...styles]
        .filter(item => `${item.label} ${item.prompt}`.toLowerCase().includes(query.toLowerCase()));
    return <><button ref={anchor} className="sw-select-trigger" disabled={disabled} aria-label={label} aria-expanded={open}
        onClick={() => {
            const rect = anchor.current!.getBoundingClientRect();
            const below = window.innerHeight - rect.bottom - 12;
            const above = rect.top - 12;
            const next = below < 370 && above > below ? 'above' : 'below';
            setPlacement(next); setListHeight(Math.min(300, Math.max(80, (next === 'above' ? above : below) - 70)));
            setQuery(''); setOpen(!open);
        }}><span>{styles.find(item => item.id === value)?.label || tUi("跟随全局设定")}</span><ChevronDown size={14} /></button>
        <FloatingPortalMenu open={open && !disabled} anchorRef={anchor} isDark={isDark} placement={placement} minWidth={300} className={`sw-style-menu${isDark ? '' : ' is-light'}`} unstyled>
            <div ref={menu}><label className="sw-search"><Search size={14} /><input aria-label={tUi("搜索风格")} autoFocus placeholder={tUi("搜索视觉风格…")} value={query} onChange={e => setQuery(e.target.value)} /></label>
                <div className="sw-style-options" style={{ maxHeight: listHeight }}>{options.map(item => <button key={item.id} aria-label={tUi(item.label)} aria-pressed={item.id === value} onClick={() => { onChange(item.id); setOpen(false); anchor.current?.focus(); }}>
                    <span><strong>{tUi(item.label)}</strong><small>{item.category === 'cinematic' ? tUi("影视写实") : item.category === 'stylized' ? tUi("艺术风格") : item.category === 'default' ? tUi("项目默认") : tUi("自定义")} · {item.prompt}</small></span>{item.id === value && <Check size={14} />}
                </button>)}{!options.length && <p>{tUi("没有匹配的风格")}</p>}</div>
            </div>
        </FloatingPortalMenu>
    </>;
}
