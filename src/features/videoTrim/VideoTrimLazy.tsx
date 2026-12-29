import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoTrimHost = lazy(() =>
    import('./VideoTrimHost').then((m) => ({ default: m.VideoTrimHost })),
);

export function VideoTrimLazy(props: ComponentProps<typeof import('./VideoTrimHost').VideoTrimHost>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoTrimHost {...props} />
        </Suspense>
    );
}
