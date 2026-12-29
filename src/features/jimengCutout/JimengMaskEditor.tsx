import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Brush, Eraser, ScanFace, MousePointer2, Undo2, Redo2, X, RefreshCw } from 'lucide-react';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { connectedSubject, maskPoint, renderMask, type MaskOperation, type MaskPoint, type MaskStroke } from './maskSelection';

export default function JimengMaskEditor({ sourceUrl, subjectUrl, busy, status, error, recognizeLabel, onRecognize, onGenerate, onClose, isDark }: {
    sourceUrl: string; subjectUrl?: string; busy: boolean; status: string; error: string; recognizeLabel: string;
    onRecognize: () => void; onGenerate: (blob: Blob) => Promise<void>; onClose: () => void; isDark: boolean;
}) {
    const [tool, setTool] = useState<'brush' | 'eraser' | 'subject' | 'quick'>('brush');
    const [size, setSize] = useState(32), [hasSelection, setHasSelection] = useState(false);
    const [history, setHistory] = useState<MaskOperation[]>([]), [redo, setRedo] = useState<MaskOperation[]>([]);
    const [source, setSource] = useState<HTMLImageElement>(), [subject, setSubject] = useState<HTMLImageElement>();
    const [localError, setLocalError] = useState(''), [cursor, setCursor] = useState<MaskPoint>();
    const overlay = useRef<HTMLCanvasElement>(null), frame = useRef<HTMLDivElement>(null), toolbar = useRef<HTMLDivElement>(null);
    const mask = useRef<HTMLCanvasElement>(), alpha = useRef<Uint8ClampedArray>();
    const drawing = useRef<MaskStroke>(), operations = useRef(history);
    const recognitionIntent = useRef<'subject' | 'quick'>('subject');
    const paintFrame = useRef(0), exporting = useRef(false);
    const [decoding, setDecoding] = useState(false);
    const [generateRequested, setGenerateRequested] = useState(false);
    useApplyCanvasLockedUiScale(toolbar, '50% 0%', true);
    const disabled = busy || decoding || !source;
    useEffect(() => () => cancelAnimationFrame(paintFrame.current), []);
    useEffect(() => {
        let active = true;
        setSource(undefined); setLocalError('');
        const image = new Image(); image.onload = () => { if (active) setSource(image); };
        image.onerror = () => { if (active) setLocalError('无法载入原图'); }; image.src = sourceUrl;
        return () => { active = false; };
    }, [sourceUrl]);
    useEffect(() => {
        if (!subjectUrl) return;
        let active = true; setDecoding(true);
        const image = new Image(); image.crossOrigin = 'anonymous';
        image.onload = () => {
            if (!active) return;
            setSubject(image); setDecoding(false);
            if (recognitionIntent.current === 'subject' && !generateRequested) commit({ tool: 'subject' });
        };
        image.onerror = () => { if (active) { setLocalError('无法读取即梦主体蒙版，请重新查询'); setDecoding(false); } };
        image.src = subjectUrl;
        return () => { active = false; };
    }, [subjectUrl]);
    const paint = useCallback((ops: MaskOperation[]) => {
        if (!source || !overlay.current) return;
        const scale = Math.min(1, 1600 / Math.max(source.naturalWidth, source.naturalHeight));
        const width = Math.max(1, Math.round(source.naturalWidth * scale)), height = Math.max(1, Math.round(source.naturalHeight * scale));
        const canvas = mask.current ??= document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        renderMask(ctx, ops, subject);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        let selected = false; for (let i = 3; i < pixels.length; i += 4) { if (pixels[i]) { selected = true; break; } }
        setHasSelection(selected);
        overlay.current.width = width; overlay.current.height = height;
        const preview = overlay.current.getContext('2d')!;
        preview.drawImage(canvas, 0, 0); preview.globalCompositeOperation = 'source-in'; preview.fillStyle = '#a0b9ff'; preview.fillRect(0, 0, width, height); preview.globalCompositeOperation = 'source-over';
    }, [source, subject]);
    useEffect(() => { operations.current = history; paint(history); }, [history, paint]);
    useEffect(() => {
        if (!subject || !source || !mask.current) return;
        const canvas = document.createElement('canvas'); canvas.width = mask.current.width; canvas.height = mask.current.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(subject, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        alpha.current = new Uint8ClampedArray(canvas.width * canvas.height);
        for (let i = 0; i < alpha.current.length; i++) alpha.current[i] = pixels[i * 4 + 3];
        canvas.width = 0; canvas.height = 0;
    }, [subject, source]);
    function commit(operation: MaskOperation) {
        setHistory(previous => [...previous, operation]); setRedo([]); setLocalError('');
    }
    const recognize = (intent: 'subject' | 'quick') => {
        recognitionIntent.current = intent; setTool(intent); setLocalError('');
        if (subject) { if (intent === 'subject') commit({ tool: 'subject' }); return; }
        onRecognize();
    };
    const point = (e: PointerEvent) => maskPoint(e.clientX, e.clientY, frame.current!.getBoundingClientRect());
    const down = (e: PointerEvent<HTMLDivElement>) => {
        e.stopPropagation(); if (disabled || e.button !== 0) return;
        const p = point(e);
        if (tool === 'quick') {
            if (!alpha.current || !mask.current) { recognize('quick'); return; }
            const { width, height } = mask.current, x = Math.min(width - 1, Math.floor(p.x * width)), y = Math.min(height - 1, Math.floor(p.y * height));
            const pixels = connectedSubject(alpha.current, width, height, x, y);
            if (!pixels) { setLocalError('此处没有即梦识别出的主体，可用画笔补选'); return; }
            const erase = mask.current.getContext('2d')!.getImageData(x, y, 1, 1).data[3] >= 128;
            commit({ tool: 'region', pixels, width, height, erase }); return;
        }
        if (tool !== 'brush' && tool !== 'eraser') return;
        e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = { tool, size: size / (frame.current!.offsetWidth || 1), points: [p] };
        paint([...operations.current, drawing.current]);
    };
    const finish = (e: PointerEvent<HTMLDivElement>) => {
        if (!drawing.current) return;
        const stroke = drawing.current; drawing.current = undefined;
        cancelAnimationFrame(paintFrame.current); paintFrame.current = 0;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        commit(stroke);
    };
    const generate = async () => {
        if (!source || disabled || exporting.current || (history.length > 0 && !hasSelection)) return;
        if (!subject) {
            setGenerateRequested(true);
            onRecognize();
            return;
        }
        setGenerateRequested(false);
        exporting.current = true;
        setDecoding(true); setLocalError('');
        const canvas = document.createElement('canvas');
        try {
            canvas.width = source.naturalWidth; canvas.height = source.naturalHeight;
            const ctx = canvas.getContext('2d')!;
            // Selection only limits the official cutout; never export a painted crop of the original.
            if (operations.current.length) {
                renderMask(ctx, operations.current, subject, true);
                ctx.globalCompositeOperation = 'source-in';
            }
            ctx.drawImage(subject, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!blob?.size) throw new Error('蒙版导出失败');
            await onGenerate(blob);
        } catch (e) { setLocalError(e instanceof Error ? e.message : String(e)); }
        finally { canvas.width = 0; canvas.height = 0; exporting.current = false; setDecoding(false); }
    };
    useEffect(() => {
        if (generateRequested && subject && !disabled) void generate();
    }, [generateRequested, subject, disabled]);
    const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
    return <section className={`jm-mask-editor nodrag nopan nowheel${isDark ? '' : ' jm-cutout-light'}`} aria-label="即梦抠图蒙版编辑器" data-jimeng-cutout-panel
        onPointerDown={stop} onMouseDown={stop} onClick={stop} onDoubleClick={stop} onWheel={stop}>
        <div className="jm-mask-frame" ref={frame} onPointerDown={down} onPointerUp={finish} onPointerCancel={finish}
            onPointerLeave={() => setCursor(undefined)} onPointerMove={e => {
                const p = point(e); setCursor(p);
                if (drawing.current) {
                    drawing.current.points.push(p);
                    if (!paintFrame.current) paintFrame.current = requestAnimationFrame(() => {
                        paintFrame.current = 0;
                        if (drawing.current) paint([...operations.current, drawing.current]);
                    });
                }
            }}>
            <img src={sourceUrl} draggable={false} alt="抠图原图" />
            <canvas ref={overlay} className="jm-mask-overlay" aria-label="抠图选区" />
            {cursor && (tool === 'brush' || tool === 'eraser') && <span className="jm-mask-cursor" style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%`, width: size, height: size }} />}
        </div>
        <button className="jm-mask-close" aria-label="关闭即梦抠图" onClick={onClose}><X size={16} /></button>
        <div className="jm-mask-toolbar-host"><div ref={toolbar}>
            <div className="jm-mask-toolbar" role="toolbar" aria-label="抠图工具">
                <button title="画笔：涂选保留区域" aria-label="画笔" aria-pressed={tool === 'brush'} disabled={disabled} onClick={() => setTool('brush')}><Brush size={17} /></button>
                <button title="橡皮擦：移除选区" aria-label="橡皮擦" aria-pressed={tool === 'eraser'} disabled={disabled} onClick={() => setTool('eraser')}><Eraser size={17} /></button>
                <button title={subject ? '自动选择全部主体' : recognizeLabel} aria-label="自动选择主体" aria-pressed={tool === 'subject'} disabled={disabled} onClick={() => recognize('subject')}><ScanFace size={17} /></button>
                <button title="快速选择：点选即梦识别出的相连主体，再点移除；相连物体可用画笔细分" aria-label="快速选择" aria-pressed={tool === 'quick'} disabled={disabled} onClick={() => recognize('quick')}><MousePointer2 size={17} /></button>
                {(tool === 'brush' || tool === 'eraser') && <input aria-label="笔刷大小" type="range" min="2" max="160" value={size} disabled={disabled} onChange={e => setSize(Number(e.target.value))} />}
                <i />
                <button aria-label="撤销" disabled={disabled || !history.length} onClick={() => { setRedo(previous => [...previous, history[history.length - 1]]); setHistory(history.slice(0, -1)); }}><Undo2 size={17} /></button>
                <button aria-label="重做" disabled={disabled || !redo.length} onClick={() => { setHistory([...history, redo[redo.length - 1]]); setRedo(redo.slice(0, -1)); }}><Redo2 size={17} /></button>
                <button className="jm-mask-generate" disabled={disabled || (history.length > 0 && !hasSelection)} title="通过即梦 CLI 抠图，画笔选区用于限定保留范围" onClick={() => void generate()}>{busy || decoding ? <RefreshCw size={16} className="animate-spin" /> : '生成'}</button>
            </div>
            <p className="jm-mask-status" role={localError || error ? 'alert' : 'status'}>{localError || error || status || (tool === 'quick' ? '点选即梦抠图中的相连主体以添加或移除。' : '生成使用即梦官方 CLI 抠图；可涂选保留范围，不选则保留全部主体。')}</p>
            {!subject && recognizeLabel !== '自动识别主体' && <button className="jm-mask-confirm" disabled={disabled} onClick={onRecognize}>{recognizeLabel}</button>}
        </div></div>
    </section>;
}
