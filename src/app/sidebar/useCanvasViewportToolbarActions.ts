import { useRef } from 'react';
import {
    createLeftToolbarActionsForwarder,
    registerLeftToolbarActions,
    type LeftToolbarActions,
} from '../../utils/leftToolbarActionsStore';

/**
 * Viewport left-toolbar action bus: App writes the latest implementations into
 * a ref each render; LeftToolbar holds a stable forwarder so memo is not
 * invalidated by canvas pan/drag. Display state (collapsed, active tool, …)
 * stays as props.
 */
export function useCanvasViewportToolbarActions(impl: LeftToolbarActions): void {
    const latestRef = useRef(impl);
    latestRef.current = impl;
    const forwarderRef = useRef<LeftToolbarActions | null>(null);
    if (forwarderRef.current === null) {
        forwarderRef.current = createLeftToolbarActionsForwarder(latestRef);
        registerLeftToolbarActions(forwarderRef.current);
    }
}
