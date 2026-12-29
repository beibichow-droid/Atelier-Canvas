import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoToGifHost = lazy(() =>
    import('./VideoToGifHost').then((m) => ({ default: m.VideoToGifHost })),
);

export function VideoToGifLazy(props: ComponentProps<typeof import('./VideoToGifHost').VideoToGifHost>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoToGifHost {...props} />
        </Suspense>
    );
}
