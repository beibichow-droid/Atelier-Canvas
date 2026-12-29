import type { CanvasAgentAction } from './canvasAgentActionRuntime';

export const CANVAS_AGENT_ACTION_EVENT = 'jiubanbn-agent-action';

export interface CanvasAgentActionSubscriptionRuntime {
    target: EventTarget;
    execute: (action: CanvasAgentAction) => Promise<unknown>;
    subscribeNative?: (receive: (action: CanvasAgentAction) => void) => Promise<() => void>;
    onActionError: (error: unknown) => void;
}

/** One subscription lifetime; late native registration is disposed even after unmount. */
export function subscribeCanvasAgentActions(runtime: CanvasAgentActionSubscriptionRuntime): () => void {
    let disposed = false;
    let unlistenNative: (() => void) | undefined;
    const receive = (action: CanvasAgentAction) => {
        if (disposed || !action) return;
        // Keep synchronous document writes visible to the event sender.
        try {
            void Promise.resolve(runtime.execute(action)).catch(runtime.onActionError);
        } catch (error) {
            runtime.onActionError(error);
        }
    };
    const listener = (event: Event) => receive((event as CustomEvent<CanvasAgentAction>).detail);
    runtime.target.addEventListener(CANVAS_AGENT_ACTION_EVENT, listener);
    if (runtime.subscribeNative) {
        try {
            void runtime.subscribeNative(receive).then((unlisten) => {
                if (disposed) unlisten();
                else unlistenNative = unlisten;
            }).catch(runtime.onActionError);
        } catch (error) {
            runtime.onActionError(error);
        }
    }
    return () => {
        if (disposed) return;
        disposed = true;
        runtime.target.removeEventListener(CANVAS_AGENT_ACTION_EVENT, listener);
        unlistenNative?.();
    };
}
