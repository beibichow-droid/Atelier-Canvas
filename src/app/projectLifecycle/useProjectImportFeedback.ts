import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createProjectImportFeedback } from './projectImportFeedback';

export function useProjectImportFeedback(bindings: Omit<Parameters<typeof createProjectImportFeedback>[0], 'schedule' | 'cancelTimer'>) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [controller] = useState(() => createProjectImportFeedback({
        loading: value => latest.current.loading(value), progress: (p, m) => latest.current.progress(p, m),
        close: () => latest.current.close(), cancelWork: () => latest.current.cancelWork(),
        schedule: (callback, delay) => setTimeout(callback, delay), cancelTimer: timer => clearTimeout(timer),
    }));
    useEffect(() => () => controller.dispose(), [controller]);
    return controller;
}
