import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import './promotionMotion.css';

const MotionContext = createContext({ active: false, reduced: false });

export const usePromotionMotion = () => useContext(MotionContext);

export function PromotionSurface({ className, label, children }: { className: string; label: string; children: ReactNode }) {
    const root = useRef<HTMLElement>(null);
    const [motion, setMotion] = useState({ active: false, reduced: false });
    const [ambient, setAmbient] = useState(false);

    useEffect(() => {
        const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
        let visible = false;
        const sync = () => {
            const active = visible && !document.hidden && !preference.matches;
            setMotion(previous => previous.active === active && previous.reduced === preference.matches
                ? previous : { active, reduced: preference.matches });
        };
        const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
        observer.observe(root.current!);
        document.addEventListener('visibilitychange', sync);
        preference.addEventListener('change', sync);
        sync();
        return () => {
            observer.disconnect();
            document.removeEventListener('visibilitychange', sync);
            preference.removeEventListener('change', sync);
        };
    }, []);

    useEffect(() => {
        if (!motion.active) { setAmbient(false); return; }
        // One sleeping timer between finite CSS sequences; no frame loop during the quiet interval.
        const pulse = () => {
            setAmbient(true);
            timer = window.setTimeout(() => {
                setAmbient(false);
                timer = window.setTimeout(pulse, 18000);
            }, 6000);
        };
        let timer = window.setTimeout(pulse, 10000);
        return () => window.clearTimeout(timer);
    }, [motion.active]);

    return <MotionContext.Provider value={motion}>
        <section ref={root} className={`${className} api-promo-surface`} aria-label={label} data-motion={motion.active} data-ambient={motion.active && ambient}>
            {children}
        </section>
    </MotionContext.Provider>;
}

/** Entry rolls settle on the value; quiet refreshes roll to an identical copy, never a different price. */
export function PromotionNumber({ value }: { value: string }) {
    return <span className="api-promo-number">
        <span className="api-promo-readable">{value}</span>
        <span className="api-promo-number-columns" aria-hidden="true">
            {Array.from(value).map((digit, index) => digit === '.' ? <span key={index}>.</span> :
                <span className="api-promo-digit" key={index} style={{ '--digit-end': -(10 + Number(digit)), '--digit-delay': `${180 + index * 65}ms` } as CSSProperties}>
                    <span className="api-promo-digit-track">
                        {Array.from({ length: 11 + Number(digit) }, (_, step) => <span key={step}>{step % 10}</span>)}
                        <span>{digit}</span>
                    </span>
                </span>)}
        </span>
    </span>;
}
