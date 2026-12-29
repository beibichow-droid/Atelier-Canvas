import { useLayoutEffect, useRef } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { getProductionRunUndoMemoryRoots } from '../../utils/productionRunUndo';
import { collectReferencedBlobUrls } from '../../utils/collectReferencedBlobUrls';

type Roots = { nodes: CanvasNode[]; connections: Connection[]; history: HistoryItem[];
    lightbox?: readonly unknown[]; readEditLayerHistory?: () => readonly unknown[] };
type MemoryHost = Window & {
    __NODE_COUNT__?: number; __CONNECTION_COUNT__?: number;
    __getCanvasMemoryRoots?: () => Omit<Roots, 'readEditLayerHistory'> & {
        editLayerHistory: readonly unknown[]; productionUndo: ReturnType<typeof getProductionRunUndoMemoryRoots> };
    __getCanvasReferencedBlobUrls?: () => Set<string>;
};
/** 诊断和回收入口只读取已提交文档；撤销快照按读取时获取，不在渲染热路径扫描。 */
export function useCanvasMemoryRoots(roots: Roots) {
    const committed = useRef(roots);
    useLayoutEffect(() => {
        committed.current = roots;
        const host = window as MemoryHost;
        host.__NODE_COUNT__ = roots.nodes.length;
        host.__CONNECTION_COUNT__ = roots.connections.length;
    });
    useLayoutEffect(() => {
        const host = window as MemoryHost;
        const read = () => {
            const { readEditLayerHistory, ...roots } = committed.current;
            return { ...roots, editLayerHistory: readEditLayerHistory?.() ?? [], productionUndo: getProductionRunUndoMemoryRoots() };
        };
        const references = () => collectReferencedBlobUrls(read());
        host.__getCanvasMemoryRoots = read;
        host.__getCanvasReferencedBlobUrls = references;
        return () => {
            if (host.__getCanvasMemoryRoots !== read) return;
            delete host.__getCanvasMemoryRoots;
            if (host.__getCanvasReferencedBlobUrls === references) delete host.__getCanvasReferencedBlobUrls;
            delete host.__NODE_COUNT__; delete host.__CONNECTION_COUNT__;
        };
    }, []);
}
