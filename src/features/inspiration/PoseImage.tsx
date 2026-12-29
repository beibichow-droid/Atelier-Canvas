import { useEffect, useState } from 'react';
import type { InspirationCase } from './inspirationLibrary';
import { inspirationImageUrl } from './inspirationMedia';

type View = NonNullable<InspirationCase['poseViews']>[number];
type Frame = View & { ready: boolean; failed: boolean };

export function PoseImage({ view, title }: { view: View; title: string }) {
    const [frames, setFrames] = useState<Frame[]>(() => [{ ...view, ready: false, failed: false }]);
    const [active, setActive] = useState(view.id);
    useEffect(() => {
        setFrames(previous => previous.some(frame => frame.id === view.id) ? previous : [...previous, { ...view, ready: false, failed: false }]);
    }, [view]);
    useEffect(() => {
        if (!frames.some(frame => frame.id === view.id && frame.ready) || active === view.id) return;
        // Give even cached images a painted transparent frame before starting the fade.
        let next = requestAnimationFrame(() => { next = requestAnimationFrame(() => setActive(view.id)); });
        return () => cancelAnimationFrame(next);
    }, [frames, view.id, active]);
    const current = frames.find(frame => frame.id === view.id);
    return <>
        <div className="inspiration-pose-image">
            {frames.map(frame => <img key={frame.id} className={frame.id === active ? 'is-active' : ''}
                src={inspirationImageUrl(frame.failed ? frame.thumbnail : frame.image)}
                alt={frame.id === active ? `${title} · ${frame.angle}` : ''} aria-hidden={frame.id !== active}
                referrerPolicy="no-referrer"
                onLoad={() => setFrames(previous => previous.map(entry => entry.id === frame.id ? { ...entry, ready: true } : entry))}
                onError={() => setFrames(previous => previous.map(entry => entry.id === frame.id && !entry.failed ? { ...entry, failed: true, ready: false } : entry))} />)}
        </div>
        {current?.failed && current.ready && <small role="status">原图暂时无法预览，正在显示缩略图。</small>}
    </>;
}
