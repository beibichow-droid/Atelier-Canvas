import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Eraser, Paintbrush, Trash2, Undo2, X } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';

const SKETCH_SIZE = 512;

const SWATCHES = [
    { id: 'ink', label: '墨黑', color: '#1b1d24' },
    { id: 'coral', label: '珊瑚红', color: '#e85d56' },
    { id: 'teal', label: '青碧', color: '#209c96' },
    { id: 'sage', label: '苔绿', color: '#5ea368' },
    { id: 'ochre', label: '赭黄', color: '#e39f3b' },
    { id: 'berry', label: '莓紫', color: '#9b4dca' },
] as const;

const PEN_SIZES = [
    { id: 'thin', label: '细', size: 4 },
    { id: 'medium', label: '中', size: 9 },
    { id: 'bold', label: '粗', size: 16 },
] as const;

export function SpriteHopSketchModal({
    open,
    onClose,
    onConfirm,
}: {
    open: boolean;
    onClose: () => void;
    onConfirm: (file: File) => void;
}) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const drawingRef = useRef(false);
    const lastPointRef = useRef<{ x: number; y: number } | null>(null);
    const historyRef = useRef<ImageData[]>([]);

    const [color, setColor] = useState<string>(SWATCHES[0].color);
    const [penSize, setPenSize] = useState<number>(PEN_SIZES[1].size);
    const [erasing, setErasing] = useState(false);
    const [canUndo, setCanUndo] = useState(false);
    const [hasInk, setHasInk] = useState(false);

    const resetCanvas = () => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { willReadFrequently: true });
        if (!canvas || !ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, SKETCH_SIZE, SKETCH_SIZE);
        historyRef.current = [ctx.getImageData(0, 0, SKETCH_SIZE, SKETCH_SIZE)];
        setCanUndo(false);
        setHasInk(false);
    };

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open) {
            if (!dialog.open) dialog.showModal();
            if (!historyRef.current.length) {
                resetCanvas();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [open]);

    const canvasCoords = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * SKETCH_SIZE,
            y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * SKETCH_SIZE,
        };
    };

    const drawSegment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = erasing ? penSize * 2 : penSize;
        ctx.strokeStyle = erasing ? '#ffffff' : color;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.restore();
    };

    const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drawingRef.current = true;
        const pt = canvasCoords(event);
        lastPointRef.current = pt;
        drawSegment(pt, { x: pt.x + 0.01, y: pt.y + 0.01 });
        setHasInk(true);
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!drawingRef.current || !lastPointRef.current) return;
        const pt = canvasCoords(event);
        drawSegment(lastPointRef.current, pt);
        lastPointRef.current = pt;
    };

    const finishStroke = () => {
        if (!drawingRef.current) return;
        drawingRef.current = false;
        lastPointRef.current = null;
        const ctx = canvasRef.current?.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        const snap = ctx.getImageData(0, 0, SKETCH_SIZE, SKETCH_SIZE);
        historyRef.current = [...historyRef.current.slice(-29), snap];
        setCanUndo(historyRef.current.length > 1);
    };

    const undo = () => {
        const ctx = canvasRef.current?.getContext('2d', { willReadFrequently: true });
        if (!ctx || historyRef.current.length <= 1) return;
        historyRef.current.pop();
        const prev = historyRef.current[historyRef.current.length - 1];
        ctx.putImageData(prev, 0, 0);
        setCanUndo(historyRef.current.length > 1);
        setHasInk(historyRef.current.length > 1);
    };

    const confirmSketch = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.toBlob(blob => {
            if (!blob) return;
            const file = new File([blob], `涂鸦角色-${Date.now()}.png`, { type: 'image/png' });
            onConfirm(file);
            onClose();
        }, 'image/png');
    };

    return (
        <dialog
            ref={dialogRef}
            className="ed-picker sh-sketch-dialog"
            onCancel={event => {
                event.preventDefault();
                onClose();
            }}
            onClick={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <header>
                <div>
                    <strong>{tUi('手绘角色涂鸦')}</strong>
                    <p className="ed-hint" style={{ margin: '3px 0 0' }}>{tUi('512 × 512 涂鸦板 · 画个简笔轮廓就能生成可试玩精灵')}</p>
                </div>
                <button type="button" className="ed-icon" aria-label={tUi('关闭涂鸦板')} onClick={onClose}>
                    <X size={18} />
                </button>
            </header>

            <div className="sh-sketch-toolbar">
                <div className="sh-sketch-swatches" role="group" aria-label={tUi('画笔颜色')}>
                    {SWATCHES.map(swatch => (
                        <button
                            key={swatch.id}
                            type="button"
                            className={`sh-swatch${!erasing && color === swatch.color ? ' is-active' : ''}`}
                            aria-label={tUi(swatch.label)}
                            aria-pressed={!erasing && color === swatch.color}
                            style={{ background: swatch.color }}
                            onClick={() => {
                                setErasing(false);
                                setColor(swatch.color);
                            }}
                        />
                    ))}
                </div>

                <div className="ed-segment" role="group" aria-label={tUi('笔刷粗细')}>
                    {PEN_SIZES.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            aria-pressed={penSize === item.size}
                            onClick={() => setPenSize(item.size)}
                        >
                            {tUi(item.label)}
                        </button>
                    ))}
                </div>

                <div className="sh-sketch-tools">
                    <button
                        type="button"
                        aria-pressed={!erasing}
                        onClick={() => setErasing(false)}
                    >
                        <Paintbrush size={13} />
                        {tUi('画笔')}
                    </button>
                    <button
                        type="button"
                        aria-pressed={erasing}
                        onClick={() => setErasing(true)}
                    >
                        <Eraser size={13} />
                        {tUi('橡皮')}
                    </button>
                    <button type="button" disabled={!canUndo} onClick={undo}>
                        <Undo2 size={13} />
                        {tUi('撤销')}
                    </button>
                    <button type="button" onClick={resetCanvas}>
                        <Trash2 size={13} />
                        {tUi('清空')}
                    </button>
                </div>
            </div>

            <div className="sh-sketch-canvas-wrap">
                <canvas
                    ref={canvasRef}
                    width={SKETCH_SIZE}
                    height={SKETCH_SIZE}
                    className="sh-sketch-canvas"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={finishStroke}
                    onPointerCancel={finishStroke}
                />
            </div>

            <footer className="sh-sketch-footer">
                <button type="button" onClick={onClose}>{tUi('取消')}</button>
                <button type="button" className="ed-primary sh-sketch-confirm" disabled={!hasInk} onClick={confirmSketch}>
                    <Check size={14} />
                    {tUi('使用此涂鸦作为角色')}
                </button>
            </footer>
        </dialog>
    );
}
