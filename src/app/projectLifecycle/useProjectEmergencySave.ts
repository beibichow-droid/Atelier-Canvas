import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createProjectEmergencySave, registerProjectEmergencySave, type ProjectEmergencySaveRuntime, type ProjectSaveHost } from './projectEmergencySave';

export function useProjectEmergencySave(bindings: Omit<ProjectEmergencySaveRuntime, 'now' | 'report'>) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [api] = useState(() => createProjectEmergencySave(() => ({
        ...latest.current, now: () => new Date(),
        report: (reason, error) => console.warn('[Project] emergency project save failed:', reason, error),
    })));
    useEffect(() => registerProjectEmergencySave(window as ProjectSaveHost, api), [api]);
}
