import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoCompressHost = lazy(() =>
    import('./VideoCompressHost').then((m) => ({ default: m.VideoCompressHost })),
);

export function VideoCompressLazy(props: ComponentProps<typeof import('./VideoCompressHost').VideoCompressHost>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoCompressHost {...props} />
        </Suspense>
    );
}
