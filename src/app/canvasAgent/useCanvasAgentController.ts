import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CanvasAgentAction } from './canvasAgentActionRuntime';
import type { CanvasAgentControllerBindings } from './canvasAgentControllerBindings';
import { createCanvasAgentController } from './canvasAgentController';
import { flushCanvasAgentDeferredDocumentCommits } from './canvasAgentDocumentFlush';
import { prepareCanvasAgentAction } from './canvasAgentActionPreparation';
import { executeCanvasAgentCommand } from './canvasAgentCommandExecutor';
import { CANVAS_AGENT_ACTION_EVENT, subscribeCanvasAgentActions } from './canvasAgentActionSubscription';
import { deferCanvasReactUpdateUntilIdle, isCanvasViewInteracting } from '../../utils/canvasDragState';

/** React owns lifetime only; transports and direct bridge calls share one stable dispatcher. */
export function useCanvasAgentController(bindings: CanvasAgentControllerBindings) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
    const mounted = useRef(false);
    const [execute] = useState(() => createCanvasAgentController({
        prepare: (message, options) => {
            const { document, session } = latest.current;
            return prepareCanvasAgentAction(message, {
                nodes: document.nodesRef.current, connections: document.connectionsRef.current,
                preferences: session.preferencesRef.current, platformGroups: session.platformGroupsRef.current,
                redesignGate: session.redesignGateRef.current, warn: (...args) => console.warn(...args),
            }, options);
        },
        getNodes: () => latest.current.document.nodesRef.current,
        executeCommand: (action, payload, options) => executeCanvasAgentCommand(action, payload, latest.current, options),
        flushDocument: () => flushCanvasAgentDeferredDocumentCommits({
            ...latest.current.document,
            isInteracting: isCanvasViewInteracting,
            deferUntilIdle: deferCanvasReactUpdateUntilIdle,
        }),
        scheduleFlush: (delayMs) => {
            if (!mounted.current) return;
            const timer = setTimeout(() => {
                timers.current.delete(timer);
                if (mounted.current) latest.current.flushStateRef.current();
            }, delayMs);
            timers.current.add(timer);
        },
    }));
    useEffect(() => {
        mounted.current = true;
        const dispose = subscribeCanvasAgentActions({
            target: window, execute,
            subscribeNative: async (receive) => {
                const host = window as Window & { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
                if (!host.__TAURI__ && !host.__TAURI_INTERNALS__) return () => {};
                const { listen } = await import('@tauri-apps/api/event');
                return listen<CanvasAgentAction>(CANVAS_AGENT_ACTION_EVENT, (event) => receive(event.payload));
            },
            onActionError: (error) => console.error('[CanvasAgent] action subscription failed:', error),
        });
        return () => {
            mounted.current = false;
            dispose();
            timers.current.forEach(clearTimeout);
            timers.current.clear();
        };
    }, [execute]);
    return execute;
}
