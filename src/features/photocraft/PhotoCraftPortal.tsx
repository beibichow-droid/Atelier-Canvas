import { lazy, memo, Suspense, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasNode, HistoryItem } from '../../types';
import { useStudioShellValue } from '../../app/studioShell/studioShellStore';
import { filterDeletedHistoryItems } from '../../utils/historyPersistence';
import { PHOTOCRAFT_RECORDS_CHANGED } from './cloudStorage';

const Workspace = lazy(() => import('./PhotoCraftWorkspace'));
export const PhotoCraftPortal = memo(function PhotoCraftPortal(props: {
    history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onSendToCanvas: (items: HistoryItem[]) => Promise<unknown>;
}) {
    const view = useStudioShellValue('view');
    const [started, setStarted] = useState(view === 'photocraft');
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
        const changed = () => props.setHistory(current => filterDeletedHistoryItems(current));
        window.addEventListener(PHOTOCRAFT_RECORDS_CHANGED, changed);
        return () => window.removeEventListener(PHOTOCRAFT_RECORDS_CHANGED, changed);
    }, [props.setHistory]);
    useEffect(() => {
        if (view === 'photocraft') setStarted(true);
        setHost(document.getElementById('studio-photocraft-host'));
    }, [view]);
    return started && host ? createPortal(<Suspense fallback={<div role="status">正在打开 PS…</div>}><Workspace {...props} active={view === 'photocraft'} /></Suspense>, host) : null;
});
