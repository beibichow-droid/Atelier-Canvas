import { ArrowUp, Brush, LoaderCircle, Minus, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { toastError } from '../../utils/toastStore';
import { loadWorkspaceMedia } from './useWorkspaceMediaUrl';
import { WorkspaceConfirmDialog } from './WorkspaceConfirmDialog';
import { compositeDoodle, doodleInstruction, type DoodleElement, type DoodleTool } from './workspaceDoodle';
import { WorkspaceDoodleCanvas } from './WorkspaceDoodleCanvas';
import { DoodlePanTool, WorkspaceDoodleToolbar, type DoodleStyle } from './WorkspaceDoodleToolbar';
import { editedRelPath, writeNewWorkspaceFile } from './workspaceImageOps';
import type { WorkspaceFile } from './workspaceFiles';

const STYLE_KEY = 'qiaodoumayi_project_workspace_doodle_style';

function readStyle(): DoodleStyle {
    try {
        const raw = JSON.parse(localStorage.getItem(STYLE_KEY) || '{}') as Partial<DoodleStyle>;
        return { color: raw.color || '#66d675', size: raw.size || 2, opacity: raw.opacity || 0.8 };
    } catch { return { color: '#66d675', size: 2, opacity: 0.8 }; }
}

/** 让整张图装进舞台并留边。 */
function fitZoom(image: HTMLImageElement): number {
    const maxWidth = Math.min(window.innerWidth - 220, 1280), maxHeight = window.innerHeight - 300;
    return Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
}

/**
 * 涂鸦编辑（Flova 涂鸦编辑弹窗）：在原图上画框、圈、箭头、画笔和文字标出要改的位置，写修改要求后发送。
 * 发送时把标注合成图另存到原图旁边，再交给工作台对话：原图 + 标注图一起作为参考图生图。
 */
export function WorkspaceDoodleEditor({ file, rootPath, busy, onSend, onClose }: {
    file: WorkspaceFile; rootPath: string; busy: boolean;
    onSend: (instruction: string) => void;
    onClose: () => void;
}) {
    useUiLanguage();
    const [image, setImage] = useState<HTMLImageElement | null>(null);
    const [elements, setElements] = useState<DoodleElement[]>([]);
    const [redo, setRedo] = useState<DoodleElement[][]>([]);
    const [history, setHistory] = useState<DoodleElement[][]>([]);
    const [tool, setTool] = useState<DoodleTool>('rect');
    const [style, setStyleState] = useState<DoodleStyle>(readStyle);
    const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
    const [request, setRequest] = useState('');
    const [sending, setSending] = useState(false);
    const [confirmClose, setConfirmClose] = useState(false);

    useEffect(() => {
        let cancelled = false, objectUrl = '';
        void loadWorkspaceMedia(file, rootPath, 'full').then(loaded => {
            objectUrl = loaded.objectUrl;
            if (cancelled) { if (objectUrl) URL.revokeObjectURL(objectUrl); return; }
            const next = new Image();
            next.onload = () => { if (!cancelled) { setImage(next); setView({ zoom: fitZoom(next), x: 0, y: 0 }); } };
            next.onerror = () => { toastError(tUi('原图无法读取')); onClose(); };
            next.src = loaded.url;
        }).catch(error => { toastError(error instanceof Error ? error.message : String(error)); onClose(); });
        return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [file, rootPath, onClose]);

    const setStyle = (patch: Partial<DoodleStyle>) => setStyleState(current => {
        const next = { ...current, ...patch };
        try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* 不记忆 */ }
        return next;
    });
    const commit = useCallback((next: DoodleElement[]) => {
        setHistory(current => [...current, elements]);
        setRedo([]);
        setElements(next);
    }, [elements]);
    const undo = useCallback(() => {
        setHistory(current => {
            if (!current.length) return current;
            setRedo(stack => [...stack, elements]);
            setElements(current[current.length - 1]);
            return current.slice(0, -1);
        });
    }, [elements]);
    const redoStep = useCallback(() => {
        setRedo(current => {
            if (!current.length) return current;
            setHistory(stack => [...stack, elements]);
            setElements(current[current.length - 1]);
            return current.slice(0, -1);
        });
    }, [elements]);
    const requestClose = useCallback(() => { if (sending) return; if (elements.length || request.trim()) setConfirmClose(true); else onClose(); }, [elements.length, request, sending, onClose]);

    useEffect(() => {
        const key = (event: KeyboardEvent) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
            const mod = event.ctrlKey || event.metaKey;
            if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redoStep(); else undo(); }
            else if (event.key === 'Escape' && !confirmClose) { event.preventDefault(); requestClose(); }
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [undo, redoStep, requestClose, confirmClose]);

    const send = async () => {
        if (!image || !file.relPath || sending || busy) return;
        if (!elements.length && !request.trim()) { toastError(tUi('先在图上标注，或写下修改要求')); return; }
        setSending(true);
        try {
            let annotated = '';
            if (elements.length) annotated = await writeNewWorkspaceFile(rootPath, editedRelPath(file.relPath, 'doodle', 'png'), await compositeDoodle(image, elements));
            onSend(annotated ? doodleInstruction(file.relPath, annotated, request) : `请基于工作区原图 ${file.relPath} 改图：把它作为参考图（reference_paths），保留主体、构图和画风，只生成 1 张。\n\n修改要求：${request.trim()}`);
            onClose();
        } catch (error) {
            toastError(error instanceof Error ? error.message : String(error));
            setSending(false);
        }
    };
    const zoomBy = (factor: number) => setView(current => ({ ...current, zoom: Math.min(4, Math.max(0.1, current.zoom * factor)) }));

    return createPortal(
        <div className="pw-doodle-mask" onPointerDown={event => { if (event.target === event.currentTarget) requestClose(); }}>
            <section className="pw-doodle" role="dialog" aria-modal="true" aria-label={tUi('涂鸦编辑')}>
                <header className="pw-doodle__head">
                    <Brush size={15} aria-hidden />
                    <strong>{tUi('涂鸦编辑')}</strong>
                    <span className="pw-doodle__name">{file.name}</span>
                    <button type="button" className="pw-icon-btn" aria-label={tUi('关闭')} onClick={requestClose}><X size={16} /></button>
                </header>
                <div className="pw-doodle__body">
                    <div className="pw-doodle-side">
                        <DoodlePanTool active={tool === 'pan'} onToggle={() => setTool(current => (current === 'pan' ? 'rect' : 'pan'))} />
                        <div className="pw-doodle-side__zoom">
                            <button type="button" aria-label={tUi('放大')} onClick={() => zoomBy(1.2)}><Plus size={14} /></button>
                            <span>{Math.round(view.zoom * 100)}%</span>
                            <button type="button" aria-label={tUi('缩小')} onClick={() => zoomBy(1 / 1.2)}><Minus size={14} /></button>
                        </div>
                    </div>
                    {image ? (
                        <WorkspaceDoodleCanvas image={image} elements={elements} tool={tool} style={style} view={view} onView={setView}
                            onAdd={element => commit([...elements, element])} />
                    ) : <p className="pw-empty" role="status"><LoaderCircle size={16} className="pw-spin" aria-hidden /> {tUi('正在读取原图…')}</p>}
                </div>
                <WorkspaceDoodleToolbar tool={tool} onTool={setTool} style={style} onStyle={setStyle}
                    canUndo={history.length > 0} canRedo={redo.length > 0} canClear={elements.length > 0}
                    onUndo={undo} onRedo={redoStep} onClear={() => commit([])} />
                <form className="pw-doodle__input" onSubmit={event => { event.preventDefault(); void send(); }}>
                    <input value={request} autoFocus aria-label={tUi('修改要求')} placeholder={tUi('输入修改要求，例如：把框选处的杯子换成红色')}
                        onChange={event => setRequest(event.target.value)} />
                    <button type="submit" className="pw-send-white" aria-label={tUi('发送到对话')} disabled={!image || sending || busy || (!elements.length && !request.trim())}>
                        {sending ? <LoaderCircle size={14} className="pw-spin" /> : <ArrowUp size={15} />}
                    </button>
                </form>
                {busy ? <p className="pw-doodle__hint">{tUi('对话正在执行，完成后再发送')}</p> : null}
            </section>
            {confirmClose ? (
                <WorkspaceConfirmDialog title={tUi('放弃这次标注？')} description={tUi('关闭后标注和修改要求不会保留。')} confirmText={tUi('放弃')}
                    onCancel={() => setConfirmClose(false)} onConfirm={() => { setConfirmClose(false); onClose(); }} />
            ) : null}
        </div>,
        document.body,
    );
}
