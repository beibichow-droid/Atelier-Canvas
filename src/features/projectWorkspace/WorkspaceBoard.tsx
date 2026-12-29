import { FolderOpen, Layers, LayoutGrid, Maximize, Minus, Plus, Send, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { BOARD_TITLE, boardBounds, DOCUMENT_RATIO, fitBoardView, layoutWorkspaceBoard, type BoardFrame } from './workspaceBoardLayout';
import { FileKindIcon, WorkspaceTypeTag } from './WorkspaceFileTile';
import { useWorkspaceMediaUrl } from './useWorkspaceMediaUrl';
import { mediaRatio, reportMediaSize, useMediaRatioVersion } from './workspaceMediaRatios';
import { groupFilesByFolder, type WorkspaceFile } from './workspaceFiles';

type Group = ReturnType<typeof groupFilesByFolder>[number];
export type BoardOffsets = Record<string, { dx: number; dy: number }>;

function BoardCard({ file, rootPath, revision, selected, onSelect, onOpen }: { file: WorkspaceFile; rootPath: string | null; revision: number; selected: boolean; onSelect: (id: string) => void; onOpen?: (id: string, anchor: HTMLElement) => void }) {
    const thumb = useWorkspaceMediaUrl(file.kind === 'image' || (file.source === 'canvas' && file.kind === 'video') ? file : undefined, rootPath, 'thumb', revision);
    return (
        <button type="button" className={`pw-board__card${selected ? ' is-selected' : ''}`} data-file-kind={file.kind} data-pw-file-id={file.id} aria-label={file.name}
            onPointerDown={event => event.stopPropagation()} onClick={() => onSelect(file.id)}
            onDoubleClick={onOpen && file.kind !== 'document' ? event => onOpen(file.id, event.currentTarget) : undefined}>
            {thumb.url ? <img src={thumb.url} alt="" draggable={false} onLoad={event => reportMediaSize(file.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                : file.kind === 'document' ? <span className="pw-board__excerpt">{file.excerpt || file.name}</span>
                    : <span className="pw-file__glyph"><FileKindIcon kind={file.kind} size={22} /></span>}
            {file.kind === 'document' ? <span className="pw-board__name"><WorkspaceTypeTag tag={file.tag} /><span>{file.name}</span></span> : null}
        </button>
    );
}

/**
 * 画布模式：把全部分组铺在一块可平移缩放的画板上，点卡片在右侧对话旁打开预览。
 * 右上角「发送到画布」打开目标画布选择器。
 */
export function WorkspaceBoard({ files, groups, offsets, onMoveFrame, onArrange, onFrameMenu, rootPath, revision, selectedId, onSelect, onOpen, onSendToCanvas }: {
    files: readonly WorkspaceFile[]; rootPath: string | null; revision: number; selectedId: string | null; onSelect: (id: string) => void;
    /** 资产组（没传时按文件夹分组）。 */
    groups?: readonly Group[];
    /** 各组框被拖动后的偏移（按工作台项目保存）。 */
    offsets?: BoardOffsets;
    onMoveFrame?: (key: string, dx: number, dy: number) => void;
    /** 自动整理：清掉手动偏移。 */
    onArrange?: () => void;
    /** 组框标题或画板空白处右键；frame 为空表示空白处。 */
    onFrameMenu?: (frame: BoardFrame | null, frames: readonly BoardFrame[], point: { x: number; y: number }) => void;
    /** 双击素材：打开灯箱。 */
    onOpen?: (id: string, anchor: HTMLElement) => void;
    /** 发送当前画板里的素材。 */
    onSendToCanvas?: (frames: readonly BoardFrame[]) => void;
}) {
    useUiLanguage();
    const host = useRef<HTMLDivElement>(null);
    const ratioVersion = useMediaRatioVersion();
    // 缩略图加载出真实尺寸后重排，素材按原比例显示。
    const [dragging, setDragging] = useState<{ key: string; dx: number; dy: number } | null>(null);
    const laid = useMemo(() => layoutWorkspaceBoard([...(groups ?? groupFilesByFolder(files))], file => (file.kind === 'document' ? DOCUMENT_RATIO : mediaRatio(file.id))),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [files, groups, ratioVersion]);
    // 默认书架排布 + 用户拖过的偏移；拖动中的组用实时偏移。
    const frames = useMemo(() => laid.map(frame => {
        const offset = dragging?.key === frame.key ? dragging : offsets?.[frame.key];
        return offset ? { ...frame, x: frame.x + offset.dx, y: frame.y + offset.dy } : frame;
    }), [laid, offsets, dragging]);
    const frameDrag = useRef<{ key: string; x: number; y: number; dx: number; dy: number } | null>(null);
    const bounds = useMemo(() => boardBounds(frames), [frames]);
    const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
    const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
    const fitted = useRef(false);

    const fit = useCallback(() => {
        const el = host.current;
        if (el) setView(fitBoardView(bounds, { width: el.clientWidth, height: el.clientHeight }));
    }, [bounds]);
    // 首次有内容时自动适配一次，之后保留用户的平移缩放。
    useLayoutEffect(() => { if (!fitted.current && bounds.width) { fitted.current = true; fit(); } }, [bounds.width, fit]);

    // 滚轮缩放以指针为中心；React 的 onWheel 是被动监听，不能 preventDefault，所以手动挂。
    useEffect(() => {
        const el = host.current;
        if (!el) return;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            const px = event.clientX - rect.left, py = event.clientY - rect.top;
            setView(current => {
                const zoom = Math.min(2, Math.max(0.15, current.zoom * Math.exp(-event.deltaY * 0.0015)));
                const ratio = zoom / current.zoom;
                return { zoom, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
            });
        };
        el.addEventListener('wheel', wheel, { passive: false });
        return () => el.removeEventListener('wheel', wheel);
    }, []);

    const zoomBy = (factor: number) => {
        const el = host.current;
        if (!el) return;
        const cx = el.clientWidth / 2, cy = el.clientHeight / 2;
        setView(current => {
            const zoom = Math.min(2, Math.max(0.15, current.zoom * factor));
            const ratio = zoom / current.zoom;
            return { zoom, x: cx - (cx - current.x) * ratio, y: cy - (cy - current.y) * ratio };
        });
    };

    return (
        <section className="pw-board" aria-label={tUi('画布总览')}
            onContextMenu={event => {
                // 画板里不弹浏览器菜单：素材卡交给外层文件菜单，组框和空白处弹组菜单。
                event.preventDefault();
                if ((event.target as Element).closest('[data-pw-file-id], .pw-board__controls, .pw-board__send')) return;
                const key = (event.target as Element).closest('[data-pw-frame-key]')?.getAttribute('data-pw-frame-key');
                event.stopPropagation();
                onFrameMenu?.(frames.find(frame => frame.key === key) ?? null, frames, { x: event.clientX, y: event.clientY });
            }}>
            <div ref={host} className="pw-board__viewport"
                onPointerDown={event => {
                    if (event.button !== 0 && event.button !== 1) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
                }}
                onPointerMove={event => {
                    const start = drag.current;
                    if (start) setView(current => ({ ...current, x: start.vx + event.clientX - start.x, y: start.vy + event.clientY - start.y }));
                }}
                onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
                {!frames.length ? <p className="pw-empty">{tUi('还没有项目文件')}</p> : (
                    <div className="pw-board__world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
                        {frames.map(frame => (
                            <div key={frame.key} className={`pw-board__frame${dragging?.key === frame.key ? ' is-dragging' : ''}`} data-frame-source={frame.source} data-pw-frame-key={frame.key}
                                style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}>
                                <div className="pw-board__frame-title" style={{ height: BOARD_TITLE }} aria-label={tUi('拖动移动分组')}
                                    onPointerDown={onMoveFrame ? event => {
                                        if (event.button !== 0) return;
                                        event.stopPropagation();
                                        event.preventDefault();
                                        event.currentTarget.setPointerCapture(event.pointerId);
                                        const base = offsets?.[frame.key] ?? { dx: 0, dy: 0 };
                                        frameDrag.current = { key: frame.key, x: event.clientX, y: event.clientY, dx: base.dx, dy: base.dy };
                                    } : undefined}
                                    onPointerMove={event => {
                                        const start = frameDrag.current;
                                        if (!start || start.key !== frame.key) return;
                                        setDragging({ key: start.key, dx: start.dx + (event.clientX - start.x) / view.zoom, dy: start.dy + (event.clientY - start.y) / view.zoom });
                                    }}
                                    onPointerUp={() => {
                                        const start = frameDrag.current;
                                        frameDrag.current = null;
                                        if (start && dragging?.key === start.key) onMoveFrame?.(start.key, dragging.dx, dragging.dy);
                                        setDragging(null);
                                    }}
                                    onPointerCancel={() => { frameDrag.current = null; setDragging(null); }}>
                                    {frame.source === 'canvas' ? <LayoutGrid size={13} aria-hidden /> : frame.key.startsWith('asset:') ? <Layers size={13} aria-hidden /> : <FolderOpen size={13} aria-hidden />}
                                    <span>{tUi(frame.title)}</span><small>{frame.items.length}</small>
                                </div>
                                {frame.items.map(item => (
                                    <div key={item.file.id} className="pw-board__slot" style={{ left: item.x, top: item.y, width: item.width, height: item.height }}>
                                        <BoardCard file={item.file} rootPath={rootPath} revision={revision} selected={item.file.id === selectedId} onSelect={onSelect} onOpen={onOpen} />
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>
                )}
            </div>
            {onSendToCanvas ? (
                <button type="button" className="pw-board__send" disabled={!frames.length} onClick={() => onSendToCanvas(frames)}>
                    <Send size={14} aria-hidden />{tUi('发送到画布')}
                </button>
            ) : null}
            <div className="pw-board__controls" role="group" aria-label={tUi('缩放')}>
                <button type="button" aria-label={tUi('缩小')} onClick={() => zoomBy(1 / 1.2)}><Minus size={13} /></button>
                <span>{Math.round(view.zoom * 100)}%</span>
                <button type="button" aria-label={tUi('放大')} onClick={() => zoomBy(1.2)}><Plus size={13} /></button>
                <button type="button" aria-label={tUi('适应窗口')} onClick={fit}><Maximize size={13} /></button>
                {onArrange ? <button type="button" aria-label={tUi('自动整理')} disabled={!offsets || !Object.keys(offsets).length} onClick={onArrange}><Wand2 size={13} /></button> : null}
            </div>
        </section>
    );
}
