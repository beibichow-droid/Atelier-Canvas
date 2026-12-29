import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { Hand, Maximize, Minus, MousePointer2, Plus } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import type { PsdUiAssets, PsdUiSprites } from './psdUi';
import { hitTest, isShown, kindOf, type PsdUiIndex, type PsdUiKind } from './psdUiModel';

export type StageView = 'design' | 'rebuild';
export type StageLayers = Record<PsdUiKind, boolean> & { hidden: boolean };
type StageTool = 'select' | 'pan';
type Camera = { x: number; y: number; scale: number | null };
type Props = {
    canvas: [number, number]; index: PsdUiIndex; assets: Pick<PsdUiAssets, 'preview' | 'sprite'> | null; sprites: PsdUiSprites | null;
    view: StageView; layers: StageLayers; selected: string | null; hovered: string | null;
    stageOffset?: [number, number];
    compareOverlay?: { baseSrc: string; opacity: number; clipBox?: [number, number, number, number] } | null;
    onSelect: (id: string | null) => void; onHover: (id: string | null) => void;
};

const MIN_ZOOM = 0.1, MAX_ZOOM = 8;
const pct = (v: number, total: number) => `${(v / total) * 100}%`;
const isEditableTarget = (target: EventTarget | null) =>
    target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable);

/** 设计稿舞台：支持 PS 风格滚轮光标缩放、空格/中键平移、九宫格辅助线预览与切图还原。 */
export default function PsdUiStage({ canvas, index, assets, sprites, view, layers, selected, hovered, stageOffset = [0, 0], compareOverlay, onSelect, onHover }: Props) {
    const [W, H] = canvas;
    const viewport = useRef<HTMLDivElement>(null);
    const boardRef = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState(1);
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: null });
    const [tool, setTool] = useState<StageTool>('select');
    const [spacePressed, setSpacePressed] = useState(false);
    const [panning, setPanning] = useState(false);

    const fitRef = useRef(fit);
    fitRef.current = fit;
    const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
    const suppressClickRef = useRef(false);

    const scale = camera.scale ?? fit;
    const isPanMode = tool === 'pan' || spacePressed;

    useLayoutEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const measure = () => setFit(Math.max(MIN_ZOOM, Math.min((el.clientWidth - 64) / W, (el.clientHeight - 64) / H, 1)));
        measure();
        const ro = new ResizeObserver(measure); ro.observe(el);
        return () => ro.disconnect();
    }, [W, H]);

    useEffect(() => {
        setCamera({ x: 0, y: 0, scale: null });
    }, [W, H, stageOffset[0], stageOffset[1]]);

    const zoomBy = useCallback((factor: number, originX = 0, originY = 0) => {
        setCamera(prev => {
            const curScale = prev.scale ?? fitRef.current;
            const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, curScale * factor));
            const ratio = nextScale / curScale;
            return {
                x: originX - (originX - prev.x) * ratio,
                y: originY - (originY - prev.y) * ratio,
                scale: nextScale,
            };
        });
    }, []);

    const resetFit = useCallback(() => setCamera({ x: 0, y: 0, scale: null }), []);
    const resetActual = useCallback(() => setCamera({ x: 0, y: 0, scale: 1 }), []);

    // 鼠标滚轮直接围绕光标平滑缩放
    useEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const wheel = (e: WheelEvent) => {
            if ((e.target as HTMLElement | null)?.closest('button,input,select')) return;
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            const delta = Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1)));
            zoomBy(
                Math.exp(-delta * 0.0022),
                e.clientX - rect.left - rect.width / 2,
                e.clientY - rect.top - rect.height / 2,
            );
        };
        el.addEventListener('wheel', wheel, { passive: false });
        return () => el.removeEventListener('wheel', wheel);
    }, [zoomBy]);

    // PS 常用交互快捷键
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (isEditableTarget(e.target)) return;
            if (e.code === 'Space') {
                e.preventDefault();
                if (!e.repeat) setSpacePressed(true);
                return;
            }
            const key = e.key.toLowerCase();
            if (e.ctrlKey || e.metaKey) {
                if (key === '0') { e.preventDefault(); resetFit(); return; }
                if (key === '1') { e.preventDefault(); resetActual(); return; }
                if (key === '=' || key === '+') { e.preventDefault(); zoomBy(1.25); return; }
                if (key === '-') { e.preventDefault(); zoomBy(1 / 1.25); return; }
                return;
            }
            if (e.altKey) return;
            if (key === 'v') { setTool('select'); return; }
            if (key === 'h') { setTool('pan'); return; }
            if (key === '0') { e.preventDefault(); resetFit(); return; }
            if (key === '1') { e.preventDefault(); resetActual(); return; }
            if (key === '=' || key === '+') { e.preventDefault(); zoomBy(1.25); return; }
            if (key === '-') { e.preventDefault(); zoomBy(1 / 1.25); return; }
            if (key === 'escape') { onSelect(null); }
        };
        const onKeyUp = (e: KeyboardEvent) => {
            if (e.code === 'Space') setSpacePressed(false);
        };
        const onBlur = () => setSpacePressed(false);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', onBlur);
        };
    }, [onSelect, resetActual, resetFit, zoomBy]);

    const onViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement | null)?.closest('.pu-zoom, .pu-stage-tools')) return;
        const shouldPan = e.button === 1 || (e.button === 0 && isPanMode);
        if (!shouldPan) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            originX: camera.x,
            originY: camera.y,
            moved: false,
        };
        setPanning(true);
        onHover(null);
    };

    const onViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
        setCamera(prev => ({ ...prev, x: drag.originX + dx, y: drag.originY + dy }));
    };

    const endPan = (e: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        if (drag.moved) suppressClickRef.current = true;
        dragRef.current = null;
        setPanning(false);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }
    };

    const pointAt = (e: React.MouseEvent<HTMLDivElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H] as const;
    };
    const visibleLeaf = (id: string) => layers.hidden || isShown(index, id);
    const boxes = [...index.items.values()].filter(item => item.box && !item.children.length && layers[kindOf(item.node)] && visibleLeaf(item.id));
    const focus = [selected, hovered].map(id => (id ? index.items.get(id) : undefined));

    // 为选中节点计算九宫格辅助线（左/上/右/下 百分比）
    const selectedNsLines = (() => {
        const item = focus[0];
        if (!item?.box) return null;
        const bw = item.box[2] - item.box[0];
        const bh = item.box[3] - item.box[1];
        if (bw <= 0 || bh <= 0) return null;
        const n = item.node;
        const sp = n.file ? sprites?.[n.file] : undefined;
        if (Array.isArray(n.nineSlice) && n.nineSlice.length >= 4) {
            return {
                l: (n.nineSlice[0] / bw) * 100,
                t: (n.nineSlice[1] / bh) * 100,
                r: (n.nineSlice[2] / bw) * 100,
                b: (n.nineSlice[3] / bh) * 100,
            };
        }
        if (sp?.border?.length === 4) {
            // Unity border 顺序：[left, bottom, right, top]
            return {
                l: (sp.border[0] / bw) * 100,
                b: (sp.border[1] / bh) * 100,
                r: (sp.border[2] / bw) * 100,
                t: (sp.border[3] / bh) * 100,
            };
        }
        if (n.nineSlice === 'auto' && n.nineSliceHint?.length === 4) {
            return {
                l: (n.nineSliceHint[0] / bw) * 100,
                t: (n.nineSliceHint[1] / bh) * 100,
                r: (n.nineSliceHint[2] / bw) * 100,
                b: (n.nineSliceHint[3] / bh) * 100,
            };
        }
        return null;
    })();

    return <div
        className={'pu-viewport' + (isPanMode ? ' is-pan' : '') + (panning ? ' is-panning' : '')}
        ref={viewport}
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onAuxClick={e => { if (e.button === 1) e.preventDefault(); }}
        onContextMenu={e => e.preventDefault()}
    >
        <div
            ref={boardRef}
            className={'pu-board' + (view === 'rebuild' ? ' is-rebuild' : '')}
            style={{
                width: W * scale,
                height: H * scale,
                transform: `translate3d(calc(-50% + ${camera.x}px), calc(-50% + ${camera.y}px), 0)`,
            }}
            onMouseMove={e => { if (!isPanMode && !panning) onHover(hitTest(index, ...pointAt(e), layers.hidden)); }}
            onMouseLeave={() => onHover(null)}
            onClick={e => {
                if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                if (isPanMode || panning) return;
                onSelect(hitTest(index, ...pointAt(e), layers.hidden));
            }}
        >
            {view === 'design' && assets && (
                compareOverlay && compareOverlay.opacity < 0.999 ? (
                    compareOverlay.clipBox ? (() => {
                        const [l, t, r, b] = compareOverlay.clipBox;
                        const clipPath = `inset(${(t / H) * 100}% ${((W - r) / W) * 100}% ${((H - b) / H) * 100}% ${(l / W) * 100}%)`;
                        return <>
                            <img className='pu-art' src={assets.preview} alt='' draggable={false} />
                            <img className='pu-art' src={compareOverlay.baseSrc} alt='' draggable={false} style={{ clipPath }} />
                            <img className='pu-art' src={assets.preview} alt='' draggable={false} style={{ clipPath, opacity: compareOverlay.opacity }} />
                        </>;
                    })() : <>
                        <img className='pu-art' src={compareOverlay.baseSrc} alt='' draggable={false} />
                        <img className='pu-art' src={assets.preview} alt='' draggable={false} style={{ opacity: compareOverlay.opacity }} />
                    </>
                ) : <img className='pu-art' src={assets.preview} alt='' draggable={false} />
            )}
            {view === 'rebuild' && assets && sprites && (
                <Rebuild index={index} assets={assets} sprites={sprites} W={W} H={H} scale={scale} offset={stageOffset} hidden={layers.hidden} />
            )}
            <div className='pu-boxes'>
                {boxes.map(item => {
                    const [l, t, r, b] = item.box!;
                    return <i key={item.id} className={'k-' + kindOf(item.node) + (isShown(index, item.id) ? '' : ' is-hidden') + (item.node.nineSlice ? ' is-9s' : '')}
                        style={{ left: pct(l, W), top: pct(t, H), width: pct(r - l, W), height: pct(b - t, H) }} />;
                })}
                {focus.map((item, i) => item?.box && (
                    <b key={i} className={(i ? 'is-hover' : 'is-selected') + ' k-' + kindOf(item.node)}
                        style={{ left: pct(item.box[0], W), top: pct(item.box[1], H), width: pct(item.box[2] - item.box[0], W), height: pct(item.box[3] - item.box[1], H) }}>
                        {i === 0 && (
                            <>
                                <span>
                                    {item.node.name}
                                    <small>{Math.round(item.box[2] - item.box[0])} × {Math.round(item.box[3] - item.box[1])}</small>
                                    {item.node.nineSlice && <em className='pu-box-9s'>9宫</em>}
                                </span>
                                {selectedNsLines && (
                                    <div className='pu-stage-9s'>
                                        {selectedNsLines.l > 0 && <i className='v' style={{ left: `${Math.min(48, selectedNsLines.l)}%` }} />}
                                        {selectedNsLines.r > 0 && <i className='v' style={{ right: `${Math.min(48, selectedNsLines.r)}%` }} />}
                                        {selectedNsLines.t > 0 && <i className='h' style={{ top: `${Math.min(48, selectedNsLines.t)}%` }} />}
                                        {selectedNsLines.b > 0 && <i className='h' style={{ bottom: `${Math.min(48, selectedNsLines.b)}%` }} />}
                                    </div>
                                )}
                            </>
                        )}
                    </b>
                ))}
            </div>
        </div>
        <div className='pu-stage-tools' role='toolbar' aria-label={tUi('画布工具')}>
            <button type='button' className='ed-icon' aria-pressed={!isPanMode} title={tUi('选择图层 (V)')} onClick={() => setTool('select')}>
                <MousePointer2 size={14} />
            </button>
            <button type='button' className='ed-icon' aria-pressed={isPanMode} title={tUi('抓手平移 (H / 按住空格或中键拖动 · 双击适应窗口)')}
                onClick={() => setTool('pan')} onDoubleClick={resetFit}>
                <Hand size={14} />
            </button>
            <span className='pu-stage-hint'>{tUi('滚轮缩放 · 空格拖动画布')}</span>
        </div>
        <div className='pu-zoom'>
            <button type='button' className='ed-icon' aria-label={tUi('缩小')} title={tUi('缩小 (-)')} onClick={() => zoomBy(1 / 1.25)}><Minus size={14} /></button>
            <button type='button' className='pu-zoom-value' onClick={resetActual} title={tUi('实际像素 100% (1 / Ctrl+1)')}>{Math.round(scale * 100)}%</button>
            <button type='button' className='ed-icon' aria-label={tUi('放大')} title={tUi('放大 (+)')} onClick={() => zoomBy(1.25)}><Plus size={14} /></button>
            <button type='button' className='ed-icon' aria-label={tUi('适应窗口')} title={tUi('适应窗口 (0 / Ctrl+0)')} onClick={resetFit}><Maximize size={14} /></button>
        </div>
    </div>;
}

/** TMP 富文本预览：只解析 <color=#RRGGBBAA>…</color> 与 <noparse>，其余原样显示。 */
function renderRichText(content: string) {
    if (!content.includes('<color=')) return content;
    const out: ReactNode[] = [];
    const re = /<color=(#[0-9A-Fa-f]{6,8})>([\s\S]*?)<\/color>/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    const plain = (x: string) => x.replace(/<\/?noparse>/g, '');
    while ((m = re.exec(content))) {
        if (m.index > last) out.push(plain(content.slice(last, m.index)));
        out.push(<span key={k++} style={{ color: m[1], position: 'static' }}>{plain(m[2])}</span>);
        last = m.index + m[0].length;
    }
    if (last < content.length) out.push(plain(content.slice(last)));
    return out;
}

/** 用真实切图（含九宫格 border-image 与纯色 Image）+ TMP 文字样式重新拼出界面，检查 Unity 还原后的效果。 */
function Rebuild({ index, assets, sprites, W, H, scale, offset, hidden }: {
    index: PsdUiIndex;
    assets: Pick<PsdUiAssets, 'sprite'>;
    sprites: PsdUiSprites;
    W: number;
    H: number;
    scale: number;
    offset: [number, number];
    hidden: boolean;
}) {
    const [ox, oy] = offset;
    return <div className='pu-rebuild'>{index.order.map(id => {
        const item = index.items.get(id)!, node = item.node;
        if (item.children.length || (!hidden && !isShown(index, id))) return null;
        if (node.type === 'image' && node.exportMode === 'solid' && node.solidColor && item.box) {
            const [l, t, r, b] = item.box;
            return <div key={id} className='pu-rebuild-solid' style={{
                left: pct(l, W), top: pct(t, H), width: pct(r - l, W), height: pct(b - t, H),
                backgroundColor: node.solidColor,
            }} />;
        }
        if (node.type === 'image' && node.exportMode === 'slot' && item.box) {
            const [l, t, r, b] = item.box;
            return <div key={id} className='pu-rebuild-slot' title={node.slotReason || '动态内容占位'} style={{
                left: pct(l, W), top: pct(t, H), width: pct(r - l, W), height: pct(b - t, H),
            }} />;
        }
        const rawBounds = node.type === 'image' && node.file ? sprites[node.file]?.bounds : null;
        const box = rawBounds ? [rawBounds[0] - ox, rawBounds[1] - oy, rawBounds[2] - ox, rawBounds[3] - oy] : item.box;
        if (!box) return null;
        const style: CSSProperties = { left: pct(box[0], W), top: pct(box[1], H), width: pct(box[2] - box[0], W), height: pct(box[3] - box[1], H) };
        if (node.type === 'image') {
            const sprite = node.file ? sprites[node.file] : undefined;
            if (!sprite) return null;
            // 九宫格压缩后的切图用 border-image 精准还原四角不拉伸的效果！
            if (sprite.border?.length === 4) {
                const [bl, bb, br, bt] = sprite.border; // Unity border: 左 下 右 上
                return <div key={id} className='pu-rebuild-9s' style={{
                    ...style,
                    boxSizing: 'border-box',
                    borderStyle: 'solid',
                    borderColor: 'transparent',
                    borderImageSource: `url("${assets.sprite(sprite.file)}")`,
                    borderImageSlice: `${bt} ${br} ${bb} ${bl} fill`,
                    borderImageWidth: `${bt * scale}px ${br * scale}px ${bb * scale}px ${bl * scale}px`,
                    borderImageRepeat: 'stretch',
                }} />;
            }
            if (sprite.mirror) {
                // 对称半图：原图 + 镜像副本拼回整张（Unity 中为两个 Image，副本 localScale 取 -1）
                const src = assets.sprite(sprite.file);
                const horizontal = sprite.mirror.axis === 'h';
                const [fw, fh] = sprite.mirror.fullSize;
                // 奇数尺寸时中线像素两半共用，半张占比略大于 50%
                const part = horizontal ? (fw + sprite.mirror.overlap) / 2 / fw : (fh + sprite.mirror.overlap) / 2 / fh;
                const half: CSSProperties = horizontal
                    ? { position: 'absolute', top: 0, height: '100%', width: `${part * 100}%` }
                    : { position: 'absolute', left: 0, width: '100%', height: `${part * 100}%` };
                return <div key={id} style={{ ...style, position: 'absolute' }}>
                    <img src={src} alt='' draggable={false} style={{ ...half, left: 0, top: 0 }} />
                    <img src={src} alt='' draggable={false} style={{ ...half, ...(horizontal ? { left: `${(1 - part) * 100}%` } : { top: `${(1 - part) * 100}%` }), transform: horizontal ? 'scaleX(-1)' : 'scaleY(-1)' }} />
                </div>;
            }
            return <img key={id} src={assets.sprite(sprite.file)} style={style} alt='' draggable={false} />;
        }
        if (node.type !== 'text' || !node.text) return null;
        const t = node.text, stroke = t.outline?.size ? t.outline.size * scale : 0;
        return <span key={id} style={{ ...style, fontSize: (t.size || 24) * scale, color: t.color || '#fff', textAlign: (t.align as CSSProperties['textAlign']) || 'left',
            justifyContent: t.align === 'center' ? 'center' : t.align === 'right' ? 'flex-end' : 'flex-start',
            WebkitTextStroke: stroke ? `${stroke * 2}px ${t.outline!.color || '#000'}` : undefined }}>{renderRichText(t.content)}</span>;
    })}</div>;
}
