import { useEffect, useRef } from 'react';
import './studioGenerationLoading.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

/** Decoration only: task progress and lifecycle remain owned by the generation runner. */
export function StudioGenerationLoading({ label, progress }: { label: string; progress: number }) {
    useUiLanguage();
    const surface = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const element = surface.current;
        if (!element) return;
        let visible = typeof IntersectionObserver === 'undefined';
        const sync = () => { element.dataset.active = String(visible && !document.hidden); };
        const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            sync();
        });
        observer?.observe(element);
        document.addEventListener('visibilitychange', sync);
        sync();
        return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', sync); };
    }, []);
    return <div ref={surface} className="sg-loading" data-active="false">
        <div className="sg-loading-mark" aria-hidden="true"><i /><i /><i /></div>
        <div className="sg-loading-caption">
            <span role="status">{tUi(label)}</span>
            {progress > 0 && <span className="sg-loading-progress" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(100, progress) / 100})` }} /></span>}
        </div>
    </div>;
}
