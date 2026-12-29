import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCanvasContainerRect } from '../../hooks/useCanvasContainerRect';
import { X } from 'lucide-react';
import { getResolutionsForModel } from '../../config/api.constants';
import { showAppToast } from '../../utils/appToastBridge';
import { getLastUsedModel } from '../../utils/modelSettingsMemory';
import { getSmartEditDocumentLease, type SmartEditDocumentLease } from './canvasLease';
import { hitTestSmartEditText, measureSmartEditText } from './composite';
import { SmartEditPrimaryToolbar } from './SmartEditPrimaryToolbar';
import { SmartEditPromptBar } from './SmartEditPromptBar';
import { pointFromCanvasEvent, SmartEditStage } from './SmartEditStage';
import { closeSmartEditSession } from './store';
import { submitSmartEdit } from './submit';
import {
    emptyPromptSegments,
    removeMarkerSegment,
    syncPromptSegmentsWithMarkers,
} from './promptDocument';
import {
    SMART_EDIT_DEFAULT_COLOR,
    SMART_EDIT_MAX_MARKERS,
    type SmartEditElement,
    type SmartEditMarker,
    type SmartEditPoint,
    type SmartEditPromptSegment,
    type SmartEditSession,
    type SmartEditTool,
    type SmartEditTextEl,
} from './types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const makeId = () => `smart-edit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

type PointerSession =
    | { type: 'mark'; start: SmartEditPoint }
    | { type: 'text'; start: SmartEditPoint }
    | { type: 'move-text'; start: SmartEditPoint; element: SmartEditTextEl; width: number; height: number }
    | { type: 'brush'; id: string }
    | { type: 'arrow'; id: string; start: SmartEditPoint }
    | { type: 'circle'; id: string; start: SmartEditPoint };

function nextMarkerIndex(elements: SmartEditElement[]): number {
    const used = new Set(
        elements.filter((element) => element.type === 'marker').map((element) => element.markerIndex),
    );
    for (let index = 1; index <= SMART_EDIT_MAX_MARKERS; index += 1) {
        if (!used.has(index)) return index;
    }
    return 0;
}

function normRect(start: SmartEditPoint, end: SmartEditPoint) {
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    return { x, y, width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

function useDocumentIsDark() {
    const [isDark, setIsDark] = useState(
        () => !document.documentElement.classList.contains('theme-light'),
    );
    useEffect(() => {
        const root = document.documentElement;
        const sync = () => setIsDark(!root.classList.contains('theme-light'));
        const observer = new MutationObserver(sync);
        observer.observe(root, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);
    return isDark;
}

export function SmartEditEditor({ session, documentLease, embedded = false, onClose = closeSmartEditSession, onSubmitted }: {
    session: SmartEditSession;
    documentLease?: SmartEditDocumentLease;
    embedded?: boolean;
    onClose?: () => void;
    onSubmitted?: () => void;
}) {
    useUiLanguage();
    const isDark = useDocumentIsDark();
    const [tool, setTool] = useState<SmartEditTool>('mark');
    const [color, setColor] = useState<string>(SMART_EDIT_DEFAULT_COLOR);
    const [elements, setElements] = useState<SmartEditElement[]>([]);
    const [draft, setDraft] = useState<SmartEditElement | null>(null);
    const [undoStack, setUndoStack] = useState<SmartEditElement[][]>([]);
    const [redoStack, setRedoStack] = useState<SmartEditElement[][]>([]);
    const [segments, setSegments] = useState<SmartEditPromptSegment[]>(() => emptyPromptSegments());
    const [submitting, setSubmitting] = useState(false);
    const [sourceSize, setSourceSize] = useState({
        width: session.source.width,
        height: session.source.height,
    });
    const lease = documentLease || getSmartEditDocumentLease();
    const models = useMemo(
        () => (lease?.apiConfigs || []).filter((item) => item.type === 'Image' && item.enabled !== false),
        [lease?.apiConfigs],
    );
    const [modelId, setModelId] = useState(() => {
        const last = getLastUsedModel('gen-image');
        if (last && models.some((item) => item.id === last)) return last;
        return models[0]?.id || '';
    });
    const resolutions = useMemo(() => getResolutionsForModel(modelId), [modelId]);
    const [resolution, setResolution] = useState(() => resolutions[0] || '1K');
    const [textDraft, setTextDraft] = useState<{ x: number; y: number; text: string } | null>(null);
    const [previewMarkerId, setPreviewMarkerId] = useState<string | null>(null);
    const pointerRef = useRef<PointerSession | null>(null);

    useEffect(() => {
        if (!modelId && models[0]?.id) setModelId(models[0].id);
    }, [modelId, models]);

    useEffect(() => {
        if (resolutions.length && !resolutions.includes(resolution)) {
            setResolution(resolutions[0]);
        }
    }, [resolution, resolutions]);

    const commit = useCallback((next: SmartEditElement[]) => {
        setUndoStack((stack) => [...stack, elements]);
        setRedoStack([]);
        setElements(next);
        setSegments((current) => syncPromptSegmentsWithMarkers(current, next));
        const added = next.find(
            (element) =>
                element.type === 'marker' && !elements.some((current) => current.id === element.id),
        );
        setPreviewMarkerId(added && added.type === 'marker' ? added.id : null);
        setDraft(null);
    }, [elements]);

    const removeMarker = useCallback((markerId: string) => {
        const next = elements.filter((element) => element.id !== markerId);
        if (next.length === elements.length) {
            setSegments((current) => removeMarkerSegment(current, markerId));
            return;
        }
        commit(next);
    }, [commit, elements]);

    const undo = useCallback(() => {
        setUndoStack((stack) => {
            const previous = stack[stack.length - 1];
            if (!previous) return stack;
            setRedoStack((redo) => [...redo, elements]);
            setElements(previous);
            setSegments((current) => syncPromptSegmentsWithMarkers(current, previous));
            return stack.slice(0, -1);
        });
    }, [elements]);

    const redo = useCallback(() => {
        setRedoStack((stack) => {
            const next = stack[stack.length - 1];
            if (!next) return stack;
            setUndoStack((undo) => [...undo, elements]);
            setElements(next);
            setSegments((current) => syncPromptSegmentsWithMarkers(current, next));
            return stack.slice(0, -1);
        });
    }, [elements]);

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (submitting || event.button !== 0) return;
        if (textDraft) {
            commitTextDraft(textDraft.text);
            return;
        }
        const point = pointFromCanvasEvent(event, sourceSize);
        if (!point) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        if (tool === 'text') {
            const ctx = event.currentTarget.getContext('2d');
            const hit = ctx && hitTestSmartEditText(ctx, elements, point);
            if (hit && ctx) {
                pointerRef.current = { type: 'move-text', start: point, element: hit, ...measureSmartEditText(ctx, hit) };
                setDraft(hit);
                event.currentTarget.style.cursor = 'move';
                return;
            }
            pointerRef.current = { type: 'text', start: point };
            return;
        }
        if (tool === 'mark') {
            pointerRef.current = { type: 'mark', start: point };
            setDraft({
                id: makeId(),
                type: 'marker',
                mode: 'point',
                markerIndex: nextMarkerIndex(elements),
                x: point.x,
                y: point.y,
                width: 0,
                height: 0,
            });
            return;
        }
        if (tool === 'brush') {
            const id = makeId();
            pointerRef.current = { type: 'brush', id };
            setDraft({ id, type: 'brush', color, width: Math.max(3, sourceSize.width * 0.008), points: [point] });
            return;
        }
        if (tool === 'arrow') {
            const id = makeId();
            pointerRef.current = { type: 'arrow', id, start: point };
            setDraft({
                id,
                type: 'arrow',
                color,
                width: Math.max(3, sourceSize.width * 0.006),
                start: point,
                end: point,
            });
            return;
        }
        if (tool === 'circle') {
            const id = makeId();
            pointerRef.current = { type: 'circle', id, start: point };
            setDraft({
                id,
                type: 'circle',
                color,
                width: Math.max(3, sourceSize.width * 0.006),
                x: point.x,
                y: point.y,
                w: 0,
                h: 0,
            });
            return;
        }
    };

    const commitTextDraft = (value: string) => {
        const draftText = textDraft;
        setTextDraft(null);
        if (!draftText || !value.trim()) return elements;
        const next: SmartEditElement[] = [
            ...elements,
            {
                id: makeId(),
                type: 'text',
                color,
                x: draftText.x,
                y: draftText.y,
                text: value.trim().slice(0, 100),
                fontSize: Math.max(18, sourceSize.width * 0.035),
            },
        ];
        commit(next);
        return next;
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
        const sessionPointer = pointerRef.current;
        const point = pointFromCanvasEvent(event, sourceSize);
        if (!point) return;
        if (!sessionPointer) {
            if (tool === 'text') {
                const ctx = event.currentTarget.getContext('2d');
                event.currentTarget.style.cursor = ctx && hitTestSmartEditText(ctx, elements, point) ? 'move' : 'text';
            }
            return;
        }
        if (sessionPointer.type === 'text') return;
        if (sessionPointer.type === 'move-text') {
            setDraft({ ...sessionPointer.element,
                x: Math.max(0, Math.min(Math.max(0, sourceSize.width - sessionPointer.width), sessionPointer.element.x + point.x - sessionPointer.start.x)),
                y: Math.max(0, Math.min(Math.max(0, sourceSize.height - sessionPointer.height), sessionPointer.element.y + point.y - sessionPointer.start.y)),
            });
            return;
        }
        if (sessionPointer.type === 'mark') {
            const rect = normRect(sessionPointer.start, point);
            const isBox = rect.width > 8 || rect.height > 8;
            setDraft({
                id: 'draft-mark',
                type: 'marker',
                mode: isBox ? 'bbox' : 'point',
                markerIndex: nextMarkerIndex(elements),
                x: isBox ? rect.x : sessionPointer.start.x,
                y: isBox ? rect.y : sessionPointer.start.y,
                width: isBox ? rect.width : 0,
                height: isBox ? rect.height : 0,
            });
            return;
        }
        if (sessionPointer.type === 'brush') {
            setDraft((current) =>
                current && current.type === 'brush'
                    ? { ...current, points: [...current.points, point] }
                    : current,
            );
            return;
        }
        if (sessionPointer.type === 'arrow') {
            setDraft((current) =>
                current && current.type === 'arrow' ? { ...current, end: point } : current,
            );
            return;
        }
        const rect = normRect(sessionPointer.start, point);
        setDraft((current) =>
            current && current.type === 'circle' ? { ...current, x: rect.x, y: rect.y, w: rect.width, h: rect.height } : current,
        );
    };

    const handlePointerUp = () => {
        const sessionPointer = pointerRef.current;
        pointerRef.current = null;
        if (sessionPointer?.type === 'text') {
            setTextDraft({ x: sessionPointer.start.x, y: sessionPointer.start.y, text: '' });
            return;
        }
        if (!sessionPointer || !draft) {
            setDraft(null);
            return;
        }
        if (sessionPointer.type === 'move-text') {
            if (draft.type === 'text' && (draft.x !== sessionPointer.element.x || draft.y !== sessionPointer.element.y)) {
                commit(elements.map((element) => element.id === draft.id ? draft : element));
            } else setDraft(null);
            return;
        }
        if (draft.type === 'marker') {
            if (draft.markerIndex < 1) {
                showAppToast('error', `最多添加 ${SMART_EDIT_MAX_MARKERS} 个标记`);
                setDraft(null);
                return;
            }
            commit([...elements, { ...draft, id: makeId() }]);
            return;
        }
        if (draft.type === 'arrow') {
            const length = Math.hypot(draft.end.x - draft.start.x, draft.end.y - draft.start.y);
            if (length < 4) {
                setDraft(null);
                return;
            }
        }
        commit([...elements, draft]);
    };

    const handleSubmit = async () => {
        if (submitting) return;
        setSubmitting(true);
        try {
            await submitSmartEdit({
                source: session.source,
                elements: commitTextDraft(textDraft?.text || ''),
                segments,
                modelId: modelId || undefined,
                resolution: resolution || undefined,
                sourceWidth: sourceSize.width,
                sourceHeight: sourceSize.height,
                documentLease,
            });
            if (onSubmitted) onSubmitted();
            else showAppToast('success', '已连接下游绘画节点，可确认后发送');
            onClose();
        } catch (error) {
            showAppToast('error', error instanceof Error ? error.message : '智能改图发送失败');
        } finally {
            setSubmitting(false);
        }
    };

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (pointerRef.current) {
                    pointerRef.current = null;
                    setDraft(null);
                    return;
                }
                if (textDraft) {
                    setTextDraft(null);
                    return;
                }
                onClose();
                return;
            }
            if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
            event.preventDefault();
            if (event.shiftKey) redo();
            else undo();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [onClose, redo, textDraft, undo]);

    // 非嵌入模式下只覆盖画布区域
    const canvasRect = useCanvasContainerRect(!embedded);
    // 点击图片外的空白区域关闭；按下和松开都必须落在空白处，避免拖拽标注到外面时误关
    const backdropDownRef = useRef(false);
    const isBackdropTarget = (target: EventTarget | null) => {
        if (embedded || !(target instanceof Element)) return false;
        return !target.closest(
            '[data-smart-edit-preview],[data-smart-edit-toolbar],[data-smart-edit-palette],[data-smart-edit-composer],[data-smart-edit-marker-preview],button,input,textarea,[role="listbox"],[role="menu"]',
        );
    };
    const handleBackdropPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        backdropDownRef.current = isBackdropTarget(event.target);
    };
    const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
        const shouldClose = backdropDownRef.current && isBackdropTarget(event.target);
        backdropDownRef.current = false;
        if (shouldClose && !textDraft) onClose();
    };

    const editor = (
        <div
            style={!embedded && canvasRect ? canvasRect : undefined}
            className={`${embedded ? 'relative mx-auto flex w-full max-w-[720px] flex-col gap-3' : canvasRect ? 'fixed z-[10060] overflow-hidden rounded-2xl' : 'fixed inset-0 z-[10060]'} ${embedded ? '' : isDark ? 'bg-black/55 backdrop-blur-[24px] backdrop-saturate-150' : 'bg-white/55 backdrop-blur-[24px] backdrop-saturate-150'}`}
            data-smart-edit-editor
            data-embedded={embedded || undefined}
            onPointerDown={handleBackdropPointerDown}
            onClick={handleBackdropClick}
        >
            <button
                type="button"
                className={`absolute right-5 top-5 z-20 flex h-9 w-9 items-center justify-center rounded-full ${
                    isDark
                        ? 'bg-white/8 text-white/80 hover:bg-white/14'
                        : 'bg-black/5 text-zinc-700 hover:bg-black/10'
                }`}
                aria-label={tUi("关闭智能改图")}
                onClick={onClose}
                style={embedded ? { display: 'none' } : undefined}
            >
                <X size={18} />
            </button>
            <div data-smart-edit-body className={embedded ? 'flex min-w-0 flex-col items-center gap-3' : 'flex h-full flex-col items-center justify-center gap-3 px-6 pb-24 pt-10'}>
                <div className={embedded ? 'relative max-w-full' : 'relative'} data-smart-edit-preview>
                    <SmartEditStage
                        embedded={embedded}
                        imageUrl={session.source.imageUrl}
                        imageName={session.source.title}
                        elements={elements}
                        draft={draft}
                        tool={tool}
                        sourceSize={sourceSize}
                        isDark={isDark}
                        onSourceSize={setSourceSize}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={() => { pointerRef.current = null; setDraft(null); }}
                    />
                    {textDraft ? (
                        <input
                            autoFocus
                            value={textDraft.text}
                            maxLength={100}
                            placeholder={tUi("输入文字")}
                            className={`absolute z-20 min-w-[140px] rounded px-2 py-1 text-sm outline-none ring-1 ${
                                isDark
                                    ? 'bg-black/55 text-white ring-white/30'
                                    : 'bg-white text-zinc-900 ring-black/15'
                            }`}
                            style={{
                                left: `${(textDraft.x / Math.max(1, sourceSize.width)) * 100}%`,
                                top: `${(textDraft.y / Math.max(1, sourceSize.height)) * 100}%`,
                            }}
                            onPointerDown={(event) => event.stopPropagation()}
                            onChange={(event) => setTextDraft({ ...textDraft, text: event.target.value })}
                            onBlur={(event) => {
                                commitTextDraft(event.currentTarget.value);
                            }}
                            onKeyDown={(event) => {
                                event.stopPropagation();
                                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                    event.preventDefault();
                                    commitTextDraft(event.currentTarget.value);
                                }
                                if (event.key === 'Escape') {
                                    event.preventDefault();
                                    setTextDraft(null);
                                }
                            }}
                        />
                    ) : null}
                </div>
                <SmartEditPrimaryToolbar
                    embedded={embedded}
                    tool={tool}
                    color={color}
                    canUndo={undoStack.length > 0}
                    canRedo={redoStack.length > 0}
                    isDark={isDark}
                    onToolChange={setTool}
                    onColorChange={setColor}
                    onUndo={undo}
                    onRedo={redo}
                />
            </div>
            <div data-smart-edit-composer-host className={embedded ? 'relative w-full' : 'pointer-events-none absolute inset-x-0 bottom-6 flex justify-center'}>
                <SmartEditPromptBar
                    embedded={embedded}
                    segments={segments}
                    markers={elements.filter((element): element is SmartEditMarker => element.type === 'marker')}
                    imageUrl={session.source.imageUrl}
                    sourceWidth={sourceSize.width}
                    sourceHeight={sourceSize.height}
                    previewMarkerId={previewMarkerId}
                    modelId={modelId}
                    resolution={resolution}
                    models={models}
                    submitting={submitting}
                    hasAnnotations={elements.length > 0 || Boolean(textDraft?.text.trim())}
                    showMarkerHint={!embedded && tool === 'mark'}
                    isDark={isDark}
                    onSegmentsChange={setSegments}
                    onRemoveMarker={removeMarker}
                    onPreviewConsumed={() => setPreviewMarkerId(null)}
                    onModelChange={setModelId}
                    onResolutionChange={setResolution}
                    onSubmit={() => void handleSubmit()}
                    submitLabel={embedded ? '开始生成' : undefined}
                />
            </div>
        </div>
    );
    return embedded ? editor : createPortal(editor, document.body);
}
