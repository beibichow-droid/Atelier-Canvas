import { useLayoutEffect, useRef, useState } from 'react';
import type { ProjectAutosaveTrackableState } from '../../utils/projectAutosavePatch';
import { createProjectSaveSession } from './projectSaveSession';

export function useProjectSaveSession(source: ProjectAutosaveTrackableState) {
    const latest = useRef(source);
    useLayoutEffect(() => { latest.current = source; });
    const [session] = useState(createProjectSaveSession);
    useLayoutEffect(() => { session.activate(); return () => session.dispose(); }, [session]);
    const [api] = useState(() => ({ ...session, capture: () => session.capture(latest.current) }));
    return api;
}
