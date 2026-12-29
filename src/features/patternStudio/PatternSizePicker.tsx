import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { tUi } from '../../i18n/uiLanguage';
import { patternSize, sizeForRatio } from './patternRuntime';
import type { PatternGenerator, PatternState } from './engine';

const ratios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];
export default function PatternSizePicker({ generator, state, disabled, onChange }: {
    generator: PatternGenerator; state: PatternState; disabled: boolean; onChange: (size: { width: number; height: number }) => void;
}) {
    const size = patternSize(generator, state);
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(size);
    const anchor = useRef<HTMLButtonElement>(null), panel = useRef<HTMLFormElement>(null);
    const ratio = ratios.find(value => { const [w, h] = value.split(':').map(Number); return Math.abs(size.width / size.height - w / h) < .002; });
    const close = () => { setOpen(false); anchor.current?.focus(); };
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', outside, true);
        panel.current?.querySelector('button')?.focus();
        return () => document.removeEventListener('pointerdown', outside, true);
    }, [open]);
    useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
    const apply = (next: typeof size) => { onChange(next); close(); };
    return <div className="pt-size-picker" onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); } }}>
        <button ref={anchor} type="button" className="pt-size-trigger" aria-label={tUi('画布比例与尺寸')} aria-expanded={open} disabled={disabled}
            onClick={() => { setDraft(size); setOpen(!open); }}><span>{ratio || tUi('自定义')}</span><span>{size.width} × {size.height}</span><ChevronDown size={13} /></button>
        <FloatingPortalMenu open={open} anchorRef={anchor} isDark placement="auto" minWidth={280} className="studio-content-menu pt-size-menu" unstyled>
            <form ref={panel} role="dialog" aria-label={tUi('画布比例与尺寸')} onSubmit={event => { event.preventDefault(); apply(draft); }}>
                <strong>{tUi('画布比例')}</strong>
                <div className="pt-ratios">{ratios.map(value => <button key={value} type="button" aria-pressed={ratio === value} onClick={() => apply(sizeForRatio(size, value))}>{value}</button>)}<button type="button" onClick={() => apply(generator.meta.designSize)}>{tUi('原始')}</button></div>
                <div className="pt-size-fields">{(['width', 'height'] as const).map((key, index) => <label key={key}>{tUi(index ? '高度' : '宽度')}<input type="number" aria-label={tUi(index ? '画布高度' : '画布宽度')} min={64} max={4096} step={1} required value={draft[key] || ''} onChange={event => setDraft(current => ({ ...current, [key]: Number(event.target.value) }))} /></label>)}</div>
                <p>{tUi('自定义 64–4096 px，按实际尺寸预览与导出。')}</p>
                <button type="submit" className="pt-size-apply">{tUi('应用尺寸')}</button>
            </form>
        </FloatingPortalMenu>
    </div>;
}
