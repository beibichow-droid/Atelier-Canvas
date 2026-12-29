import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createProjectOpenActions, type ProjectOpenRuntime } from './projectOpenActions';

export function useProjectOpenActions(bindings: Omit<ProjectOpenRuntime, 'frame' | 'cancelFrame'>) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [controller] = useState(() => createProjectOpenActions(() => ({ ...latest.current,
        // Browser host methods must keep their Window receiver when invoked through ports.
        frame: callback => window.requestAnimationFrame(callback),
        cancelFrame: id => window.cancelAnimationFrame(id),
    })));
    useEffect(() => () => controller.cancel(), [controller]);
    return controller;
}
