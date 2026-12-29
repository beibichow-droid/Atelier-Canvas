import type { CanvasNode } from '../../types';
import type { LocalRefProjectFields } from '../../utils/projectLocalRefPersist';
import { PROJECT_AUTOSAVE_PATCH_VERSION, type ProjectAutosaveDelta, type ProjectAutosavePatch } from '../../utils/projectAutosavePatch';
import { stripEphemeralGenerationStateFromNodes } from '../../utils/projectOpenGenerationReconcile';
import { sanitizeCanvasNodeForProjectSave } from '../../utils/globalOssMaterial';
import { cloneProjectAutosaveDeltaResponsive } from './cloneProjectSnapshot';
import { projectPersistencePorts, type ProjectPersistencePorts } from './projectPersistencePorts';

export async function persistProjectDelta({
    delta, projectId, projectName, baseSnapshotId,
}: { delta: ProjectAutosaveDelta; projectId: string; projectName: string; baseSnapshotId: string },
ports: ProjectPersistencePorts = projectPersistencePorts) {
    try {
        const cloned = await cloneProjectAutosaveDeltaResponsive(delta);
        let localRefFields: Pick<
          ProjectAutosavePatch,
          'persistFormat' | 'cacheDir' | 'assetIdToLocalPath'
        > = {};

        if (cloned.upserts.length) {
          cloned.upserts = stripEphemeralGenerationStateFromNodes(cloned.upserts, {
            clearVisual: false,
          });
        }

        if (ports.isOss()) {
          cloned.upserts = cloned.upserts.map((node) => sanitizeCanvasNodeForProjectSave(node));
        } else {
          const localRefPatch: { nodes: CanvasNode[] } & LocalRefProjectFields = {
            nodes: cloned.upserts,
          };
          await ports.prepareLocalRefs(localRefPatch, undefined, { forceFlushCache: false });
          localRefFields = {
            ...(localRefPatch.persistFormat !== undefined
              ? { persistFormat: localRefPatch.persistFormat }
              : {}),
            ...(localRefPatch.cacheDir !== undefined ? { cacheDir: localRefPatch.cacheDir } : {}),
            ...(localRefPatch.assetIdToLocalPath !== undefined
              ? { assetIdToLocalPath: localRefPatch.assetIdToLocalPath }
              : {}),
          };
        }

        const patch: ProjectAutosavePatch = {
          version: PROJECT_AUTOSAVE_PATCH_VERSION,
          baseSnapshotId,
          updatedAt: ports.now(),
          nodeCount: cloned.nodeCount,
          upserts: cloned.upserts,
          deletedIds: cloned.deletedIds,
          ...(cloned.connections !== undefined ? { connections: cloned.connections } : {}),
          ...(cloned.view !== undefined ? { view: cloned.view } : {}),
          ...(cloned.groups !== undefined ? { groups: cloned.groups } : {}),
          ...(cloned.canvasTextBoxes !== undefined
            ? { canvasTextBoxes: cloned.canvasTextBoxes }
            : {}),
          ...(cloned.canvasDoodleStrokes !== undefined
            ? { canvasDoodleStrokes: cloned.canvasDoodleStrokes }
            : {}),
          ...localRefFields,
        };

        const info = await ports.savePatch(projectId, projectName, patch);
        return { info, updatedAt: patch.updatedAt, nodeCount: cloned.nodeCount };
    } finally {
        ports.clearSaveCache();
    }
}
