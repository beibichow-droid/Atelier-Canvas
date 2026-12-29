import { useCallback, useRef, useState } from 'react';
import { syncProjectPanelLayoutDom } from '../../utils/projectPanelLayoutDom';
import { getStudioView, goStudioCanvas, goStudioProjects, isStudioShellActive } from '../studioShell/studioShellStore';

/** Keep synchronous DOM displacement ahead of React notification, including batched toggles. */
export function useProjectPanelVisibility() {
    const [open, setOpen] = useState(false);
    const current = useRef(false);
    const setVisibility = useCallback((next: boolean | ((previous: boolean) => boolean)) => {
        if (isStudioShellActive()) {
            const visible = getStudioView() === 'projects';
            const value = typeof next === 'function' ? next(visible) : next;
            if (value) goStudioProjects();
            else if (visible) goStudioCanvas();
            return;
        }
        const value = typeof next === 'function' ? next(current.current) : next;
        if (value === current.current) return;
        current.current = value;
        syncProjectPanelLayoutDom(value);
        setOpen(value);
    }, []);
    return [open, setVisibility] as const;
}
