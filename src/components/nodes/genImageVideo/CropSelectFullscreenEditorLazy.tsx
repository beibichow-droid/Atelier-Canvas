import React, { lazy, Suspense, type ComponentProps } from 'react';
import type { CropSelectFullscreenEditor } from '../../UI/CropSelectFullscreenEditor';

const LazyCropSelectFullscreenEditor = lazy(() =>
  import('../../UI/CropSelectFullscreenEditor').then((module) => ({
    default: module.CropSelectFullscreenEditor,
  })),
);

/** 框选裁剪全屏：独立 chunk，仅打开时挂载 */
export function CropSelectFullscreenEditorLazy(
  props: ComponentProps<typeof CropSelectFullscreenEditor>,
) {
  return (
    <Suspense fallback={null}>
      <LazyCropSelectFullscreenEditor {...props} />
    </Suspense>
  );
}
