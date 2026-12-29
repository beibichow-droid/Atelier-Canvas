import type { ProjectPayload } from './projectTypes';
import { getProjectAsset, getProjectAssetBlob } from '../../utils/projectStore';
import { isProjectAssetRef, projectScopedAssetId } from '../../utils/projectAssetManifest';

/** 遍历 payload，将 __projectAsset 引用从 project assets 取回并直接还原为 blob URL */
export async function resolveProjectAssetRefs(
  payload: ProjectPayload,
  projectId: string,
  onProgress?: (message: string) => void,
  createObjectURL: (blob: Blob) => string = blob => URL.createObjectURL(blob),
): Promise<number> {
  const items: { parent: Record<string, unknown> | unknown[]; key: string | number; assetKey: string }[] = [];
  const queue: Array<{ obj: unknown; parent: Record<string, unknown> | unknown[]; key: string | number }> = [];
  if (typeof payload === 'object' && payload !== null) {
    for (const k of Object.keys(payload)) {
      queue.push({ obj: (payload as unknown as Record<string, unknown>)[k], parent: payload as unknown as Record<string, unknown>, key: k });
    }
  }
  while (queue.length > 0) {
    const { obj, parent, key } = queue.shift()!;
    if (isProjectAssetRef(obj)) {
      items.push({ parent, key, assetKey: obj.key });
    } else if (Array.isArray(obj)) {
      obj.forEach((item, i) => queue.push({ obj: item, parent: obj, key: i }));
    } else if (typeof obj === 'object' && obj !== null && !isProjectAssetRef(obj)) {
      for (const k of Object.keys(obj)) {
        queue.push({ obj: (obj as Record<string, unknown>)[k], parent: obj as Record<string, unknown>, key: k });
      }
    }
  }
  if (items.length === 0) return 0;
  onProgress?.(`正在还原 ${items.length} 个素材...`);

  const CONCURRENCY = 8;
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    const batch = items.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async ({ parent, key, assetKey }) => {
        // 优先 convertFileSrc / 缓存展示 URL，避免整文件 read→blob→堆
        const target = parent as Record<string | number, unknown>;
        if (key === 'washOriginalUrl') target.washOriginalAssetId = projectScopedAssetId(projectId, assetKey);
        const displayUrl = await getProjectAsset(projectId, assetKey);
        if (displayUrl) {
          target[key] = displayUrl;
          return;
        }
        const blob = await getProjectAssetBlob(projectId, assetKey);
        if (blob && blob.size > 0) {
          try {
            target[key] = createObjectURL(blob);
          } catch {
            target[key] = '';
          }
        } else {
          target[key] = '';
        }
      })
    );
    if (i + CONCURRENCY < items.length) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  return items.length;
}
