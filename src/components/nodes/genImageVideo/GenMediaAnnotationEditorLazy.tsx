import React, { lazy, Suspense, type ComponentProps } from 'react';
import type { ImageAnnotationEditor } from '../../UI/ImageAnnotationEditor';

const LazyImageAnnotationEditor = lazy(() =>
    import('../../UI/ImageAnnotationEditor').then((module) => ({
        default: module.ImageAnnotationEditor,
    })),
);

/** 图片标注编辑器：独立 chunk，仅从工具菜单进入时挂载。 */
export function GenMediaAnnotationEditorLazy(
    props: ComponentProps<typeof ImageAnnotationEditor>,
) {
    return (
        <Suspense fallback={null}>
            <LazyImageAnnotationEditor {...props} />
        </Suspense>
    );
}

