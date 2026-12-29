import type { CanvasNode } from '../../types';
import { sanitizeCanvasNodeForProjectSave } from '../../utils/globalOssMaterial';
import { stripEphemeralGenerationStateFromNodes } from '../../utils/projectOpenGenerationReconcile';
import { cloneProjectPayloadResponsive, yieldToCanvas } from './cloneProjectSnapshot';
import { MAX_STRING_LENGTH, stripMediaFromPayload, stripOversizedStrings, isInvalidStringLengthError } from './projectSnapshotPolicy';
import type { ProjectPayload, ProjectSaveMode } from './projectTypes';
import { projectPersistencePorts, type ProjectPersistencePorts } from './projectPersistencePorts';

export async function persistProjectSnapshot({
    source, projectId, projectName, saveMode = 'workflow+assets', report = () => {},
}: {
    source: ProjectPayload; projectId: string; projectName: string; saveMode?: ProjectSaveMode;
    report?: (percent: number, message: string) => void;
}, ports: ProjectPersistencePorts = projectPersistencePorts): Promise<{ snapshotId: string; nodeCount: number; stripped: boolean }> {
    const workflowOnly = saveMode === 'workflow-only';
    let contentStripped = false;
    try {
        ports.clearResolveCaches();
        report(5, '正在生成数据...');
        let payload = await cloneProjectPayloadResponsive(source);
        if (workflowOnly) {
          stripMediaFromPayload(payload);
          report(40, '正在生成数据...');
        } else {
          // 本地缓存 / 全局 OSS 均保留图片+视频引用（本地写路径索引，OSS 写 HTTPS）
          try {
            await ports.flushLocalCache();
          } catch (e) {
            if (!ports.isOss()) {
              console.warn('[useProjectManager] 保存前刷新本地缓存失败:', e);
              throw e;
            }
          }
          const globalOssProjectSave = ports.isOss();
          if (globalOssProjectSave && payload.nodes?.length) {
            payload.nodes = payload.nodes.map((n) => sanitizeCanvasNodeForProjectSave(n));
            report(8, '正在整理 OSS 远程链接（不写本地素材文件）…');
          }

          // 本地缓存模式：引用式快速保存（结构 + assetId 路径索引，/ autosave）
          // 跳过 project assets 直写、URL→base64、超大字段旁路提取；图片与视频均按引用保留。
          if (!globalOssProjectSave) {
            report(8, '正在按本地缓存引用保存...');
            const refResult = await ports.prepareLocalRefs(payload, (msg) =>
              report(12, msg)
            );
            report(
              40,
              refResult.orphanPersisted > 0
                ? `已索引 ${refResult.assetCount} 个素材（新写入 ${refResult.orphanPersisted}）…`
                : `已索引 ${refResult.assetCount} 个素材引用…`
            );
          } else {
            ports.beginAssetWrite(projectId);
            try {
              // OSS 模式：保留远程 URL，必要时仍提取过大内嵌字段到 project assets
              report(40, '正在生成数据...');
              await yieldToCanvas();
              await ports.extractOversizedMedia(
                payload as unknown as { nodes?: CanvasNode[]; [key: string]: unknown },
                projectId,
                MAX_STRING_LENGTH,
                (msg) => report(45, msg)
              );
            } finally {
              ports.endAssetWrite();
            }
          }
        }
        // 落盘前剥离瞬时生成态，避免下次打开仍显示扫描动画 / 秒表
        if (payload.nodes?.length) {
          payload.nodes = stripEphemeralGenerationStateFromNodes(payload.nodes, {
            clearVisual: false,
          });
        }

        // Every compact snapshot gets a new identity. Incremental sidecars are
        // replayed only when this exact id matches, making crash recovery safe
        // even if an old sidecar survives snapshot replacement.
        const snapshotId = ports.createSnapshotId();
        payload.__snapshotId = snapshotId;

        let jsonStr: string;
        await yieldToCanvas();
        try {
          jsonStr = ports.stringify(payload);
        } catch (e) {
          if (isInvalidStringLengthError(e)) {
            report(50, '数据过大，正在压缩...');
            const stripped = stripOversizedStrings(payload, MAX_STRING_LENGTH);
            try {
              jsonStr = ports.stringify(stripped);
              contentStripped = true;
            } catch (e2) {
              throw new Error('项目过大，请减少画布中的图片/视频数量后重试');
            }
          } else {
            throw e;
          }
        }
        report(80, '正在写入本地缓存...');
        await ports.saveSnapshot(projectId, projectName, jsonStr, payload.nodes.length);
        queueMicrotask(() => {
            void import('../studioShell/studioProjectCover').then(({ refreshStudioProjectCoverFromPayload }) =>
                refreshStudioProjectCoverFromPayload(projectId, jsonStr)
            ).catch(() => {});
        });
        return { snapshotId, nodeCount: payload.nodes.length, stripped: contentStripped };
    } finally {
        ports.clearSaveCache();
    }
}
