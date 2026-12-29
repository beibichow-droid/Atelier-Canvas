import { useEffect, useMemo, useRef, type RefObject } from 'react';
import type { CanvasNode, Connection } from '../../types';
import { updateEdgesDOM, type CollectionEndpoints } from '../../hooks/useEdgeSystem';
import { planConnectionGeometryRefresh, type ConnectionGeometrySnapshot } from './connectionGeometryRefreshPlan';

interface Options {
    connections: Connection[];
    nodesGeometryMap: Map<string, CanvasNode>;
    visibleConnectionLayoutSignature: string;
    mergedConnectionEndpoints: CollectionEndpoints;
    intraGroupConnectionIds: ReadonlySet<string>;
    forceStraightConnectionIds: ReadonlySet<string>;
    showAllCanvasConnections: boolean;
    visibleConnectionsRef: RefObject<Connection[]>;
    svgContainerRef: RefObject<SVGSVGElement>;
    viewRef: RefObject<{ x: number; y: number; zoom: number }>;
    collectionEndpointsRef: RefObject<CollectionEndpoints>;
    connectionsRef: RefObject<Connection[]>;
    intraGroupConnectionIdsRef: RefObject<ReadonlySet<string>>;
}

/** Owns only layout invalidation and frame lifetime. No document/history writes.
 * Live refs are read at the frame, preserving App's direct-DOM interaction contract.
 */
export function useCanvasConnectionGeometryRefresh(options: Options, refresh: typeof updateEdgesDOM = updateEdgesDOM) {
    const { connections, nodesGeometryMap, visibleConnectionLayoutSignature, mergedConnectionEndpoints,
        intraGroupConnectionIds, forceStraightConnectionIds, showAllCanvasConnections,
        visibleConnectionsRef, svgContainerRef, viewRef, collectionEndpointsRef, connectionsRef, intraGroupConnectionIdsRef } = options;
    const topology = useMemo(() => connections.map(c => `${c.id}|${c.from}|${c.to}|${c.inputType || 'default'}`).sort().join(','), [connections]);
    const applied = useRef<ConnectionGeometrySnapshot | null>(null);
    useEffect(() => {
        if (!visibleConnectionsRef.current?.length || !svgContainerRef.current) return;
        const raf = requestAnimationFrame(() => {
            const mounted = visibleConnectionsRef.current, svg = svgContainerRef.current, view = viewRef.current;
            if (!mounted?.length || !svg || !view) return;
            const plan = planConnectionGeometryRefresh(applied.current, nodesGeometryMap, topology, mounted);
            const draw = (edges: Connection[], forceStraightLine?: boolean) => {
                if (!edges.length) return;
                refresh(edges, view, svg, undefined, undefined, undefined, collectionEndpointsRef.current ?? undefined,
                    { ...(forceStraightLine === undefined ? {} : { forceStraightLine }), allConnections: connectionsRef.current ?? undefined },
                    intraGroupConnectionIdsRef.current ?? undefined, plan.onlyConnectionIds);
            };
            if (showAllCanvasConnections) draw(mounted, false);
            else {
                const straight = mounted.filter(c => forceStraightConnectionIds.has(c.id));
                draw(straight.length ? mounted.filter(c => !forceStraightConnectionIds.has(c.id)) : mounted);
                draw(straight, true);
            }
            // Cancelled frames must never become the baseline for the next diff.
            applied.current = plan.snapshot;
        });
        return () => cancelAnimationFrame(raf);
    }, [visibleConnectionLayoutSignature, topology, mergedConnectionEndpoints, intraGroupConnectionIds,
        nodesGeometryMap, forceStraightConnectionIds, showAllCanvasConnections, visibleConnectionsRef, svgContainerRef,
        viewRef, collectionEndpointsRef, connectionsRef, intraGroupConnectionIdsRef, refresh]);
}
