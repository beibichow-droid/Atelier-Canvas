import { useEffect, useRef, useState } from 'react';
import type { ProjectSaveReceipt } from '../projectLifecycle/projectSaveSession';

/** A finished attempt is not necessarily a durable save. Never show success for failures/stale sessions. */
export function useProjectSaveCompletion(saving: boolean, receipt: ProjectSaveReceipt | null): boolean {
    const previousSaving = useRef(false);
    const receiptAtStart = useRef(receipt);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const finished = previousSaving.current && !saving;
        if (saving && !previousSaving.current) receiptAtStart.current = receipt;
        previousSaving.current = saving;
        setVisible(false);
        if (!finished || !receipt || receipt === receiptAtStart.current || !receipt.isCurrent()) return;
        setVisible(true);
        const timer = setTimeout(() => setVisible(false), 1500);
        return () => clearTimeout(timer);
    }, [saving, receipt]);
    // Hide during the same render that starts another save or replaces the document,
    // without waiting for the passive effect to reset the timer state.
    return !saving && !!receipt && receipt.isCurrent() && visible;
}
