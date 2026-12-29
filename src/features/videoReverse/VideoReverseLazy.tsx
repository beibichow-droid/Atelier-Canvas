import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoReverseHost = lazy(() =>
    import('./VideoReverseHost').then((m) => ({ default: m.VideoReverseHost })),
);

export function VideoReverseLazy(props: ComponentProps<typeof import('./VideoReverseHost').VideoReverseHost>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoReverseHost {...props} />
        </Suspense>
    );
}
