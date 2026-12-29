/** 角色拆件 · 分层透视视图：图层按从后到前沿深度错开，拖动旋转视角，Shift/中键拖动平移，滚轮缩放。 */
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Maximize2 } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { REMAINDER, type PartGroup } from './characterParts';
import type { PartImage } from './characterPartsRuntime';

const DEFAULT_VIEW = { yaw: 38, pitch: -8, zoom: 0.8, panX: 0, panY: 0 };
type Drag = { pointer: number; rotate: boolean; x: number; y: number; yaw: number; pitch: number; panX: number; panY: number };

function LayerCanvas({ image }: { image: PartImage }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
        const c = ref.current!;
        c.width = image.canvas.width; c.height = image.canvas.height;
        const ctx = c.getContext('2d')!;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(image.canvas, 0, 0);
    }, [image]);
    return <canvas ref={ref} aria-hidden="true" />;
}

export function CharacterPartsExplode({ width, height, images, groups, selected, onSelect }: {
    width: number; height: number; images: PartImage[]; groups: PartGroup[]; selected: string; onSelect: (id: string) => void;
}) {
    const box = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null), moved = useRef(false);
    const [view, setView] = useState(DEFAULT_VIEW), [depth, setDepth] = useState(40), [fit, setFit] = useState(1);
    useLayoutEffect(() => {
        const element = box.current;
        if (!element) return;
        const measure = () => setFit(Math.min(Math.max(1, element.clientWidth - 40) / width, Math.max(1, element.clientHeight - 80) / height));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        const wheel = (event: WheelEvent) => {
            event.preventDefault(); event.stopPropagation();
            const factor = event.deltaY < 0 ? 1.08 : 0.92;
            setView(v => ({ ...v, zoom: Math.max(0.2, Math.min(4, v.zoom * factor)) }));
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => { observer.disconnect(); element.removeEventListener('wheel', wheel); };
    }, [width, height]);

    const layers = images.filter(im => im.cut.id !== REMAINDER && groups.find(g => g.id === im.cut.id)?.visible);
    const mid = (layers.length - 1) / 2, s = fit * view.zoom;
    function down(event: ReactPointerEvent<HTMLDivElement>) {
        if (!event.isPrimary || (event.button !== 0 && event.button !== 1)) return;
        moved.current = false;
        drag.current = { pointer: event.pointerId, rotate: event.button === 0 && !event.shiftKey, x: event.clientX, y: event.clientY, ...view };
    }
    function move(event: ReactPointerEvent<HTMLDivElement>) {
        const d = drag.current;
        if (!d || d.pointer !== event.pointerId) return;
        const dx = event.clientX - d.x, dy = event.clientY - d.y;
        if (!moved.current && Math.hypot(dx, dy) < 3) return;
        if (!moved.current) { moved.current = true; event.currentTarget.setPointerCapture(event.pointerId); }
        setView(v => d.rotate
            ? { ...v, yaw: Math.max(-80, Math.min(80, d.yaw + dx * 0.28)), pitch: Math.max(-55, Math.min(55, d.pitch - dy * 0.22)) }
            : { ...v, panX: d.panX + dx, panY: d.panY + dy });
    }
    function up(event: ReactPointerEvent<HTMLDivElement>) { if (drag.current?.pointer === event.pointerId) drag.current = null; }

    return <div className={'cp-explode' + (drag.current && moved.current ? ' is-dragging' : '')} ref={box}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="cp-explode-scene" style={{ width, height,
            transform: `translate(-50%, -50%) translate(${view.panX}px, ${view.panY}px) scale3d(${s}, ${s}, ${s}) rotateX(${view.pitch}deg) rotateY(${view.yaw}deg)` }}>
            <div className="cp-explode-plate" />
            {layers.map((im, i) => {
                const g = groups.find(item => item.id === im.cut.id)!;
                return <button key={im.cut.id} type="button" className={'cp-explode-layer' + (selected === im.cut.id ? ' is-selected' : '')} title={g.name}
                    style={{ left: im.bounds.x, top: im.bounds.y, width: im.bounds.width, height: im.bounds.height, transform: `translateZ(${(i - mid) * depth}px)` }}
                    onClick={() => { if (!moved.current) onSelect(im.cut.id); }}><LayerCanvas image={im} /></button>;
            })}
        </div>
        <div className="cp-explode-dock" onPointerDown={e => e.stopPropagation()}>
            <label><span>{tUi('深度间距')}</span><input type="range" min={0} max={120} step={1} value={depth} onChange={e => setDepth(Number(e.target.value))} /><span>{depth}px</span></label>
            <button type="button" className="ed-icon" onClick={() => setView(DEFAULT_VIEW)} title={tUi('恢复默认视角')}><Maximize2 size={13} />{tUi('重置视角')}</button>
        </div>
        <small className="cp-explode-hint">{tUi('拖动旋转 · Shift 拖动平移 · 滚轮缩放 · 点图层选中')}</small>
    </div>;
}
