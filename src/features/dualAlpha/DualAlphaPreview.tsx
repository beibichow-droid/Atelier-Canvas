import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';

type View = 'result' | 'white' | 'black' | 'mask';
type Camera = { zoom: number; x: number; y: number };
const centered: Camera = { zoom: 1, x: 0, y: 0 };
const tabs = [{ id: 'result', label: '结果', alt: '透明抠图结果' }, { id: 'white', label: '白底原图', alt: '白底原图' }, { id: 'black', label: '黑底原图', alt: '黑底原图' }, { id: 'mask', label: '蒙版', alt: '透明度蒙版' }] as const;

export function zoomDualAlphaPreview(camera: Camera, anchor: { x: number; y: number }, factor: number, fit: number): Camera {
    const zoom = Math.max(Math.min(.1, 1 / fit), Math.min(Math.max(16, 1 / fit), camera.zoom * factor));
    const ratio = zoom / camera.zoom;
    return { zoom, x: anchor.x - (anchor.x - camera.x) * ratio, y: anchor.y - (anchor.y - camera.y) * ratio };
}

export default function DualAlphaPreview({ src, width = 0, height = 0, view, onView, processing, backdrop, onBackdrop }: {
    src?: string; width?: number; height?: number; view: View; onView: (view: View) => void; processing: boolean; backdrop: string; onBackdrop: (value: string) => void;
}) {
    const stage = useRef<HTMLDivElement>(null);
    const drag = useRef<{ id: number; x: number; y: number } | null>(null);
    const [camera, setCamera] = useState(centered);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const fit = width && height && size.width && size.height ? Math.min(size.width / width, size.height / height) : 1;
    const scale = fit * camera.zoom;
    const stopDrag = () => {
        const pointer = drag.current?.id;
        drag.current = null;
        stage.current?.classList.remove('is-dragging');
        if (pointer !== undefined && stage.current?.hasPointerCapture(pointer)) stage.current.releasePointerCapture(pointer);
    };
    const reset = (actual = false) => { stopDrag(); setCamera({ zoom: actual ? 1 / fit : 1, x: 0, y: 0 }); };
    useLayoutEffect(() => { stopDrag(); setCamera(centered); }, [src, view]);
    useLayoutEffect(() => {
        const element = stage.current!;
        const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
        setSize({ width: element.clientWidth, height: element.clientHeight });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        const element = stage.current!;
        const wheel = (event: WheelEvent) => {
            if (!src || processing) return;
            event.preventDefault(); event.stopPropagation();
            if (drag.current) return;
            const rect = element.getBoundingClientRect();
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
            setCamera(current => zoomDualAlphaPreview(current, { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }, Math.exp(-Math.max(-300, Math.min(300, delta)) * .002), fit));
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, [src, processing, fit]);
    const endPointer = (event: PointerEvent<HTMLDivElement>) => { if (drag.current?.id === event.pointerId) stopDrag(); };

    return <main className="da-preview">
        <div className="da-preview-head"><div className="da-segment" role="group" aria-label={tUi('预览内容')}>{tabs.map(item => <button key={item.id} aria-pressed={view === item.id} onClick={() => onView(item.id)}>{tUi(item.label)}</button>)}</div><div className="da-view-actions"><output aria-label={tUi('预览缩放比例')}>{src ? `${Math.round(scale * 100)}%` : '—'}</output><button className="da-button" disabled={!src} onClick={() => reset(true)}>100%</button><button className="da-button" disabled={!src} onClick={() => reset()}>{tUi('适应窗口')}</button></div></div>
        <div ref={stage} className={`da-stage${src ? ' has-image' : ''}`} data-backdrop={backdrop} tabIndex={src ? 0 : -1} aria-label={tUi('图片预览，滚轮缩放，左键拖动')} onBlur={stopDrag}
            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); stopDrag(); } if (event.key === '0') { event.preventDefault(); reset(); } }}
            onPointerDown={event => {
                if (!src || processing || event.button !== 0 || drag.current) return;
                event.preventDefault(); event.stopPropagation();
                event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
                event.currentTarget.classList.add('is-dragging');
            }} onPointerMove={event => {
                const previous = drag.current;
                if (!previous || previous.id !== event.pointerId) return;
                if (!(event.buttons & 1)) { stopDrag(); return; }
                const dx = event.clientX - previous.x, dy = event.clientY - previous.y;
                drag.current = { id: previous.id, x: event.clientX, y: event.clientY };
                setCamera(current => ({ ...current, x: current.x + dx, y: current.y + dy }));
            }} onPointerUp={endPointer} onPointerCancel={endPointer} onLostPointerCapture={endPointer}>
            {src ? <img className="da-image" src={src} alt={tUi(tabs.find(item => item.id === view)!.alt)} draggable={false} style={{ width, height, visibility: size.width && size.height ? 'visible' : 'hidden', transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px) scale(${scale})` }} /> : <div className="da-empty"><ImagePlus size={34} /><h2>{tUi('恢复素材的透明边缘')}</h2><p>{tUi('添加同一素材的黑白双底图，保留烟雾、辉光与半透明细节。')}</p><small>{tUi('两图只改变背景，主体颜色与位置需要一致。')}</small></div>}
            {processing && <div className="da-busy" role="status"><Loader2 className="da-spin" size={19} />{tUi('正在恢复透明度…')}</div>}
        </div>
        <div className="da-preview-foot"><span title={tUi('仅调整预览，不改变导出尺寸')}>{tUi('滚轮缩放 · 左键拖动')}</span><div className="da-segment" role="group" aria-label={tUi('预览底色')}>{[{ id: 'checker', label: '棋盘格' }, { id: 'black', label: '黑' }, { id: 'white', label: '白' }, { id: 'gray', label: '灰' }].map(item => <button key={item.id} aria-pressed={backdrop === item.id} onClick={() => onBackdrop(item.id)}>{tUi(item.label)}</button>)}</div></div>
    </main>;
}
