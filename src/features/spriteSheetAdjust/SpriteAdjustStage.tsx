import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';

export type SpritePreviewFrame = { url: string; width: number; height: number };
export default function SpriteAdjustStage({ frames, active, selected, animation, onion, picking, precise, disabled, onPick, onShift }: {
    frames: SpritePreviewFrame[]; active: number; selected: number[]; animation: boolean; onion: boolean; picking: boolean; precise: string; disabled: boolean;
    onPick: (x: number, y: number) => void; onShift: (x: number, y: number) => void;
}) {
    const ref = useRef<HTMLDivElement>(null), picture = useRef<HTMLDivElement>(null), drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
    const [bounds, setBounds] = useState({ width: 600, height: 450 }), [position, setPosition] = useState({ x: 0, y: 0 }), [zoom, setZoom] = useState(1);
    const frame = frames[active], width = animation ? Math.max(1, ...frames.map(f => f.width)) : frame?.width || 1, height = animation ? Math.max(1, ...frames.map(f => f.height)) : frame?.height || 1, fitted = Math.min(8, (bounds.width - 48) / width, (bounds.height - 56) / height), fit = fitted >= 1 ? Math.floor(fitted) : Math.max(.01, fitted), at = selected.indexOf(active);
    const previous = selected.length > 1 && at >= 0 ? frames[selected[(at + selected.length - 1) % selected.length]] : undefined;
    const next = selected.length > 1 && at >= 0 ? frames[selected[(at + 1) % selected.length]] : undefined;
    useEffect(() => { if (!ref.current) return; const observer = new ResizeObserver(entries => { const rect = entries[0]?.contentRect; if (rect) setBounds({ width: rect.width, height: rect.height }); }); observer.observe(ref.current); return () => observer.disconnect(); }, []);
    useEffect(() => { setZoom(1); setPosition({ x: 0, y: 0 }); }, [width, height]);
    const scale = (value: number, x = 0, y = 0) => { const z = Math.max(.125, Math.min(32, value)), ratio = z / zoom; setZoom(z); setPosition(p => ({ x: x - (x - p.x) * ratio, y: y - (y - p.y) * ratio })); };
    const end = (event: PointerEvent<HTMLDivElement>) => { if (drag.current?.id === event.pointerId) drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); };
    return <div ref={ref} className={`ssa-stage ${picking ? 'is-picking' : ''}`} tabIndex={0} role="group" aria-label={tUi('序列帧编辑预览')} onWheel={event => { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); scale(zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2); }}
        onKeyDown={event => { if (disabled || event.target !== event.currentTarget) return; const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]; if (delta) { event.preventDefault(); onShift(delta[0], delta[1]); } }}
        onPointerDown={event => { if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return; event.currentTarget.focus(); if (picking && !disabled && picture.current) { const rect = picture.current.getBoundingClientRect(), x = Math.floor((event.clientX - rect.left) / rect.width * width), y = Math.floor((event.clientY - rect.top) / rect.height * height); if (x >= 0 && y >= 0 && x < width && y < height) onPick(x, y); return; } drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: position.x, top: position.y }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={event => { const start = drag.current; if (start?.id === event.pointerId) setPosition({ x: start.left + event.clientX - start.x, y: start.top + event.clientY - start.y }); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={() => { drag.current = null; }}>
        {frame && <div className="ssa-stage-center"><div ref={picture} className="ssa-picture" style={{ width: width * fit, height: height * fit, transform: `translate(${position.x}px, ${position.y}px) scale(${zoom})` }}>
            {onion && previous && <img className="ssa-onion ssa-previous" src={previous.url} alt="" draggable={false} style={{ width: `${previous.width / width * 100}%`, height: `${previous.height / height * 100}%` }} />}
            {onion && next && <img className="ssa-onion ssa-next" src={next.url} alt="" draggable={false} style={{ width: `${next.width / width * 100}%`, height: `${next.height / height * 100}%` }} />}
            <img src={precise || frame.url} alt={tUi(`第 ${active + 1} 帧`)} draggable={false} style={{ width: `${frame.width / width * 100}%`, height: `${frame.height / height * 100}%`, left: animation ? `${Math.floor((width - frame.width) / 2) / width * 100}%` : 0, top: animation ? `${Math.floor((height - frame.height) / 2) / height * 100}%` : 0 }} />
        </div></div>}
        <div className="ssa-zoom" onPointerDown={event => event.stopPropagation()}><button aria-label={tUi('缩小预览')} onClick={() => scale(zoom / 1.25)}><Minus size={14} /></button><span>{Math.round(fit * zoom * 100)}%</span><button aria-label={tUi('放大预览')} onClick={() => scale(zoom * 1.25)}><Plus size={14} /></button><button aria-label={tUi('适应预览')} onClick={() => { setZoom(1); setPosition({ x: 0, y: 0 }); }}><Maximize2 size={14} /></button></div>
        <span className="ssa-stage-caption">{picking ? tUi('点击像素，同步到勾选帧') : tUi('拖动平移 · 滚轮缩放 · 方向键移动勾选帧')}</span>
    </div>;
}
