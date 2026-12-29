import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import {
    closeThreeDOverlay,
    makeSessionId,
    openThreeDOverlay,
    pushOverlayHistory,
    readOverlaySession,
    replaceOverlayHistory,
    startClosingThreeDOverlay,
    useThreeDOverlayStore,
    type OverlaySession,
    type ThreeDEntry,
} from './threeDOverlayStore';
import { goStudioToolbox } from '../../app/studioShell/studioShellStore';
import { ActivityOverlay, threeDToast } from './sessionUi';
import { requestOpenDirector3D, upsertDirectorNodeWithImportedModel } from './importThreeDToDirector';

const LazyPanorama = lazy(() =>
    import('./ThreeDPreviewViews').then((m) => ({ default: m.ThreeDPanoramaPreview })),
);
const LazyAsset = lazy(() =>
    import('./ThreeDPreviewViews').then((m) => ({ default: m.ThreeDAssetPreview })),
);
const LazyStudio = lazy(() =>
    import('./ThreeDPreviewViews').then((m) => ({ default: m.ThreeDStudioPreview })),
);

export interface ThreeDOverlayHostProps {
    nodes: CanvasNode[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
}

const returnToHd2dTool = (value: ThreeDEntry | null) => { if (value?.sourceNodeId.startsWith('hd2d-optimize-')) goStudioToolbox(); };

export function ThreeDOverlayHost({ nodes, setNodes, generateId, notifyCanvas }: ThreeDOverlayHostProps) {
    const { isOpen, entry, epoch } = useThreeDOverlayStore();
    const sessionRef = useRef<OverlaySession | null>(null);
    const [visible, setVisible] = useState(false);
    const [createStudioPending, setCreateStudioPending] = useState(false);

    const handleClose = useCallback(() => {
        const hadSession = sessionRef.current !== null;
        const current = entry;
        sessionRef.current = null;
        startClosingThreeDOverlay();
        if (hadSession) window.history.back();
        returnToHd2dTool(current);
    }, [entry]);

    useEffect(() => {
        if (isOpen && entry) {
            setVisible(true);
            return;
        }
        const timer = window.setTimeout(() => {
            setVisible(false);
            closeThreeDOverlay();
        }, 250);
        return () => window.clearTimeout(timer);
    }, [isOpen, entry]);

    useEffect(() => {
        const restored = readOverlaySession(window.history.state, window.location.pathname);
        if (restored) {
            sessionRef.current = restored;
            if (!isOpen) openThreeDOverlay(restored.entry);
        }
        const onPopState = () => {
            const next = readOverlaySession(window.history.state, window.location.pathname);
            if (next) {
                sessionRef.current = next;
                openThreeDOverlay(next.entry);
                return;
            }
            sessionRef.current = null;
            startClosingThreeDOverlay();
            returnToHd2dTool(entry);
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, [entry, isOpen]);

    useEffect(() => {
        if (!isOpen || !entry) return;
        const current = sessionRef.current;
        if (!current) {
            const session: OverlaySession = {
                canvasPath: window.location.pathname,
                entry,
                sessionId: makeSessionId(),
            };
            sessionRef.current = session;
            pushOverlayHistory(session);
            return;
        }
        if (current.entry === entry) return;
        const session = { ...current, entry };
        sessionRef.current = session;
        replaceOverlayHistory(session);
    }, [entry, isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') handleClose();
        };
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = previous;
            window.removeEventListener('keydown', onKey);
        };
    }, [handleClose, isOpen]);

    const handleCapture = useCallback(
        (src: string, ratio: string, title: string) => {
            const source = nodes.find((node) => node.id === entry?.sourceNodeId);
            const id = generateId();
            const x = (source?.x ?? 120) + (source?.width ?? 375) + 80;
            const y = source?.y ?? 120;
            const image = createNode(id, 'input-image', x, y, `${title} capture`, { ratio }, nodes);
            image.content = src;
            setNodes((prev) => [...prev, image]);
            threeDToast.success('已添加到画布');
            notifyCanvas?.('已把截图添加到画布', 'success');
        },
        [entry?.sourceNodeId, generateId, nodes, notifyCanvas, setNodes],
    );

    const handleCreateStudio = useCallback(async () => {
        if (!entry || entry.kind === 'panorama-preview' || createStudioPending) return;
        const sourceMeta = entry.kind === 'studio' ? entry.sourceSnapshot : entry.sourceMeta;
        const sourceNodeId = entry.sourceNodeId;
        const source = nodes.find((node) => node.id === sourceNodeId);
        if (!sourceMeta) return;
        setCreateStudioPending(true);
        try {
            const { node, created } = upsertDirectorNodeWithImportedModel({
                nodes,
                generateId,
                source,
                sourceNodeId,
                meta: sourceMeta,
                title: source?.nodeName || sourceMeta.display_name || '导入模型',
            });
            setNodes((prev) => {
                if (created) return [...prev, node];
                return prev.map((item) => (item.id === node.id ? node : item));
            });
            startClosingThreeDOverlay();
            window.setTimeout(() => {
                closeThreeDOverlay();
                requestOpenDirector3D(node.id);
            }, 160);
            threeDToast.success('已导入 3D 导演台');
            notifyCanvas?.('已把 3D 模型导入导演台', 'success');
        } catch (err) {
            const message = err instanceof Error ? err.message : '导入导演台失败';
            threeDToast.error(message);
            notifyCanvas?.(message, 'error');
        } finally {
            setCreateStudioPending(false);
        }
    }, [createStudioPending, entry, generateId, nodes, notifyCanvas, setNodes]);

    if (!visible || !entry) return null;

    return (
        <div
            className={`fixed inset-0 z-[240] overflow-hidden transition-opacity duration-200 ${isOpen ? 'opacity-100' : 'opacity-0'}`}
            data-three-d-overlay=""
        >
            <Suspense fallback={<ActivityOverlay visible baseVisualReady={false} detail="正在加载" />}>
                {entry.kind === 'studio' ? (
                    <LazyStudio key={`three-d-workspace-${epoch}`} entry={entry} onClose={handleClose} />
                ) : entry.kind === 'panorama-preview' ? (
                    <LazyPanorama
                        key={`panorama-preview-${epoch}`}
                        entry={entry}
                        onClose={handleClose}
                        onCapture={handleCapture}
                    />
                ) : (
                    <LazyAsset
                        key={`three-d-asset-preview-${epoch}`}
                        entry={entry}
                        onClose={handleClose}
                        onCreateStudio={handleCreateStudio}
                        createStudioPending={createStudioPending}
                        onCapture={handleCapture}
                    />
                )}
            </Suspense>
        </div>
    );
}

export function openThreeDNodePreview(entry: ThreeDEntry | null) {
    if (entry) openThreeDOverlay(entry);
}
