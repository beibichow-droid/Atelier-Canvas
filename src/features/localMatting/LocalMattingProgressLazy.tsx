import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyLocalMattingProgressPanel = lazy(() =>
    import('./LocalMattingProgressPanel').then((m) => ({ default: m.LocalMattingProgressPanel })),
);

export function LocalMattingProgressLazy(
    props: ComponentProps<typeof import('./LocalMattingProgressPanel').LocalMattingProgressPanel>,
) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyLocalMattingProgressPanel {...props} />
        </Suspense>
    );
}
