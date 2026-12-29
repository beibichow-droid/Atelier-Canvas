import { useMemo, useRef } from 'react';
import type { CanvasNode } from '../../../../types';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import type { EditImageLayerRecord } from '../inputImageEditImagePrimitives';
import { contentStore } from '../../../../utils/contentStore';
import { invalidateLazyContentCacheForRef } from '../../../../hooks/useLazyContent';
import { createLayerEraserSaver } from './layerEraserSave';

export function useLayerEraserSave(p: { node: CanvasNode; document?: GenerationDocumentSession;
  replace: Parameters<typeof createLayerEraserSaver>[0]['replace']; report: (message: string) => void }) {
  const latest = useRef(p); latest.current = p;
  const saver = useMemo(() => createLayerEraserSaver({ document: p.document,
    currentNode: () => latest.current.node, replace: (...args) => latest.current.replace(...args), report: message => latest.current.report(message),
    io: { createUrl: blob => URL.createObjectURL(blob), revokeUrl: url => URL.revokeObjectURL(url),
      store: url => contentStore.storeImageUrlAsRef(url), invalidate: ref => invalidateLazyContentCacheForRef(ref) },
  }), [p.document]);
  // The debounce callback belongs to this render's document, even if export has not started yet.
  const origin = p.document?.lease();
  return (layer: EditImageLayerRecord, snapshotCurrent?: () => boolean) => saver.prepare(p.node, layer, origin, snapshotCurrent);
}
