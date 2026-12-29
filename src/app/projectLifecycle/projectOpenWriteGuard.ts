import type { Dispatch, SetStateAction } from 'react';

/** Recheck at React evaluation, not only before enqueueing a transition. */
export function guardProjectOpenWrite<T>(set: Dispatch<SetStateAction<T>>, current: () => boolean): Dispatch<SetStateAction<T>> {
    return (action) => {
        if (!current()) return;
        set((previous) => !current() ? previous : typeof action === 'function' ? (action as (value: T) => T)(previous) : action);
    };
}
