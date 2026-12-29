import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyImageCutoutHost = lazy(() => import('./ImageCutoutHost').then((m) => ({ default: m.ImageCutoutHost })));

export function ImageCutoutLazy(props: ComponentProps<typeof import('./ImageCutoutHost').ImageCutoutHost>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyImageCutoutHost {...props} />
        </Suspense>
    );
}
