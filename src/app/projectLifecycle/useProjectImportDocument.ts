import { useCallback, useLayoutEffect, useRef } from 'react';
import { commitProjectImport, type ProjectImportCommitPorts } from './commitProjectImport';
import type { PreparedProjectImport } from './projectImportPreparation';

export function useProjectImportDocument(bindings: ProjectImportCommitPorts) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    return useCallback((data: PreparedProjectImport) => commitProjectImport(data, latest.current), []);
}

