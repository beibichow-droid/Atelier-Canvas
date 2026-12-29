import { useRef, type PointerEvent } from 'react';
import { pivotSpinePart, putSpineKey, spineKeyAt, spineLocalPoint, spineWorlds, type SpineProject, type SpinePose, type SpineClip } from './spineLab';

export default function SpineStage({ project, clipId, time, animate, selected, bones, zoom, disabled, onSelect, onStart, onChange, onFinish }: {
    project: SpineProject; clipId: string; time: number; animate: boolean; selected: string; bones: boolean; zoom: number; disabled: boolean;
    onSelect: (id: string) => void; onStart: () => void; onChange: (project: SpineProject) => void; onFinish: (cancelled: boolean) => void;
}) {
    const svg = useRef<SVGSVGElement>(null);
    const drag = useRef<{ id: string; pointer: number; pivot: boolean; start: { x: number; y: number }; project: SpineProject; worlds: Map<string, SpinePose>; clip?: SpineClip; time: number } | null>(null);
    const clip = animate ? project.clips.find(c => c.id === clipId) : undefined, worlds = spineWorlds(project.parts, clip, time);
    const point = (event: PointerEvent) => {
        const node = svg.current!, matrix = node.getScreenCTM()!;
        return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    };
    const start = (event: PointerEvent, id: string, pivot = false) => {
        if (disabled || event.button !== 0) return;
        event.stopPropagation(); event.preventDefault(); onSelect(id);
        if (pivot && animate) return;
        onStart(); svg.current?.setPointerCapture(event.pointerId);
        drag.current = { id, pointer: event.pointerId, pivot, start: point(event), project, worlds, clip, time };
    };
    const move = (event: PointerEvent) => {
        const d = drag.current; if (!d || d.pointer !== event.pointerId) return;
        const part = d.project.parts.find(p => p.id === d.id)!, w = d.worlds.get(d.id)!, pos = point(event);
        if (d.pivot) {
            const local = spineLocalPoint(pos, w), startPoint = spineLocalPoint(d.start, w);
            onChange(pivotSpinePart(d.project, d.id, part.pivotX + local.x - startPoint.x, part.pivotY + local.y - startPoint.y)); return;
        }
        const parent = part.parent ? d.worlds.get(part.parent) : undefined;
        const a = spineLocalPoint(d.start, parent), b = spineLocalPoint(pos, parent), dx = b.x - a.x, dy = b.y - a.y;
        if (d.clip) {
            const key = spineKeyAt(d.clip.tracks[part.id], d.time);
            onChange(putSpineKey(d.project, d.clip.id, part.id, { ...key, x: key.x + dx, y: key.y + dy }));
        } else onChange({ ...d.project, parts: d.project.parts.map(p => p.id === d.id ? { ...p, x: p.x + dx, y: p.y + dy } : p) });
    };
    const finish = (event: PointerEvent, cancelled: boolean) => {
        if (drag.current?.pointer !== event.pointerId) return;
        drag.current = null; if (svg.current?.hasPointerCapture(event.pointerId)) svg.current.releasePointerCapture(event.pointerId); onFinish(cancelled);
    };
    const width = project.width / zoom, height = project.height / zoom, marginX = (project.width - width) / 2, marginY = (project.height - height) / 2;
    return <div className="sl-stage" onDragOver={event => event.preventDefault()}>
        <svg ref={svg} aria-label="骨骼动画编辑画布" viewBox={`${marginX} ${marginY} ${width} ${height}`} onPointerMove={move} onPointerUp={e => finish(e, false)} onPointerCancel={e => finish(e, true)}>
            <defs><pattern id="atelier-spine-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="currentColor" strokeWidth=".5" opacity=".12" /></pattern></defs>
            <rect x={marginX} y={marginY} width={width} height={height} fill="url(#atelier-spine-grid)" />
            <rect width={project.width} height={project.height} fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="1" />
            {[...project.parts].sort((a, b) => a.order - b.order).filter(p => p.visible).map(p => {
                const w = worlds.get(p.id)!, chosen = p.id === selected;
                return <g key={p.id} data-spine-part={p.id} transform={`translate(${w.x} ${w.y}) rotate(${w.angle}) scale(${w.scale})`} onPointerDown={event => start(event, p.id)} style={{ cursor: disabled ? 'default' : 'move' }}>
                    <image href={p.media.thumbnailUrl || undefined} x={-p.pivotX} y={-p.pivotY} width={p.media.width} height={p.media.height} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} />
                    {bones && chosen && <rect x={-p.pivotX} y={-p.pivotY} width={p.media.width} height={p.media.height} fill="none" stroke="var(--studio-text-1, #e5e5eb)" strokeWidth={1 / w.scale} strokeDasharray="4 3" pointerEvents="none" />}
                </g>;
            })}
            {bones && project.parts.map(p => {
                const w = worlds.get(p.id)!, parent = p.parent ? worlds.get(p.parent) : undefined, chosen = p.id === selected;
                return <g key={p.id} className="sl-bone" pointerEvents="none">
                    {parent && <line x1={parent.x} y1={parent.y} x2={w.x} y2={w.y} stroke="#a0cfbd" strokeWidth="1.5" opacity=".6" />}
                    <circle data-spine-joint={p.id} cx={w.x} cy={w.y} r={chosen ? 6 : 3.5} fill={chosen ? '#e7cd91' : '#91b8ac'} stroke="#20272a" strokeWidth="1.5" pointerEvents={animate ? 'none' : 'all'} style={{ cursor: 'crosshair' }} onPointerDown={event => start(event, p.id, true)} />
                </g>;
            })}
        </svg>
    </div>;
}
