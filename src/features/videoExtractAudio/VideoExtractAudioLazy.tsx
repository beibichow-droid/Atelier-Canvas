import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyVideoExtractAudioHost = lazy(() =>
    import('./VideoExtractAudioHost').then((m) => ({ default: m.VideoExtractAudioHost })),
);

export function VideoExtractAudioLazy(props: ComponentProps<typeof import('./VideoExtractAudioHost').VideoExtractAudioHost>) {
    if (!props.open) return null;
    return (
        <Suspense fallback={null}>
            <LazyVideoExtractAudioHost {...props} />
        </Suspense>
    );
}
