import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { registerProductionJobDispatcher } from '../../stores/productionJobQueueStore';
import { subscribeCanvasNodeGenerate } from '../../utils/requestCanvasNodeGenerate';
import { noteCanvasGenerationStarted } from '../../utils/projectOpenGenerationReconcile';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import type { CanvasGenerationBindings } from './canvasGenerationBindings';
import { createProductionGenerationDispatch } from './productionGenerationDispatch';
import { executeCanvasNode, dispatchCanvasGenerationRequest } from './executeCanvasNode';

type Bindings = Omit<CanvasGenerationBindings, 'noteStarted' | 'visual' | 'report'>;
export function useCanvasGenerationDispatch(bindings: Bindings) {
    const latest = useRef<CanvasGenerationBindings>({ ...bindings,
        noteStarted: noteCanvasGenerationStarted, visual: setNodeGeneratingVisual, report: console.warn });
    useLayoutEffect(() => { latest.current = { ...latest.current, ...bindings }; });
    const [queue] = useState(() => createProductionGenerationDispatch(() => latest.current));
    const [executeNode] = useState(() => (id: string) => executeCanvasNode(id, latest.current));
    useEffect(() => {
        let unregister: (() => void) | undefined;
        const sync = () => {
            unregister?.(); unregister = undefined; queue.reset();
            if (bindings.document.current().ready) unregister = registerProductionJobDispatcher(queue.dispatch);
        };
        const stopSession = bindings.document.subscribe(sync);
        sync();
        const stopEvents = subscribeCanvasNodeGenerate((node) => {
            void dispatchCanvasGenerationRequest(node, latest.current);
        });
        return () => { stopSession(); stopEvents(); unregister?.(); queue.reset(); };
    }, [bindings.document, queue]);
    return executeNode;
}
