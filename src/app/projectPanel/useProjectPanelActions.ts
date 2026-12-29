import { useLayoutEffect, useRef, useState } from 'react';
import { createProjectPanelActions, type ProjectPanelRuntime } from './projectPanelActions';

export function useProjectPanelActions(bindings: Omit<ProjectPanelRuntime, 'clearSynced'>) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [actions] = useState(() => createProjectPanelActions(() => ({
        ...latest.current,
        async clearSynced(id) {
            const { clearProjectOssSynced } = await import('../../utils/projectOssBackup');
            clearProjectOssSynced(id);
        },
    })));
    return actions;
}
