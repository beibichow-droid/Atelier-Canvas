import { ArrowUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const SHOW_AFTER_PX = 600;

/** Floating "back to top" button for the nearest `.studio-page` scroll container. */
export function StudioBackToTop() {
    useUiLanguage();
    const anchorRef = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const scroller = anchorRef.current?.closest<HTMLElement>('.studio-page');
        if (!scroller) return;
        let frame = 0;
        const update = () => {
            frame = 0;
            setVisible(scroller.scrollTop > SHOW_AFTER_PX);
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        scroller.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            scroller.removeEventListener('scroll', onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, []);

    const toTop = () => {
        const scroller = anchorRef.current?.closest<HTMLElement>('.studio-page');
        if (!scroller) return;
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        scroller.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    };

    return (
        <div ref={anchorRef} className="studio-back-to-top-anchor">
            <button
                type="button"
                className={`studio-back-to-top${visible ? ' is-visible' : ''}`}
                onClick={toTop}
                tabIndex={visible ? 0 : -1}
                aria-hidden={!visible}
                aria-label={tUi('回到顶部')}
                title={tUi('回到顶部')}
            >
                <ArrowUp size={20} strokeWidth={2} />
            </button>
        </div>
    );
}
