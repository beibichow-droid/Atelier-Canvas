import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoDepthDialog = lazy(() =>
    import('./VideoDepthDialog').then((m) => ({ default: m.VideoDepthDialog })),
);

export function VideoDepthDialogLazy(props: ComponentProps<typeof import('./VideoDepthDialog').VideoDepthDialog>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoDepthDialog {...props} />
        </Suspense>
    );
}
