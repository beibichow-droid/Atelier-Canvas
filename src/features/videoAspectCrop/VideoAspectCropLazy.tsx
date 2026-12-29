import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoAspectCropHost = lazy(() =>
    import('./VideoAspectCropHost').then((m) => ({ default: m.VideoAspectCropHost })),
);

export function VideoAspectCropLazy(
    props: ComponentProps<typeof import('./VideoAspectCropHost').VideoAspectCropHost>,
) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoAspectCropHost {...props} />
        </Suspense>
    );
}
