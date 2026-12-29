import { useLayoutEffect, useMemo, useRef } from 'react';
import { createLibraryNodeActions, type LibraryNodeBindings } from './libraryNodeActions';

export function useLibraryNodeActions(bindings: LibraryNodeBindings) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    return useMemo(() => createLibraryNodeActions(() => latest.current), []);
}
