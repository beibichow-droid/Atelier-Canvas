import type { CanvasNode } from '../../../../types';
import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { mediaIdentity } from '../media/mediaDocument';

export type EraserSaveTicket = { save: (blob: Blob) => Promise<void>; fail: (error: unknown) => void };
export type EraserSaveIO = {
  createUrl: (blob: Blob) => string; revokeUrl: (url: string) => void;
  store: (url: string) => Promise<string>; invalidate: (ref: string) => void;
};
type Ports = {
  document?: GenerationDocumentSession; currentNode: () => CanvasNode;
  replace: (source: CanvasNode, layerId: string, expectedContent: string, content: string, valid: () => boolean) => Promise<boolean>;
  report: (message: string) => void; io: EraserSaveIO;
};
const registries = new WeakMap<GenerationDocumentSession, Map<string, object>>();
function registry(document?: GenerationDocumentSession) {
  if (!document) return new Map<string, object>();
  let jobs = registries.get(document);
  if (!jobs) { jobs = new Map(); registries.set(document, jobs); const owned = jobs; document.subscribe(() => owned.clear()); }
  return jobs;
}

/** Storage service: reserve before canvas.toBlob, then publish only the latest owned export. */
export function createLayerEraserSaver(p: Ports) {
  const jobs = registry(p.document);
  return {
    prepare(source: CanvasNode, layer: Pick<Layer, 'id' | 'content'>,
      origin = p.document?.lease(), snapshotCurrent: () => boolean = () => true): EraserSaveTicket {
      const current = p.currentNode();
      const currentLayer = (current.settings?.editImageLayers as Layer[] | undefined)?.find(l => l.id === layer.id);
      // An old debounce callback must not claim a new project's lease or cancel a current export.
      if ((origin && !origin.isCurrent()) || !snapshotCurrent() || mediaIdentity(current) !== mediaIdentity(source) || currentLayer?.content !== layer.content) {
        return { save: async () => {}, fail: () => {} };
      }
      const token = {}, key = JSON.stringify([source.id, layer.id]), lease = origin;
      jobs.set(key, token);
      const owns = () => (!lease || lease.isCurrent()) && jobs.get(key) === token;
      const valid = () => owns() && snapshotCurrent();
      const fail = (error: unknown) => {
        const current = p.currentNode();
        const currentLayer = (current.settings?.editImageLayers as Layer[] | undefined)?.find(l => l.id === layer.id);
        if (valid() && mediaIdentity(current) === mediaIdentity(source) && currentLayer?.content === layer.content) {
          p.report(error instanceof Error ? error.message : String(error));
        }
      };
      let submitted = false;
      return { fail, async save(blob) {
        if (submitted || !valid()) return; submitted = true;
        try {
          const url = p.io.createUrl(blob);
          let stored: string;
          try { stored = await p.io.store(url); }
          finally { p.io.revokeUrl(url); }
          if (!valid()) return;
          if (!stored?.trim()) throw new Error('橡皮图层保存未返回有效素材引用');
          const applied = await p.replace(source, layer.id, layer.content, stored, valid);
          // Loading our committed content resets the raster snapshot before the receipt arrives.
          if (applied && owns()) p.io.invalidate(stored);
        } catch (error) { fail(error); }
      } };
    },
  };
}
