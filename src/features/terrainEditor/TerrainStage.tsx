import { lazy, Suspense, useEffect, useRef, type PointerEvent } from 'react';
import { paintTerrain, terrainPixels, terrainPreview, type TerrainBrush, type TerrainDocument, type TerrainView } from './terrain';

const Viewport = lazy(() => import('./TerrainViewport'));
export default function TerrainStage({ document: doc, view, brush, radius, strength, target, disabled, onChange, onError }: {
    document: TerrainDocument; view: TerrainView | '3d'; brush: TerrainBrush; radius: number; strength: number; target: number; disabled: boolean; onChange: (doc: TerrainDocument) => void; onError: (message: string) => void;
}) {
    const canvas = useRef<HTMLCanvasElement>(null), stroke = useRef<{ doc: TerrainDocument; pointer: number; u: number; v: number } | null>(null), frame = useRef(0);
    const live = useRef({ doc, view, disabled, brush, radius, strength, target, onChange }); live.current = { doc, view, disabled, brush, radius, strength, target, onChange };
    const draw = (value: TerrainDocument) => {
        const c = canvas.current; if (!c || live.current.view === '3d') return;
        const preview = terrainPreview(value), n = preview.settings.resolution; if (c.width !== n) c.width = c.height = n;
        c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(terrainPixels(preview, live.current.view)), n, n), 0, 0);
    };
    useEffect(() => { draw(doc); }, [doc, view]);
    useEffect(() => {
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && stroke.current) { const pointer = stroke.current.pointer; stroke.current = null; if (canvas.current?.hasPointerCapture(pointer)) canvas.current.releasePointerCapture(pointer); draw(live.current.doc); } };
        window.addEventListener('keydown', escape); return () => { cancelAnimationFrame(frame.current); window.removeEventListener('keydown', escape); stroke.current = null; };
    }, []);
    const point = (event: PointerEvent<HTMLCanvasElement>) => { const r = event.currentTarget.getBoundingClientRect(); return { u: Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)), v: Math.max(0, Math.min(1, (event.clientY - r.top) / r.height)) }; };
    const paint = (event: PointerEvent<HTMLCanvasElement>) => {
        const current = stroke.current; if (!current || current.pointer !== event.pointerId) return;
        const p = point(event), count = Math.max(1, Math.ceil(Math.hypot(p.u - current.u, p.v - current.v) / Math.max(.003, radius * .25)));
        for (let i = 1; i <= count; i++) paintTerrain(current.doc, current.u + (p.u - current.u) * i / count, current.v + (p.v - current.v) * i / count, brush, radius, strength, target);
        current.u = p.u; current.v = p.v;
        if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; if (stroke.current) draw(stroke.current.doc); });
    };
    const finish = (event: PointerEvent<HTMLCanvasElement>) => { const current = stroke.current; if (!current || current.pointer !== event.pointerId) return; stroke.current = null; cancelAnimationFrame(frame.current); frame.current = 0; live.current.onChange(current.doc); };
    if (view === '3d') return <Suspense fallback={<p role="status">正在打开 3D 预览…</p>}><Viewport document={doc} onError={onError} /></Suspense>;
    return <canvas ref={canvas} className="te-map" aria-label="地形笔刷画布" tabIndex={0} onPointerDown={event => {
        if (disabled || event.button !== 0 || stroke.current) return; event.preventDefault(); const p = point(event); stroke.current = { doc: { settings: doc.settings, heights: doc.heights.slice() }, pointer: event.pointerId, ...p }; event.currentTarget.setPointerCapture(event.pointerId); paint(event);
    }} onPointerMove={paint} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} />;
}
