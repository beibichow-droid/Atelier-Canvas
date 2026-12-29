import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Minus, Plus, Type } from 'lucide-react';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { getStudioHarnessSettings, saveStudioHarnessSettings, useStudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { toastError } from '../../utils/toastStore';
import { useStudioContentTheme } from './studioContentTheme';
import './studioHomeFontSize.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHomeFontSize({ showLabel = false, onOpen }: { showLabel?: boolean; onOpen?: () => void }) {
    useUiLanguage();
    const { fontSize } = useStudioHarnessSettings();
    const { isDark } = useStudioContentTheme();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(fontSize);
    const value = useRef(fontSize);
    const frame = useRef(0);
    const anchor = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const preview = useCallback((size: number) => {
        value.current = Math.round(Math.min(24, Math.max(12, size)) * 10) / 10;
        setDraft(value.current);
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => {
            // Preview without re-rendering the transcript or writing storage on every pointer move.
            anchor.current?.closest<HTMLElement>('.studio-page')?.style.setProperty('--local-skill-font-size', `${value.current}px`);
        });
    }, []);
    const commit = useCallback(() => {
        if (value.current === getStudioHarnessSettings().fontSize) return;
        try { saveStudioHarnessSettings({ fontSize: value.current }); }
        catch { preview(getStudioHarnessSettings().fontSize); toastError('字号保存失败，请检查本地存储空间'); }
    }, [preview]);
    useEffect(() => { value.current = fontSize; setDraft(fontSize); }, [fontSize]);
    useEffect(() => () => { cancelAnimationFrame(frame.current); }, []);
    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => {
            if (anchor.current?.contains(event.target as Node) || panel.current?.contains(event.target as Node)) return;
            commit(); setOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { commit(); setOpen(false); anchor.current?.focus(); }
        };
        document.addEventListener('pointerdown', close, true);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', escape); };
    }, [open, commit]);
    const step = (size: number) => { preview(size); commit(); };
    return <>
        <button ref={anchor} type="button" className="studio-home-font-trigger" aria-label={tUi("正文字号")} title={tUi("正文字号")} aria-haspopup="dialog" aria-expanded={open} onClick={() => { commit(); if (!open) onOpen?.(); setOpen(!open); }}><Type size={16} />{showLabel && <span>{tUi("字号")}</span>}</button>
        <FloatingPortalMenu open={open} anchorRef={anchor} isDark={isDark} placement="auto" align={showLabel ? 'left' : 'right'} minWidth={224} unstyled className={`studio-home-font-menu studio-content-menu${isDark ? ' is-dark' : ''}`} dataPortalAttr="data-studio-font-menu">
            <div ref={panel} role="dialog" aria-label={tUi("正文字号设置")}>
                <header><span>{tUi("正文字号")}</span><button type="button" onClick={() => step(14)}>{tUi("重置")}</button></header>
                <div className="studio-home-font-stepper"><button type="button" aria-label={tUi("减小字号")} disabled={draft <= 12} onClick={() => step(draft - 1)}><Minus size={14} /></button><output>{draft}px</output><button type="button" aria-label={tUi("增大字号")} disabled={draft >= 24} onClick={() => step(draft + 1)}><Plus size={14} /></button></div>
                <input type="range" aria-label={tUi("正文字号大小")} min={12} max={24} step={0.1} value={draft} style={{ '--font-progress': `${(draft - 12) / 12 * 100}%` } as CSSProperties} onChange={event => preview(Number(event.target.value))} onPointerUp={commit} onPointerCancel={commit} onKeyUp={commit} onBlur={commit} />
            </div>
        </FloatingPortalMenu>
    </>;
}
