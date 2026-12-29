import { useEffect, useRef, type CSSProperties } from 'react';
import type { InspirationCase } from './inspirationLibrary';
import { inspirationImageUrl } from './inspirationMedia';
import { PoseImage } from './PoseImage';

export function PosePreview({ item, index, onSelect }: { item: InspirationCase; index: number; onSelect: (index: number) => void }) {
    const views = item.poseViews || [];
    const view = views[index];
    const strip = useRef<HTMLDivElement>(null);
    const selection = useRef({ index, onSelect });
    const wheelTarget = useRef<number | null>(null);
    selection.current = { index, onSelect };
    useEffect(() => {
        const row = strip.current;
        if (!row) return;
        const buttons = [...row.querySelectorAll('button')];
        const initial = buttons[selection.current.index];
        if (initial) row.scrollLeft = initial.offsetLeft + initial.offsetWidth / 2 - row.clientWidth / 2;
        const selectCentered = () => {
            const center = row.scrollLeft + row.clientWidth / 2;
            const nearest = buttons.reduce((best, button, i) => Math.abs(button.offsetLeft + button.offsetWidth / 2 - center)
                < Math.abs(buttons[best].offsetLeft + buttons[best].offsetWidth / 2 - center) ? i : best, 0);
            if (buttons.length && nearest !== selection.current.index) {
                selection.current.index = nearest;
                selection.current.onSelect(nearest);
            }
        };
        const resetTarget = () => { wheelTarget.current = null; };
        const scroll = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey || row.scrollWidth <= row.clientWidth) return;
            const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
            if (!delta) return;
            event.preventDefault(); event.stopPropagation();
            const pixels = delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? row.clientWidth : 1);
            wheelTarget.current = Math.max(0, Math.min(row.scrollWidth - row.clientWidth, (wheelTarget.current ?? row.scrollLeft) + pixels * .5));
            row.scrollTo({ left: wheelTarget.current, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        };
        row.addEventListener('wheel', scroll, { passive: false });
        row.addEventListener('scroll', selectCentered, { passive: true });
        row.addEventListener('scrollend', resetTarget);
        row.addEventListener('pointerdown', resetTarget);
        return () => {
            row.removeEventListener('wheel', scroll);
            row.removeEventListener('scroll', selectCentered);
            row.removeEventListener('scrollend', resetTarget);
            row.removeEventListener('pointerdown', resetTarget);
        };
    }, [views.length]);
    if (!view) return null;
    return <div className="inspiration-pose-preview">
        <PoseImage view={view} title={item.title} />
        <div className="inspiration-pose-controls"><div ref={strip} className="inspiration-pose-views" aria-label="姿势视角" title="滚动切换视角，大图随居中的卡片同步显示">
            {views.map((entry, value) => <button key={entry.id} type="button" aria-pressed={value === index} style={{ '--pose-lift': `${Math.min(2, Math.abs(value - index)) * 4}px` } as CSSProperties} onClick={event => {
                const row = strip.current;
                if (!row) return;
                wheelTarget.current = null;
                if (row.scrollWidth <= row.clientWidth) {
                    selection.current.index = value;
                    selection.current.onSelect(value);
                    return;
                }
                row.scrollTo({ left: event.currentTarget.offsetLeft + event.currentTarget.offsetWidth / 2 - row.clientWidth / 2,
                    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
            }}>
                <img src={inspirationImageUrl(entry.thumbnail)} alt="" loading="lazy" referrerPolicy="no-referrer" /><span>{entry.angle}</span>
            </button>)}
        </div></div>
    </div>;
}
