import { useState, useSyncExternalStore } from 'react';
import { createCanvasPickSession } from './canvasPickSession';

export function useCanvasPickSession() {
    const [session] = useState(createCanvasPickSession);
    const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
    return {
        session,
        compactTargetId: state?.kind === 'reference' ? state.targetId : null,
        storyboardTarget: state?.kind === 'storyboard' ? state.target : null,
    };
}

