import { lazy, Suspense, useEffect, useState } from 'react';
import { useStudioShellValue } from './studioShellStore';
import type { StudioGenerationWorkspaceProps } from './StudioGenerationWorkspace';

const Workspace = lazy(() => import('./StudioGenerationWorkspace'));

export function StudioGenerationPortal(props: Omit<StudioGenerationWorkspaceProps, 'host'>) {
    const view = useStudioShellValue('view');
    const [started, setStarted] = useState(view === 'generation');
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (view === 'generation') setStarted(true);
        setHost(view === 'generation' ? document.getElementById('studio-generation-host') : null);
    }, [view]);
    return started ? <Suspense fallback={null}><Workspace {...props} host={host} /></Suspense> : null;
}
