import { useEffect, useState } from 'react';
import { usePromotionMotion } from './PromotionMotion';
import './promotionTypewriter.css';

type Phrase = { lang: string; lines: readonly string[] };
type Frame = { index: number; count: number; phase: 'typing' | 'hold' | 'fade' | 'gap' };

export function PromotionTypewriter({ phrases }: { phrases: readonly Phrase[] }) {
    const { active, reduced } = usePromotionMotion();
    const [frame, setFrame] = useState<Frame>({ index: 0, count: 0, phase: 'typing' });

    useEffect(() => {
        if (!active) return;
        const phrase = phrases[frame.index];
        const characters = Array.from(phrase.lines.join('\n'));
        const previous = characters[frame.count - 1];
        const delay = frame.phase === 'hold' ? 4200
            : frame.phase === 'fade' ? 280
                : frame.phase === 'gap' ? 380
                    : frame.count === 0 ? 240
                        : previous === '\n' ? 420
                            : /[，。、,.!?]/.test(previous ?? '') ? 240
                                : phrase.lang === 'en' ? 48 : 85;
        const timer = window.setTimeout(() => {
            if (frame.phase === 'typing') {
                const count = frame.count + 1;
                setFrame({ ...frame, count, phase: count >= characters.length ? 'hold' : 'typing' });
            } else if (frame.phase === 'hold') {
                setFrame({ ...frame, phase: 'fade' });
            } else if (frame.phase === 'fade') {
                setFrame({ index: (frame.index + 1) % phrases.length, count: 0, phase: 'gap' });
            } else {
                setFrame({ ...frame, phase: 'typing' });
            }
        }, delay);
        return () => window.clearTimeout(timer);
    }, [active, frame, phrases]);

    const phrase = phrases[reduced ? 0 : frame.index];
    let remaining = reduced ? Infinity : frame.count;
    return <span className="api-promo-typewriter" data-phase={reduced ? 'hold' : frame.phase} data-running={active}>
        <span className="api-promo-readable">{phrases[0].lines.join('')}</span>
        <span className="api-promo-copy" lang={phrase.lang} aria-hidden="true">
            {phrase.lines.map((line, index) => {
                const characters = Array.from(line);
                const typing = active && frame.phase === 'typing' && remaining >= 0 && remaining <= characters.length;
                const text = characters.slice(0, Math.max(0, remaining)).join('');
                remaining -= characters.length + 1;
                return <span className={`api-promo-line${typing ? ' is-typing' : ''}`} key={index}><span>{text}</span></span>;
            })}
        </span>
    </span>;
}
