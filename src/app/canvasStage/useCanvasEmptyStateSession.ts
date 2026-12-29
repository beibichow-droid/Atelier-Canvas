import { useCallback, useEffect, useState } from 'react';
import { shouldDismissCanvasEmptyStateForTool } from './canvasEmptyStateSession';

/**
 * Welcome-state only. Not a document store and not the generate() path.
 */
export function useCanvasEmptyStateSession(params: {
    activeTool: string;
}) {
    const [emptyStateDismissed, setEmptyStateDismissed] = useState(false);

    useEffect(() => {
        if (shouldDismissCanvasEmptyStateForTool(params.activeTool)) {
            setEmptyStateDismissed(true);
        }
    }, [params.activeTool]);

    const dismissEmptyState = useCallback(() => {
        setEmptyStateDismissed(true);
    }, []);

    return {
        emptyStateDismissed,
        setEmptyStateDismissed,
        dismissEmptyState,
    };
}
