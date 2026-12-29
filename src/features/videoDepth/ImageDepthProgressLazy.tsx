import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyImageDepthProgressPanel = lazy(() =>
    import('./ImageDepthProgressPanel').then((m) => ({ default: m.ImageDepthProgressPanel })),
);

export function ImageDepthProgressLazy(
    props: ComponentProps<typeof import('./ImageDepthProgressPanel').ImageDepthProgressPanel>,
) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyImageDepthProgressPanel {...props} />
        </Suspense>
    );
}
