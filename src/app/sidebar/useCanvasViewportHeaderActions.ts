import { useRef } from 'react';
import {
    createTopNavbarActionsForwarder,
    registerTopNavbarActions,
    type TopNavbarActions,
} from '../../utils/topNavbarActionsStore';

/**
 * Viewport header action bus: App writes the latest implementations into a ref
 * each render; TopNavbar holds a stable forwarder so memo is not invalidated by
 * canvas pan/drag. Display state (grid, project name, …) stays as props.
 */
export function useCanvasViewportHeaderActions(impl: TopNavbarActions): void {
    const latestRef = useRef(impl);
    latestRef.current = impl;
    const forwarderRef = useRef<TopNavbarActions | null>(null);
    if (forwarderRef.current === null) {
        forwarderRef.current = createTopNavbarActionsForwarder(latestRef);
        registerTopNavbarActions(forwarderRef.current);
    }
}
